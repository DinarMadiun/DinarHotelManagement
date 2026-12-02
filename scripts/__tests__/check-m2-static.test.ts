import { describe, expect, it } from 'vitest'
import { analyzeM2Static } from '../check-m2-static'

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
  verify: `indexname IN ('Fresh_name_idx')`,
  runbook: `EXPECTED M2 INDEXES: 2\nEXPECTED M2 CHECK CONSTRAINTS: 1`,
}

describe('analyzeM2Static', () => {
  it('counts fixture objects and separates the supported schema exceptions', () => {
    const report = analyzeM2Static(fixture)

    expect(report.counts).toEqual({
      prismaModels: 2,
      migrationTables: 1,
      migrationAddedColumns: 1,
      migrationIndexes: 2,
      migrationConstraints: 2,
      migrationChecks: 1,
      verifyIndexesExpected: 1,
      verifyChecksExpected: null,
      runbookIndexesExpected: 2,
      runbookChecksExpected: 1,
    })
    expect(report.rollbackDifferences).toEqual({
      migrationMissingFromRollback: [],
      rollbackMissingFromMigration: [],
    })
    expect(report.expectedCountsAgree).toEqual({
      verifyIndexes: false,
      runbook: true,
    })
    expect(report.schemaDrift).toEqual({
      columns: [],
      indexes: [],
      constraints: [],
      knownChecks: ['Existing_extra_check'],
      knownPartialIndexes: ['Existing_extra_key'],
    })
    expect(report.migrationIndexesMissingFromVerify).toEqual(['Existing_extra_key'])
  })
})
