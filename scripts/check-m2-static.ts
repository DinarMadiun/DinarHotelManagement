import fs from 'node:fs'
import path from 'node:path'

type SqlObject = {
  key: string
  table?: string
}

type M2Inputs = {
  schema: string
  migration: string
  rollback: string
  verify: string
  runbook: string
}

type ForeignKeyRule = {
  name: string
  onDelete: string
  onUpdate: string
}

export type M2StaticReport = {
  counts: {
    prismaModels: number
    migrationTables: number
    migrationCreatedTableColumns: number
    migrationAddedColumns: number
    migrationColumns: number
    migrationIndexes: number
    migrationConstraints: number
    migrationChecks: number
    verifyAddedColumnsExpected: number | null
    verifyIndexesExpected: number | null
    verifyChecksExpected: number | null
    runbookAddedColumnsExpected: number | null
    runbookIndexesExpected: number | null
    runbookChecksExpected: number | null
  }
  migrationAddedColumnsByTable: Array<{ table: string; columns: string[] }>
  rollbackDifferences: {
    migrationMissingFromRollback: string[]
    rollbackMissingFromMigration: string[]
  }
  expectedCountsAgree: {
    verifyAddedColumns: boolean
    verifyIndexes: boolean
    runbook: boolean
    verifyChecks: boolean
  }
  schemaDrift: {
    columns: string[]
    indexes: string[]
    constraints: string[]
    foreignKeys: string[]
    columnDefaults: string[]
    knownChecks: string[]
    knownPartialIndexes: string[]
  }
  verifyIndexesMissingFromMigration: string[]
  migrationIndexesMissingFromVerify: string[]
  verifyAddedColumnsMissingFromMigration: string[]
  migrationAddedColumnsMissingFromVerify: string[]
  verifyChecksMissingFromMigration: string[]
  migrationChecksMissingFromVerify: string[]
}

function matches(source: string, expression: RegExp): string[] {
  return [...source.matchAll(expression)].map((match) => match[1])
}

function stripSqlComments(sql: string): string {
  const output = [...sql]
  let state: 'normal' | 'single' | 'double' | 'line-comment' | 'block-comment' | 'dollar' = 'normal'
  let blockDepth = 0
  let dollarTag = ''

  for (let index = 0; index < sql.length; index += 1) {
    const current = sql[index]
    const next = sql[index + 1]

    if (state === 'line-comment') {
      if (current === '\n' || current === '\r') {
        state = 'normal'
      } else {
        output[index] = ' '
      }
      continue
    }

    if (state === 'block-comment') {
      if (current === '/' && next === '*') {
        output[index] = ' '
        output[index + 1] = ' '
        blockDepth += 1
        index += 1
      } else if (current === '*' && next === '/') {
        output[index] = ' '
        output[index + 1] = ' '
        blockDepth -= 1
        index += 1
        if (blockDepth === 0) state = 'normal'
      } else if (current !== '\n' && current !== '\r') {
        output[index] = ' '
      }
      continue
    }

    if (state === 'single') {
      if (current === "'" && next === "'") {
        index += 1
      } else if (current === "'") {
        state = 'normal'
      }
      continue
    }

    if (state === 'double') {
      if (current === '"' && next === '"') {
        index += 1
      } else if (current === '"') {
        state = 'normal'
      }
      continue
    }

    if (state === 'dollar') {
      if (sql.startsWith(dollarTag, index)) {
        index += dollarTag.length - 1
        state = 'normal'
      }
      continue
    }

    if (current === "'") {
      state = 'single'
      continue
    }
    if (current === '"') {
      state = 'double'
      continue
    }
    if (current === '-' && next === '-') {
      output[index] = ' '
      output[index + 1] = ' '
      index += 1
      state = 'line-comment'
      continue
    }
    if (current === '/' && next === '*') {
      output[index] = ' '
      output[index + 1] = ' '
      index += 1
      blockDepth = 1
      state = 'block-comment'
      continue
    }

    if (current === '$') {
      const tag = sql.slice(index).match(/^\$(?:[a-zA-Z_]\w*)?\$/)?.[0]
      if (tag) {
        dollarTag = tag
        index += tag.length - 1
        state = 'dollar'
      }
    }
  }

  return output.join('')
}

function parsePrismaModels(schema: string): {
  models: Map<string, Set<string>>
  modelNames: Set<string>
  indexNames: Set<string>
  constraintNames: Set<string>
  foreignKeyRules: Map<string, ForeignKeyRule>
  columnDefaults: Map<string, string | null>
} {
  const models = new Map<string, Set<string>>()
  const indexNames = new Set<string>()
  const constraintNames = new Set<string>()
  const foreignKeyRules = new Map<string, ForeignKeyRule>()
  const columnDefaults = new Map<string, string | null>()
  const modelBlocks = [...schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)]

  for (const [, modelName, block] of modelBlocks) {
    const fields = new Set<string>()

    for (const line of block.split(/\r?\n/)) {
      const field = line.match(/^\s*(\w+)\s+([A-Za-z]\w*)(\?)?(\[\])?\s*(.*)$/)
      if (!field || field[1].startsWith('@@')) continue

      const [, fieldName, fieldType, optional, , attributes] = field
      if (['String', 'Int', 'Boolean', 'Float', 'DateTime', 'Json', 'Bytes', 'BigInt', 'Decimal'].includes(fieldType)) {
        fields.add(fieldName)
        columnDefaults.set(
          `${modelName}.${fieldName}`,
          parsePrismaDefault(attributes)
        )
      }
      if (attributes.includes('@id')) constraintNames.add(`${modelName}_pkey`)
      if (attributes.includes('@unique')) {
        const key = `${modelName}_${fieldName}_key`
        constraintNames.add(key)
        indexNames.add(key)
      }
      const relationFields = attributes.match(/fields:\s*\[([^\]]+)\]/)?.[1]
      if (attributes.includes('@relation') && relationFields) {
        const foreignKeyColumns = [...relationFields.matchAll(/(\w+)/g)].map(([, name]) => name)
        const name = `${modelName}_${foreignKeyColumns.join('_')}_fkey`
        const onDelete = attributes.match(/onDelete:\s*(\w+)/i)?.[1]
          ?? (optional ? 'SetNull' : 'Restrict')
        const onUpdate = attributes.match(/onUpdate:\s*(\w+)/i)?.[1] ?? 'Cascade'
        constraintNames.add(name)
        foreignKeyRules.set(name, {
          name,
          onDelete: normalizePrismaAction(onDelete),
          onUpdate: normalizePrismaAction(onUpdate),
        })
      }
    }

    for (const [, attribute, fieldList] of block.matchAll(/^\s*@@(id|unique|index)\s*\(\s*\[([^\]]+)\]/gm)) {
      const fieldNames = fieldList
        .split(',')
        .map((field) => field.trim().match(/^(\w+)/)?.[1])
        .filter((field): field is string => Boolean(field))
      const name = attribute === 'id'
        ? `${modelName}_pkey`
        : `${modelName}_${fieldNames.join('_')}_${attribute === 'unique' ? 'key' : 'idx'}`
      if (attribute === 'index') indexNames.add(name)
      else constraintNames.add(name)
    }

    models.set(modelName, fields)
  }

  return {
    models,
    modelNames: new Set(models.keys()),
    indexNames,
    constraintNames,
    foreignKeyRules,
    columnDefaults,
  }
}

function normalizePrismaAction(action: string): string {
  return action.replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase()
}

function normalizeSqlDefault(value: string): string {
  let normalized = value.trim().replace(/,\s*$/, '')
  while (normalized.startsWith('(') && normalized.endsWith(')')) {
    normalized = normalized.slice(1, -1).trim()
  }
  if (/^current_timestamp(?:\s*\(\s*\))?$/i.test(normalized)) return 'CURRENT_TIMESTAMP'
  if (/^(true|false)$/i.test(normalized)) return normalized.toUpperCase()
  if (/^-?\d+(?:\.\d+)?$/.test(normalized)) return normalized
  if (normalized.startsWith("'") && normalized.endsWith("'")) return normalized
  return normalized.toUpperCase().replace(/\s+/g, ' ')
}

function parsePrismaDefault(attributes: string): string | null {
  const expression = attributes.match(/@default\(((?:[^()]|\([^()]*\))*)\)/)?.[1]?.trim()
  if (!expression || /^(?:uuid|cuid|ulid|autoincrement)\(\)$/i.test(expression)) return null
  if (/^now\(\)$/i.test(expression)) return 'CURRENT_TIMESTAMP'
  const quotedString = expression.match(/^"(.*)"$/)
  if (quotedString) {
    return normalizeSqlDefault(`'${quotedString[1].replace(/'/g, "''")}'`)
  }
  if (/^(?:true|false|-?\d+(?:\.\d+)?)$/i.test(expression)) {
    return normalizeSqlDefault(expression)
  }
  const enumValue = expression.match(/^([A-Za-z_]\w*)$/)
  if (enumValue) return normalizeSqlDefault(`'${enumValue[1]}'`)
  return normalizeSqlDefault(expression)
}

function parseMigrationColumnDefaults(sql: string): Map<string, string | null> {
  const defaults = new Map<string, string | null>()
  const setDefinition = (table: string, column: string, definition: string) => {
    const defaultValue = definition.match(
      /\bDEFAULT\s+((?:'(?:(?:'')|[^'])*')|"(?:[^"]|"")*"|[A-Za-z_][\w]*(?:\s*\([^)]*\))?|-?\d+(?:\.\d+)?)/i
    )?.[1]
    defaults.set(
      `${table}.${column}`,
      defaultValue === undefined ? null : normalizeSqlDefault(defaultValue)
    )
  }

  for (const [, table, body] of sql.matchAll(/CREATE\s+TABLE\s+"([^"]+)"\s*\(([\s\S]*?)\);/gi)) {
    for (const line of body.split(/\r?\n/)) {
      const column = line.match(
        /^\s*"([^"]+)"\s+(?:TEXT|BOOLEAN|INTEGER|DOUBLE\s+PRECISION|TIMESTAMP(?:\(\d+\))?)(.*?),?\s*$/i
      )
      if (column) setDefinition(table, column[1], column[2])
    }
  }
  for (const [, table, body] of sql.matchAll(/ALTER\s+TABLE\s+"([^"]+)"([\s\S]*?);/gi)) {
    for (const [, column, definition] of body.matchAll(/\bADD\s+COLUMN\s+"([^"]+)"\s+([^,\r\n]+)/gi)) {
      setDefinition(table, column, definition)
    }
    for (const [, column, value] of body.matchAll(/\bALTER\s+COLUMN\s+"([^"]+)"\s+SET\s+DEFAULT\s+([^,\r\n]+)/gi)) {
      defaults.set(`${table}.${column}`, normalizeSqlDefault(value))
    }
    for (const [, column] of body.matchAll(/\bALTER\s+COLUMN\s+"([^"]+)"\s+DROP\s+DEFAULT/gi)) {
      defaults.set(`${table}.${column}`, null)
    }
  }
  return defaults
}

function parseForeignKeyRules(sql: string): ForeignKeyRule[] {
  const statements = [
    ...[...sql.matchAll(/CREATE\s+TABLE\s+"([^"]+)"\s*\(([\s\S]*?)\);/gi)].map(([, , body]) => body),
    ...[...sql.matchAll(/ALTER\s+TABLE\s+"([^"]+)"([\s\S]*?);/gi)].map(([, , body]) => body),
  ]
  const rules: ForeignKeyRule[] = []
  for (const body of statements) {
    for (const [, name, , , , deleteAction, updateAction] of body.matchAll(
      /\bCONSTRAINT\s+"([^"]+)"\s+FOREIGN\s+KEY\s*\("([^"]+)"\)\s+REFERENCES\s+"([^"]+)"\s*\("([^"]+)"\)(?:\s+ON\s+DELETE\s+(CASCADE|RESTRICT|SET\s+NULL|SET\s+DEFAULT|NO\s+ACTION))?(?:\s+ON\s+UPDATE\s+(CASCADE|RESTRICT|SET\s+NULL|SET\s+DEFAULT|NO\s+ACTION))?/gi
    )) {
      rules.push({
        name,
        onDelete: (deleteAction ?? 'NO ACTION').toUpperCase().replace(/\s+/g, ' '),
        onUpdate: (updateAction ?? 'NO ACTION').toUpperCase().replace(/\s+/g, ' '),
      })
    }
  }
  return rules
}

function parseCreateTables(sql: string): Map<string, Set<string>> {
  const tables = new Map<string, Set<string>>()
  const statements = sql.matchAll(/CREATE\s+TABLE\s+"([^"]+)"\s*\(([\s\S]*?)\);/gi)

  for (const [, table, body] of statements) {
    const columns = new Set<string>()
    for (const [, column] of body.matchAll(/^\s*"([^"]+)"\s+(?:TEXT|BOOLEAN|INTEGER|DOUBLE\s+PRECISION|TIMESTAMP(?:\(\d+\))?)(?:\s|,|$)/gim)) {
      columns.add(column)
    }
    tables.set(table, columns)
  }
  return tables
}

function parseAddedColumns(sql: string): SqlObject[] {
  const added: SqlObject[] = []
  for (const [, table, body] of sql.matchAll(/ALTER\s+TABLE\s+"([^"]+)"([\s\S]*?);/gi)) {
    for (const [, column] of body.matchAll(/\bADD\s+COLUMN\s+"([^"]+)"/gi)) {
      added.push({ key: `${table}.${column}`, table })
    }
  }
  return added
}

function parseIndexes(sql: string): Array<SqlObject & { name: string; definition: string; partial: boolean }> {
  const indexes: Array<SqlObject & { name: string; definition: string; partial: boolean }> = []
  for (const [, , name, table, definition] of sql.matchAll(/CREATE\s+(UNIQUE\s+)?INDEX\s+"([^"]+)"\s+ON\s+"([^"]+)"([\s\S]*?);/gi)) {
    indexes.push({
      key: `${table}.${name}`,
      name,
      table,
      definition,
      partial: /\bWHERE\b/i.test(definition),
    })
  }
  return indexes
}

function parseConstraints(sql: string): Array<SqlObject & { name: string; kind: string }> {
  const constraints: Array<SqlObject & { name: string; kind: string }> = []
  const statements = [
    ...[...sql.matchAll(/CREATE\s+TABLE\s+"([^"]+)"\s*\(([\s\S]*?)\);/gi)].map(([, table, body]) => [table, body] as const),
    ...[...sql.matchAll(/ALTER\s+TABLE\s+"([^"]+)"([\s\S]*?);/gi)].map(([, table, body]) => [table, body] as const),
  ]
  for (const [table, body] of statements) {
    for (const [, name, kind] of body.matchAll(/\bCONSTRAINT\s+"([^"]+)"\s+(PRIMARY\s+KEY|UNIQUE|FOREIGN\s+KEY|CHECK)\b/gi)) {
      constraints.push({ key: name, name, kind: kind.toUpperCase(), table })
    }
  }
  return constraints
}

function parseRollbackDrops(sql: string): {
  tables: Set<string>
  columns: Set<string>
  indexes: Set<string>
  constraints: Set<string>
} {
  const tables = new Set(matches(sql, /\bDROP\s+TABLE\s+IF\s+EXISTS\s+"([^"]+)"/gi))
  const indexes = new Set(matches(sql, /\bDROP\s+INDEX\s+IF\s+EXISTS\s+"([^"]+)"/gi))
  const columns = new Set<string>()
  const constraints = new Set<string>()

  for (const [, table, body] of sql.matchAll(/ALTER\s+TABLE\s+"([^"]+)"([\s\S]*?);/gi)) {
    for (const [, column] of body.matchAll(/\bDROP\s+COLUMN\s+IF\s+EXISTS\s+"([^"]+)"/gi)) {
      columns.add(`${table}.${column}`)
    }
    for (const [, name] of body.matchAll(/\bDROP\s+CONSTRAINT\s+IF\s+EXISTS\s+"([^"]+)"/gi)) {
      constraints.add(name)
    }
  }
  return { tables, columns, indexes, constraints }
}

function sorted(values: Iterable<string>): string[] {
  return [...values].sort((a, b) => a.localeCompare(b))
}

export function analyzeM2Static(input: M2Inputs): M2StaticReport {
  const migrationSql = stripSqlComments(input.migration)
  const rollbackSql = stripSqlComments(input.rollback)
  const verifySql = stripSqlComments(input.verify)
  const prisma = parsePrismaModels(input.schema)
  const createdTables = parseCreateTables(migrationSql)
  const addedColumns = parseAddedColumns(migrationSql)
  const migrationIndexes = parseIndexes(migrationSql)
  const migrationConstraints = parseConstraints(migrationSql)
  const migrationForeignKeyRules = parseForeignKeyRules(migrationSql)
  const migrationColumnDefaults = parseMigrationColumnDefaults(migrationSql)
  const rollbackDrops = parseRollbackDrops(rollbackSql)
  const migrationCreatedTableColumns = [...createdTables.values()].reduce((count, columns) => count + columns.size, 0)

  const migrationObjects = new Set<string>()
  const rollbackObjects = new Set<string>()
  for (const table of createdTables.keys()) migrationObjects.add(`table:${table}`)
  for (const table of rollbackDrops.tables) rollbackObjects.add(`table:${table}`)
  for (const [table, columns] of createdTables) {
    for (const column of columns) {
      migrationObjects.add(`column:${table}.${column}`)
      if (rollbackDrops.tables.has(table)) rollbackObjects.add(`column:${table}.${column}`)
    }
  }
  for (const column of addedColumns) migrationObjects.add(`column:${column.key}`)
  for (const column of rollbackDrops.columns) rollbackObjects.add(`column:${column}`)
  for (const index of migrationIndexes) migrationObjects.add(`index:${index.name}`)
  for (const index of rollbackDrops.indexes) rollbackObjects.add(`index:${index}`)
  for (const constraint of migrationConstraints) {
    migrationObjects.add(`constraint:${constraint.name}`)
    if (createdTables.has(constraint.table ?? '')) rollbackObjects.add(`constraint:${constraint.name}`)
  }
  for (const [, name] of rollbackSql.matchAll(/\bDROP\s+CONSTRAINT\s+IF\s+EXISTS\s+"([^"]+)"/gi)) {
    rollbackObjects.add(`constraint:${name}`)
  }

  const allMigrationColumns = new Map<string, Set<string>>()
  for (const [table, columns] of createdTables) allMigrationColumns.set(table, new Set(columns))
  for (const { key, table } of addedColumns) {
    if (!table) continue
    if (!allMigrationColumns.has(table)) allMigrationColumns.set(table, new Set())
    allMigrationColumns.get(table)?.add(key.split('.').pop() ?? key)
  }
  const missingColumns: string[] = []
  for (const [table, columns] of allMigrationColumns) {
    const declared = prisma.models.get(table) ?? new Set<string>()
    for (const column of columns) {
      if (!declared.has(column)) missingColumns.push(`${table}.${column}`)
    }
  }

  const knownPartialIndexes = migrationIndexes.filter((index) => index.partial).map((index) => index.name)
  const missingIndexes = migrationIndexes
    .filter((index) => !index.partial && !prisma.indexNames.has(index.name))
    .map((index) => index.name)
  const knownChecks = migrationConstraints.filter((constraint) => constraint.kind === 'CHECK').map((constraint) => constraint.name)
  const missingConstraints = migrationConstraints
    .filter((constraint) => constraint.kind !== 'CHECK' && !prisma.constraintNames.has(constraint.name))
    .map((constraint) => `${constraint.kind} ${constraint.name}`)
  const foreignKeyDrift = migrationForeignKeyRules.flatMap((rule) => {
    const expected = prisma.foreignKeyRules.get(rule.name)
    if (!expected) return []
    if (expected.onDelete === rule.onDelete && expected.onUpdate === rule.onUpdate) return []
    return [
      `${rule.name}: schema ON DELETE ${expected.onDelete} / ON UPDATE ${expected.onUpdate}; migration ON DELETE ${rule.onDelete} / ON UPDATE ${rule.onUpdate}`,
    ]
  })
  const columnDefaultDrift = [...migrationColumnDefaults].flatMap(([key, migrationDefault]) => {
    const schemaDefault = prisma.columnDefaults.get(key)
    if (schemaDefault === migrationDefault) return []
    return [
      `${key}: schema DEFAULT ${schemaDefault ?? 'none'}; migration DEFAULT ${migrationDefault ?? 'none'}`,
    ]
  })

  const indexFilter = verifySql.match(/indexname\s+IN\s*\(([\s\S]*?)\)/i)?.[1] ?? ''
  const verifyIndexes = matches(indexFilter, /'([^']+)'/g)
  const addedColumnFilter = verifySql.match(
    /WITH\s+expected_columns\s*\(\s*table_name\s*,\s*column_name\s*\)\s+AS\s*\(\s*VALUES([\s\S]*?)\)\s*SELECT/i,
  )?.[1] ?? ''
  const verifyAddedColumns = [...addedColumnFilter.matchAll(/\(\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/g)]
    .map(([, table, column]) => `${table}.${column}`)
  const checkFilter = verifySql.match(/conname\s+IN\s*\(([\s\S]*?)\)/i)?.[1]
  const verifyChecks = checkFilter ? matches(checkFilter, /'([^']+)'/g) : null
  const expectedAddedColumnCount = Number(verifySql.match(/\\set\s+expected_m2_add_column_count\s+(\d+)/i)?.[1] ?? NaN)
  const expectedIndexCount = Number(verifySql.match(/\\set\s+expected_m2_index_count\s+(\d+)/i)?.[1] ?? NaN)
  const expectedCheckCount = Number(verifySql.match(/\\set\s+expected_m2_check_count\s+(\d+)/i)?.[1] ?? NaN)
  const verifyAddedColumnSet = new Set(verifyAddedColumns)
  const migrationAddedColumnSet = new Set(addedColumns.map(({ key }) => key))
  const guestSubscriptionColumn = 'Guest.tamuLangganan'
  const guestSubscriptionDrift =
    prisma.models.has('Guest') &&
    (!prisma.models.get('Guest')?.has('tamuLangganan') ||
      !migrationAddedColumnSet.has(guestSubscriptionColumn) ||
      !rollbackDrops.columns.has(guestSubscriptionColumn) ||
      !verifyAddedColumnSet.has(guestSubscriptionColumn))
      ? [`${guestSubscriptionColumn} must be declared, migrated, verified, and rolled back`]
      : []
  const verifyAddedColumnsMissingFromMigration = sorted([...verifyAddedColumnSet].filter((column) => !migrationAddedColumnSet.has(column)))
  const migrationAddedColumnsMissingFromVerify = sorted([...migrationAddedColumnSet].filter((column) => !verifyAddedColumnSet.has(column)))
  const verifyIndexSet = new Set(verifyIndexes)
  const migrationIndexNames = new Set(migrationIndexes.map((index) => index.name))
  const verifyIndexSetMissingFromMigration = sorted([...verifyIndexSet].filter((name) => !migrationIndexNames.has(name)))
  const migrationIndexSetMissingFromVerify = sorted([...migrationIndexNames].filter((name) => !verifyIndexSet.has(name)))
  const migrationCheckNames = new Set(knownChecks)
  const verifyCheckSet = new Set(verifyChecks ?? [])
  const verifyCheckSetMissingFromMigration = sorted([...verifyCheckSet].filter((name) => !migrationCheckNames.has(name)))
  const migrationCheckSetMissingFromVerify = sorted([...migrationCheckNames].filter((name) => !verifyCheckSet.has(name)))
  const runbookIndexMatch = input.runbook.match(/EXPECTED\s+M2\s+INDEX(?:ES)?\s*:\s*(\d+)/i)
  const runbookCheckMatch = input.runbook.match(/EXPECTED\s+M2\s+CHECK\s+CONSTRAINTS\s*:\s*(\d+)/i)
  const runbookAddedColumnMatch = input.runbook.match(/EXPECTED\s+M2\s+ADD(?:ED)?\s+COLUMNS\s*:\s*(\d+)/i)

  const counts = {
    prismaModels: prisma.modelNames.size,
    migrationTables: createdTables.size,
    migrationCreatedTableColumns,
    migrationAddedColumns: addedColumns.length,
    migrationColumns: migrationCreatedTableColumns + addedColumns.length,
    migrationIndexes: migrationIndexes.length,
    migrationConstraints: migrationConstraints.length,
    migrationChecks: knownChecks.length,
    verifyAddedColumnsExpected: Number.isNaN(expectedAddedColumnCount) ? null : expectedAddedColumnCount,
    verifyIndexesExpected: Number.isNaN(expectedIndexCount) ? null : expectedIndexCount,
    verifyChecksExpected: Number.isNaN(expectedCheckCount) ? null : expectedCheckCount,
    runbookAddedColumnsExpected: runbookAddedColumnMatch ? Number(runbookAddedColumnMatch[1]) : null,
    runbookIndexesExpected: runbookIndexMatch ? Number(runbookIndexMatch[1]) : null,
    runbookChecksExpected: runbookCheckMatch ? Number(runbookCheckMatch[1]) : null,
  }

  return {
    counts,
    rollbackDifferences: {
      migrationMissingFromRollback: sorted([...migrationObjects].filter((object) => !rollbackObjects.has(object))),
      rollbackMissingFromMigration: sorted([...rollbackObjects].filter((object) => !migrationObjects.has(object))),
    },
    migrationAddedColumnsByTable: [...new Set(addedColumns.map(({ table }) => table).filter((table): table is string => Boolean(table)))]
      .sort((a, b) => a.localeCompare(b))
      .map((table) => ({
        table,
        columns: addedColumns.filter((column) => column.table === table).map(({ key }) => key.slice(table.length + 1)),
      })),
    expectedCountsAgree: {
      verifyAddedColumns: counts.verifyAddedColumnsExpected === counts.migrationAddedColumns &&
        verifyAddedColumns.length === counts.migrationAddedColumns &&
        verifyAddedColumnsMissingFromMigration.length === 0 &&
        migrationAddedColumnsMissingFromVerify.length === 0,
      verifyIndexes: counts.verifyIndexesExpected === counts.migrationIndexes && verifyIndexes.length === counts.migrationIndexes,
      runbook: counts.runbookAddedColumnsExpected === counts.migrationAddedColumns &&
        counts.runbookIndexesExpected === counts.migrationIndexes &&
        counts.runbookChecksExpected === counts.migrationChecks,
      verifyChecks: counts.verifyChecksExpected === counts.migrationChecks &&
        !Number.isNaN(expectedCheckCount) &&
        verifyChecks?.length === counts.migrationChecks &&
        migrationCheckSetMissingFromVerify.length === 0 &&
        verifyCheckSetMissingFromMigration.length === 0,
    },
    schemaDrift: {
      columns: sorted([...missingColumns, ...guestSubscriptionDrift]),
      indexes: sorted(missingIndexes),
      constraints: sorted(missingConstraints),
      foreignKeys: sorted(foreignKeyDrift),
      columnDefaults: sorted(columnDefaultDrift),
      knownChecks: sorted(knownChecks),
      knownPartialIndexes: sorted(knownPartialIndexes),
    },
    verifyIndexesMissingFromMigration: verifyIndexSetMissingFromMigration,
    migrationIndexesMissingFromVerify: migrationIndexSetMissingFromVerify,
    verifyAddedColumnsMissingFromMigration,
    migrationAddedColumnsMissingFromVerify,
    verifyChecksMissingFromMigration: verifyCheckSetMissingFromMigration,
    migrationChecksMissingFromVerify: migrationCheckSetMissingFromVerify,
  }
}

function readInputFiles(root: string): M2Inputs {
  const migrationDirectory = path.join(root, 'prisma', 'migrations', '20261129000000_hotel_dinar_m2')
  return {
    schema: fs.readFileSync(path.join(root, 'prisma', 'schema.prisma'), 'utf8'),
    migration: fs.readFileSync(path.join(migrationDirectory, 'migration.sql'), 'utf8'),
    rollback: fs.readFileSync(path.join(migrationDirectory, 'rollback.sql'), 'utf8'),
    verify: fs.readFileSync(path.join(root, 'scripts', 'verify-m2.sql'), 'utf8'),
    runbook: fs.readFileSync(path.join(root, 'docs', 'RUNBOOK-M2-TEST.md'), 'utf8'),
  }
}

function printReport(report: M2StaticReport): void {
  const { counts, rollbackDifferences, schemaDrift } = report
  console.log('M2 static schema-to-SQL check (no database connection)')
  console.log(`Prisma models: ${counts.prismaModels}`)
  console.log(`Migration CREATE TABLE: ${counts.migrationTables}`)
  console.log(`Migration CREATE TABLE columns: ${counts.migrationCreatedTableColumns}`)
  console.log(`Migration ADD COLUMN: ${counts.migrationAddedColumns}`)
  console.log(`Migration columns total: ${counts.migrationColumns}`)
  console.log(`Migration CREATE INDEX: ${counts.migrationIndexes}`)
  console.log(`Migration named constraints: ${counts.migrationConstraints}`)
  console.log(`Migration CHECK constraints (not modeled by Prisma): ${counts.migrationChecks}`)
  console.log('Migration ADD COLUMN by table:')
  for (const { table, columns } of report.migrationAddedColumnsByTable) {
    console.log(`  ${table} (${columns.length}): ${columns.join(', ')}`)
  }
  console.log(`verify-m2.sql expected added columns: ${counts.verifyAddedColumnsExpected ?? 'not stated'}`)
  console.log(`verify-m2.sql expected index names: ${counts.verifyIndexesExpected ?? 'not stated'}`)
  console.log(`verify-m2.sql expected CHECK constraints: ${counts.verifyChecksExpected ?? 'not stated'}`)
  console.log(`Runbook expected added columns / indexes / CHECK constraints: ${counts.runbookAddedColumnsExpected ?? 'not stated'} / ${counts.runbookIndexesExpected ?? 'not stated'} / ${counts.runbookChecksExpected ?? 'not stated'}`)
  console.log(`Expected added-column / index / CHECK / runbook count agreement: ${report.expectedCountsAgree.verifyAddedColumns ? 'pass' : 'FAIL'} / ${report.expectedCountsAgree.verifyIndexes ? 'pass' : 'FAIL'} / ${report.expectedCountsAgree.verifyChecks ? 'pass' : 'FAIL'} / ${report.expectedCountsAgree.runbook ? 'pass' : 'FAIL'}`)
  console.log(`Added-column inventory disagreement with verify-m2.sql: ${report.verifyAddedColumnsMissingFromMigration.length + report.migrationAddedColumnsMissingFromVerify.length ? [...report.verifyAddedColumnsMissingFromMigration, ...report.migrationAddedColumnsMissingFromVerify].join(', ') : 'none'}`)
  console.log(`Migration objects missing from rollback: ${rollbackDifferences.migrationMissingFromRollback.length ? rollbackDifferences.migrationMissingFromRollback.join(', ') : 'none'}`)
  console.log(`Rollback objects missing from migration: ${rollbackDifferences.rollbackMissingFromMigration.length ? rollbackDifferences.rollbackMissingFromMigration.join(', ') : 'none'}`)
  console.log(`Migration columns not declared in Prisma: ${schemaDrift.columns.length ? schemaDrift.columns.join(', ') : 'none'}`)
  console.log(`Migration indexes not declared in Prisma: ${schemaDrift.indexes.length ? schemaDrift.indexes.join(', ') : 'none'}`)
  console.log(`Migration constraints not declared in Prisma (excluding CHECK): ${schemaDrift.constraints.length ? schemaDrift.constraints.join(', ') : 'none'}`)
  console.log(`Foreign-key action drift: ${schemaDrift.foreignKeys.length ? schemaDrift.foreignKeys.join('; ') : 'none'}`)
  console.log(`Column-default drift: ${schemaDrift.columnDefaults.length ? schemaDrift.columnDefaults.join('; ') : 'none'}`)
  console.log(`Known non-modeled CHECK constraints (${schemaDrift.knownChecks.length}): ${schemaDrift.knownChecks.join(', ')}`)
  console.log(`Known non-modeled partial indexes (${schemaDrift.knownPartialIndexes.length}): ${schemaDrift.knownPartialIndexes.join(', ')}`)
  console.log(`Index inventory disagreement with verify-m2.sql: ${report.verifyIndexesMissingFromMigration.length + report.migrationIndexesMissingFromVerify.length ? [...report.verifyIndexesMissingFromMigration, ...report.migrationIndexesMissingFromVerify].join(', ') : 'none'}`)
  console.log(`CHECK inventory disagreement with verify-m2.sql: ${report.verifyChecksMissingFromMigration.length + report.migrationChecksMissingFromVerify.length ? [...report.verifyChecksMissingFromMigration, ...report.migrationChecksMissingFromVerify].join(', ') : 'none'}`)

  const drift = schemaDrift.columns.length + schemaDrift.indexes.length + schemaDrift.constraints.length +
    schemaDrift.foreignKeys.length + schemaDrift.columnDefaults.length
  const rollbackDrift = rollbackDifferences.migrationMissingFromRollback.length + rollbackDifferences.rollbackMissingFromMigration.length
  if (drift > 0 || rollbackDrift > 0 || hasM2StaticFailures(report)) {
    process.exitCode = 1
  }
}

export function hasM2StaticFailures(report: M2StaticReport): boolean {
  return report.schemaDrift.columns.length > 0 ||
    report.schemaDrift.indexes.length > 0 ||
    report.schemaDrift.constraints.length > 0 ||
    report.schemaDrift.foreignKeys.length > 0 ||
    report.schemaDrift.columnDefaults.length > 0 ||
    !report.expectedCountsAgree.verifyIndexes ||
    !report.expectedCountsAgree.verifyAddedColumns ||
    !report.expectedCountsAgree.verifyChecks ||
    !report.expectedCountsAgree.runbook ||
    report.verifyIndexesMissingFromMigration.length > 0 ||
    report.migrationIndexesMissingFromVerify.length > 0 ||
    report.verifyAddedColumnsMissingFromMigration.length > 0 ||
    report.migrationAddedColumnsMissingFromVerify.length > 0 ||
    report.verifyChecksMissingFromMigration.length > 0 ||
    report.migrationChecksMissingFromVerify.length > 0 ||
    report.rollbackDifferences.migrationMissingFromRollback.length > 0 ||
    report.rollbackDifferences.rollbackMissingFromMigration.length > 0
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('/scripts/check-m2-static.ts')) {
  printReport(analyzeM2Static(readInputFiles(process.cwd())))
}
