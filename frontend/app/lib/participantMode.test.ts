import { expect, it } from 'vitest'
import { participantModeOf } from './participantMode'

it('liest self nur bei genau diesem Wert, sonst guardian (fehlendes Feld = bisheriges Verhalten)', () => {
  expect(participantModeOf({ participant_mode: 'self' })).toBe('self')
  expect(participantModeOf({ participant_mode: 'guardian' })).toBe('guardian')
  expect(participantModeOf({})).toBe('guardian')
  expect(participantModeOf({ participant_mode: 'SELF' })).toBe('guardian')
  expect(participantModeOf(null)).toBe('guardian')
})
