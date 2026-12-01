import { expect, it } from 'vitest'
import { balancedCols } from './cardGrid'

it('wählt die Spaltenzahl so, dass keine einzelne Restkarte entsteht', () => {
  expect([0, 1, 2, 3, 4, 5, 6, 7].map(balancedCols)).toEqual([1, 1, 2, 3, 2, 3, 3, 3])
})
