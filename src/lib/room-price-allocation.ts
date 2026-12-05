export interface RoomPriceAllocationTarget {
  id: string
  roomNumber: string
  amount: number
}

export interface RoomPriceAllocation {
  id: string
  roomNumber: string
  allocatedAmount: number
  isAnchor: boolean
}

export function allocateWholeRupiahProportionally(
  amount: number,
  targets: RoomPriceAllocationTarget[]
): RoomPriceAllocation[] {
  const roundedAmount = Math.round(amount)
  if (!Number.isSafeInteger(roundedAmount) || roundedAmount < 0) {
    throw new Error('Amount must be a non-negative whole Rupiah amount')
  }
  if (targets.length === 0) {
    throw new Error('At least one room is required for proportional allocation')
  }

  const sorted = [...targets].sort((a, b) =>
    a.roomNumber.localeCompare(b.roomNumber, 'id-ID', { numeric: true })
  )
  const weights = sorted.map((target) => {
    const weight = Math.max(0, Math.round(target.amount))
    if (!Number.isSafeInteger(weight)) {
      throw new Error('Every allocation target must be a safe Rupiah amount')
    }
    return weight
  })
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  if (!Number.isSafeInteger(totalWeight)) {
    throw new Error('The combined allocation target exceeds the supported Rupiah range')
  }

  const allocations = weights.map((weight) =>
    totalWeight > 0 ? Math.floor((roundedAmount * weight) / totalWeight) : 0
  )
  if (totalWeight === 0 || roundedAmount === totalWeight) {
    if (totalWeight === 0) allocations[0] = roundedAmount
    else weights.forEach((weight, index) => (allocations[index] = weight))
  } else {
    const remainder = roundedAmount - allocations.reduce((sum, share) => sum + share, 0)
    allocations[0] += remainder
  }

  return sorted.map((target, index) => ({
    id: target.id,
    roomNumber: target.roomNumber,
    allocatedAmount: allocations[index],
    isAnchor: index === 0,
  }))
}
