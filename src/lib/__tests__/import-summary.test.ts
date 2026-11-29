import { describe, expect, it } from 'vitest'
import { createImportBatchSummary } from '../import-summary'

describe('M7 ImportBatch summary privacy', () => {
  it('stores counts and review row numbers only, never cell contents', () => {
    const importInput = {
      totalRowsRead: 4,
      importedRowCount: 2,
      skippedDuplicateCount: 1,
      needsReviewCount: 1,
      reviewRowNumbers: [4],
      cellValues: ['guest name', 'identity number', 'payment note'],
    }

    const summary = createImportBatchSummary(importInput)
    expect(summary).toEqual({
      totalRowsRead: 4,
      importedRowCount: 2,
      skippedDuplicateCount: 1,
      needsReviewCount: 1,
      reviewRowNumbers: [4],
    })
    expect(JSON.stringify(summary)).not.toContain('guest name')
    expect(JSON.stringify(summary)).not.toContain('identity number')
    expect(JSON.stringify(summary)).not.toContain('payment note')
  })

  it('rejects duplicate or invalid review row numbers', () => {
    expect(() =>
      createImportBatchSummary({
        totalRowsRead: 2,
        importedRowCount: 0,
        skippedDuplicateCount: 0,
        needsReviewCount: 2,
        reviewRowNumbers: [2, 2],
      })
    ).toThrow(/unique positive row numbers/)
  })
})
