export interface ImportBatchSummaryInput {
  totalRowsRead: number
  importedRowCount: number
  skippedDuplicateCount: number
  needsReviewCount: number
  reviewRowNumbers: readonly number[]
}

export interface ImportBatchSummary {
  totalRowsRead: number
  importedRowCount: number
  skippedDuplicateCount: number
  needsReviewCount: number
  reviewRowNumbers: number[]
}

export function createImportBatchSummary(input: ImportBatchSummaryInput): ImportBatchSummary {
  const counts = [
    input.totalRowsRead,
    input.importedRowCount,
    input.skippedDuplicateCount,
    input.needsReviewCount,
  ]
  if (counts.some((value) => !Number.isSafeInteger(value) || value < 0)) {
    throw new Error('Import summary counts must be non-negative safe integers.')
  }

  const reviewRowNumbers = [...input.reviewRowNumbers]
  if (
    reviewRowNumbers.some((row) => !Number.isSafeInteger(row) || row < 1)
    || new Set(reviewRowNumbers).size !== reviewRowNumbers.length
  ) {
    throw new Error('Review rows must contain unique positive row numbers.')
  }
  if (reviewRowNumbers.length !== input.needsReviewCount) {
    throw new Error('Review row count must match needsReviewCount.')
  }

  return {
    totalRowsRead: input.totalRowsRead,
    importedRowCount: input.importedRowCount,
    skippedDuplicateCount: input.skippedDuplicateCount,
    needsReviewCount: input.needsReviewCount,
    reviewRowNumbers,
  }
}
