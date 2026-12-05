import { readdirSync, readFileSync } from 'node:fs'
import * as path from 'node:path'
import * as ts from 'typescript'
import { describe, expect, it } from 'vitest'
import {
  API_ROUTE_ACCESS_MATRIX,
  PAGE_ROUTE_ACCESS_MATRIX,
  ApiRouteMethod,
  ApiRoutePolicy,
} from '../permissions'

const HTTP_METHODS = new Set<ApiRouteMethod>([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
])
const MUTATING_METHODS = new Set<ApiRouteMethod>([
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
])

type RouteHandler = { method: ApiRouteMethod; bodyText: string }

function findRouteFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name)
    if (entry.isDirectory()) return findRouteFiles(entryPath)
    return entry.isFile() && entry.name === 'route.ts' ? [entryPath] : []
  })
}

function findPrintPages(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name)
    if (entry.isDirectory()) return findPrintPages(entryPath)
    return entry.isFile() && entry.name === 'page.tsx' &&
      path.basename(path.dirname(entryPath)) === 'print'
      ? [entryPath]
      : []
  })
}

function getExportedHandlers(filePath: string): RouteHandler[] {
  const source = readFileSync(filePath, 'utf8')
  const sourceFile = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true)
  const handlers: RouteHandler[] = []

  for (const statement of sourceFile.statements) {
    if (
      ts.isFunctionDeclaration(statement) &&
      statement.name &&
      HTTP_METHODS.has(statement.name.text as ApiRouteMethod) &&
      statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) &&
      statement.body
    ) {
      handlers.push({
        method: statement.name.text as ApiRouteMethod,
        bodyText: statement.body.getText(sourceFile),
      })
      continue
    }

    if (
      ts.isVariableStatement(statement) &&
      statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      for (const declaration of statement.declarationList.declarations) {
        if (
          !ts.isIdentifier(declaration.name) ||
          !HTTP_METHODS.has(declaration.name.text as ApiRouteMethod) ||
          !declaration.initializer ||
          (!ts.isArrowFunction(declaration.initializer) &&
            !ts.isFunctionExpression(declaration.initializer)) ||
          !declaration.initializer.body
        ) {
          continue
        }
        handlers.push({
          method: declaration.name.text as ApiRouteMethod,
          bodyText: declaration.initializer.body.getText(sourceFile),
        })
      }
    }
  }

  return handlers
}

function getRoutePath(apiRoot: string, filePath: string): string {
  const relativePath = path.relative(apiRoot, path.dirname(filePath))
  const suffix = relativePath === '.' ? '' : `/${relativePath.split(path.sep).join('/')}`
  return `/api${suffix}`
}

describe('M2A API route inventory', () => {
  const apiRoot = path.resolve(process.cwd(), 'src', 'app', 'api')
  const appRoot = path.resolve(process.cwd(), 'src', 'app')
  const routes = findRouteFiles(apiRoot).map((filePath) => ({
    path: getRoutePath(apiRoot, filePath),
    handlers: getExportedHandlers(filePath),
  }))

  it('maps every exported HTTP method to the documented access matrix', () => {
    const discovered = routes.flatMap(({ path: routePath, handlers }) =>
      handlers.map(({ method }) => `${routePath} ${method}`)
    )
    const mapped = Object.entries(API_ROUTE_ACCESS_MATRIX).flatMap(
      ([routePath, policies]) =>
        Object.keys(policies).map((method) => `${routePath} ${method}`)
    )

    expect(discovered.length).toBeGreaterThan(0)
    expect([...discovered].sort()).toEqual([...mapped].sort())
    const matrix = API_ROUTE_ACCESS_MATRIX as Readonly<
      Record<string, Partial<Record<ApiRouteMethod, ApiRoutePolicy>>>
    >
    for (const route of routes) {
      for (const handler of route.handlers) {
        const policy = matrix[route.path]?.[handler.method]
        expect(
          policy,
          `${route.path} ${handler.method} is missing a route policy`
        ).toBeDefined()
        if (MUTATING_METHODS.has(handler.method)) {
          expect(policy?.csrf).toBe(true)
        }
      }
    }
  })

  it('guards every mutating API handler with requireSameOrigin', () => {
    const unguarded = routes.flatMap(({ path: routePath, handlers }) =>
      handlers
        .filter(
          ({ method, bodyText }) =>
            MUTATING_METHODS.has(method) &&
            !/\brequireSameOrigin\s*\(/.test(bodyText)
        )
        .map(({ method }) => `${routePath} ${method}`)
    )

    expect(unguarded).toEqual([])
  })

  it('registers the visit print route and validates its server-side gates', () => {
    const printPages = findPrintPages(appRoot)
    const discovered = printPages.map((filePath) => {
      const relativePath = path.relative(appRoot, path.dirname(filePath))
      return `/${relativePath.split(path.sep).join('/')}`
    })
    expect(discovered).toEqual(['/kunjungan/[id]/print'])
    expect(PAGE_ROUTE_ACCESS_MATRIX['/kunjungan/[id]/print']).toEqual({
      permission: 'reservasi.read',
      financialKey: 'optional',
    })

    const printPath = printPages[0]
    const source = readFileSync(printPath, 'utf8')
    expect(source).toMatch(/\bgetCurrentUser\s*\(/)
    expect(source).toMatch(/\bisFinancialUnlocked\s*\(/)
    expect(source).toMatch(/\bprojectVisitReceipt\s*\(/)
    expect(source).not.toMatch(/rekeningTransfer|taxConfig|lateCheckOutWaivedReason/)
  })

  it('requires a financial key and safe audit events on both report exports', () => {
    for (const routePath of ['/api/exports/daily', '/api/exports/monthly']) {
      const matrix = API_ROUTE_ACCESS_MATRIX as Readonly<
        Record<string, Partial<Record<ApiRouteMethod, ApiRoutePolicy>>>
      >
      const policy = matrix[routePath]
      expect(policy?.GET?.financialKey).toBe('required')
      expect(policy?.GET?.permission).toBe('laporan.read')

      const routeFile = path.resolve(
        apiRoot,
        routePath.replace('/api/', ''),
        'route.ts'
      )
      const source = readFileSync(routeFile, 'utf8')
      expect(source).toMatch(/\bisFinancialUnlocked\s*\(/)
      expect(source).toMatch(/\bcan\s*\(\s*auth\.user\s*,\s*'laporan\.read'\s*\)/)
      expect(source).toMatch(/\bcreateAuditLog\s*\(/)
      expect(source).toMatch(/FINANCIAL_LOCKED_MESSAGE/)
    }
  })

  it('does not expose foreign-guest CSV export code or controls', () => {
    const guestPage = readFileSync(
      path.resolve(appRoot, '(dashboard)', 'tamu', 'page.tsx'),
      'utf8'
    )
    expect(guestPage).not.toMatch(/text\/csv|Ekspor WNA|APOA/i)
  })

  it('uses the server financial-key session without browser storage', () => {
    const contextSource = readFileSync(
      path.resolve(process.cwd(), 'src', 'components', 'FinancialKeyContext.tsx'),
      'utf8'
    )
    expect(contextSource).toMatch(/\/api\/financial-key\/session/)
    expect(contextSource).toMatch(/\/api\/financial-key\/unlock/)
    expect(contextSource).toMatch(/\/api\/financial-key\/change/)
    expect(contextSource).not.toMatch(/localStorage|sessionStorage/)

    const reportSource = readFileSync(
      path.resolve(appRoot, '(dashboard)', 'laporan', 'page.tsx'),
      'utf8'
    )
    const usersSource = readFileSync(
      path.resolve(appRoot, '(dashboard)', 'users', 'page.tsx'),
      'utf8'
    )
    expect(reportSource).toMatch(/if \(!financialUnlocked\)/)
    expect(usersSource).toMatch(/keyLoading \|\| !financialUnlocked/)

    const expenseSource = readFileSync(
      path.resolve(appRoot, '(dashboard)', 'pengeluaran', 'page.tsx'),
      'utf8'
    )
    const expenseApiSource = readFileSync(
      path.resolve(apiRoot, 'pengeluaran', 'route.ts'),
      'utf8'
    )
    const folioSource = readFileSync(
      path.resolve(appRoot, '(dashboard)', 'folio', 'page.tsx'),
      'utf8'
    )
    const propertySource = readFileSync(
      path.resolve(appRoot, '(dashboard)', 'properti', 'page.tsx'),
      'utf8'
    )
    const closeSource = readFileSync(
      path.resolve(appRoot, '(dashboard)', 'tutup-hari', 'page.tsx'),
      'utf8'
    )
    expect(expenseSource).toMatch(/if \(!financialUnlocked\)/)
    expect(expenseSource).toMatch(/JSON\.stringify\(lockedAcknowledgement\)/)
    expect(expenseSource).toMatch(/categoryOptions\.map/)
    expect(expenseSource).not.toMatch(/ID kategori/)
    expect(expenseApiSource).toMatch(/projectExpenseAcknowledgement\s*\(/)
    const categoryRoute = readFileSync(
      path.resolve(apiRoot, 'pengeluaran', 'categories', 'route.ts'),
      'utf8'
    )
    expect(
      (API_ROUTE_ACCESS_MATRIX as Readonly<
        Record<string, Partial<Record<ApiRouteMethod, ApiRoutePolicy>>>
      >)['/api/pengeluaran/categories']?.GET
    ).toEqual({ permission: 'pengeluaran.write', financialKey: 'none', csrf: false })
    expect(categoryRoute).toMatch(/select:\s*\{\s*id:\s*true,\s*nama:\s*true\s*\}/)
    expect(categoryRoute).not.toMatch(/nominal|pettyCash|recurringExpense|total/i)
    expect(folioSource).toMatch(/financialUnlocked && !c\.isVoid/)
    expect(propertySource).toMatch(/if \(!financialUnlocked\)/)
    expect(closeSource).toMatch(/if \(!financialUnlocked\)/)
  })
})
