import { describe, expect, it } from 'vitest'
import { analyzeM2Static, hasM2StaticFailures } from '../check-m2-static'

const fixture = {
  schema: `
model Existing {
  id String @id
  extra String?
}

model Fresh {
  id String @id
  name String
  @@index([name])
}
`,
  migration: `
CREATE TABLE "Fresh" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  CONSTRAINT "Fresh_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "Existing"
  ADD COLUMN "extra" TEXT,
  ADD CONSTRAINT "Existing_extra_check" CHECK ("extra" IS NULL);
CREATE INDEX "Fresh_name_idx" ON "Fresh"("name");
CREATE UNIQUE INDEX "Existing_extra_key" ON "Existing"("extra") WHERE "extra" IS NOT NULL;
`,
  rollback: `
DROP INDEX IF EXISTS "Existing_extra_key";
DROP INDEX IF EXISTS "Fresh_name_idx";
ALTER TABLE "Existing"
  DROP CONSTRAINT IF EXISTS "Existing_extra_check",
  DROP COLUMN IF EXISTS "extra";
DROP TABLE IF EXISTS "Fresh";
`,
  verify: `
\\set expected_m2_add_column_count 1
\\set expected_m2_index_count 2
\\set expected_m2_check_count 1
WITH expected_columns(table_name, column_name) AS (
  VALUES ('Existing', 'extra')
)
SELECT COUNT(*) FROM expected_columns
indexname IN ('Fresh_name_idx', 'Existing_extra_key')
conname IN ('Existing_extra_check')
`,
  runbook: `EXPECTED M2 ADD COLUMNS: 1\nEXPECTED M2 INDEXES: 2\nEXPECTED M2 CHECK CONSTRAINTS: 1`,
}

describe('analyzeM2Static', () => {
  it('counts fixture objects and separates the supported schema exceptions', () => {
    const report = analyzeM2Static(fixture)

    expect(report.counts).toEqual({
      prismaModels: 2,
      migrationTables: 1,
      migrationCreatedTableColumns: 2,
      migrationAddedColumns: 1,
      migrationColumns: 3,
      migrationIndexes: 2,
      migrationConstraints: 2,
      migrationChecks: 1,
      verifyAddedColumnsExpected: 1,
      verifyIndexesExpected: 2,
      verifyChecksExpected: 1,
      runbookAddedColumnsExpected: 1,
      runbookIndexesExpected: 2,
      runbookChecksExpected: 1,
    })
    expect(report.rollbackDifferences).toEqual({
      migrationMissingFromRollback: [],
      rollbackMissingFromMigration: [],
    })
    expect(report.migrationAddedColumnsByTable).toEqual([
      { table: 'Existing', columns: ['extra'] },
    ])
    expect(report.expectedCountsAgree).toEqual({
      verifyAddedColumns: true,
      verifyIndexes: true,
      runbook: true,
      verifyChecks: true,
    })
    expect(report.schemaDrift).toEqual({
      columns: [],
      indexes: [],
      constraints: [],
      knownChecks: ['Existing_extra_check'],
      knownPartialIndexes: ['Existing_extra_key'],
    })
    expect(report.migrationIndexesMissingFromVerify).toEqual([])
    expect(report.migrationChecksMissingFromVerify).toEqual([])
    expect(hasM2StaticFailures(report)).toBe(false)
  })

  it('fails when an added column is absent from verify-m2.sql', () => {
    const report = analyzeM2Static({
      ...fixture,
      verify: fixture.verify.replace("  VALUES ('Existing', 'extra')\n", '  VALUES\n'),
    })

    expect(report.migrationAddedColumnsMissingFromVerify).toEqual(['Existing.extra'])
    expect(hasM2StaticFailures(report)).toBe(true)
  })

  it('fails when an added column is not dropped by the rollback', () => {
    const report = analyzeM2Static({
      ...fixture,
      rollback: fixture.rollback.replace('  DROP COLUMN IF EXISTS "extra";\n', ''),
    })

    expect(report.rollbackDifferences.migrationMissingFromRollback).toContain('column:Existing.extra')
    expect(hasM2StaticFailures(report)).toBe(true)
  })

  it('fails when a migration index is absent from verify-m2.sql', () => {
    const report = analyzeM2Static({
      ...fixture,
      verify: fixture.verify.replace(", 'Existing_extra_key'", ''),
    })

    expect(report.expectedCountsAgree.verifyIndexes).toBe(false)
    expect(report.migrationIndexesMissingFromVerify).toEqual(['Existing_extra_key'])
    expect(hasM2StaticFailures(report)).toBe(true)
  })

  it('fails when expected-count constants are missing from verify-m2.sql', () => {
    const report = analyzeM2Static({
      ...fixture,
      verify: fixture.verify
        .replace('\\set expected_m2_add_column_count 1\n', '')
        .replace('\\set expected_m2_index_count 2\n', '')
        .replace('\\set expected_m2_check_count 1\n', ''),
    })

    expect(report.counts.verifyAddedColumnsExpected).toBeNull()
    expect(report.counts.verifyIndexesExpected).toBeNull()
    expect(report.counts.verifyChecksExpected).toBeNull()
    expect(report.expectedCountsAgree.verifyAddedColumns).toBe(false)
    expect(report.expectedCountsAgree.verifyIndexes).toBe(false)
    expect(report.expectedCountsAgree.verifyChecks).toBe(false)
    expect(hasM2StaticFailures(report)).toBe(true)
  })

  it('does not let an object mentioned only in a rollback comment satisfy rollback parity', () => {
    const rollback = fixture.rollback
      .replace('  DROP COLUMN IF EXISTS "extra";\n', '')
      .replace('DROP TABLE IF EXISTS "Fresh";', '-- DROP COLUMN IF EXISTS "extra";\nDROP TABLE IF EXISTS "Fresh";')
    const report = analyzeM2Static({ ...fixture, rollback })

    expect(report.rollbackDifferences.migrationMissingFromRollback).toContain('column:Existing.extra')
    expect(hasM2StaticFailures(report)).toBe(true)
  })
})
