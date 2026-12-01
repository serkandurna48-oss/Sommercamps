/**
 * Column count for card grids on wide screens, chosen so four cards form 2 × 2 instead of 3 + 1:
 * 1 card stays single, 2 and 4 cards use two columns, everything else three.
 */
export function balancedCols(count: number): 1 | 2 | 3 {
  if (count <= 1) return 1
  if (count === 2 || count === 4) return 2
  return 3
}
