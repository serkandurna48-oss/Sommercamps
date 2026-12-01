import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('../../../lib/supabaseServer', () => ({ getValidAccessToken: vi.fn() }))
vi.mock('../../../lib/saasAdminApi', async importOriginal => ({
  ...await importOriginal<typeof import('../../../lib/saasAdminApi')>(),
  createPlayerTrainingPlanAdmin: vi.fn(),
  updatePlayerTrainingPlanAdmin: vi.fn(),
  deletePlayerTrainingPlanAdmin: vi.fn(),
}))

import { revalidatePath } from 'next/cache'
import { getValidAccessToken } from '../../../lib/supabaseServer'
import {
  AdminAuthError, PlayerRecordError, createPlayerTrainingPlanAdmin, deletePlayerTrainingPlanAdmin, updatePlayerTrainingPlanAdmin,
} from '../../../lib/saasAdminApi'
import { createPlanAction, deletePlanAction, updatePlanAction } from './trainingPlanActions'

const initial = { error: null }
const SECRET = 'GEHEIM-Planinhalt-4711'
const DRAFT = {
  title: 'Block A', starts_on: '2027-01-04', notes: SECRET,
  days: [{ key: 'd1', name: 'Tag 1', exercises: [{ key: 'e1', name: 'Kniebeuge', sets: '3', reps: '8', load: '', rest: '', note: '' }] }],
}
const form = (plan: unknown) => { const data = new FormData(); data.set('plan', typeof plan === 'string' ? plan : JSON.stringify(plan)); return data }
const PAYLOAD = { title: 'Block A', starts_on: '2027-01-04', notes: SECRET, days: [{ name: 'Tag 1', exercises: [{ name: 'Kniebeuge', sets: 3, reps: '8', load: null, rest: null, note: null }] }] }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getValidAccessToken).mockResolvedValue('tok')
})

it('verlangt eine Sitzung', async () => {
  vi.mocked(getValidAccessToken).mockResolvedValue(null)
  expect((await createPlanAction('ksv', 'p1', initial, form(DRAFT))).error).toContain('Sitzung abgelaufen')
  expect((await deletePlanAction('ksv', 'p1', 'tp1', { error: null, success: null })).error).toContain('Sitzung abgelaufen')
  expect(createPlayerTrainingPlanAdmin).not.toHaveBeenCalled()
  expect(deletePlayerTrainingPlanAdmin).not.toHaveBeenCalled()
})

it('legt einen Plan mit geprüftem Payload an, ändert ihn und lädt neu', async () => {
  expect(await createPlanAction('ksv', 'p1', initial, form(DRAFT))).toEqual({ error: null, saved: true })
  expect(createPlayerTrainingPlanAdmin).toHaveBeenCalledWith('ksv', 'p1', 'tok', PAYLOAD)
  expect(await updatePlanAction('ksv', 'p1', 'tp1', initial, form(DRAFT))).toEqual({ error: null, saved: true })
  expect(updatePlayerTrainingPlanAdmin).toHaveBeenCalledWith('ksv', 'p1', 'tp1', 'tok', PAYLOAD)
  expect(revalidatePath).toHaveBeenCalledWith('/pilot/ksv', 'layout')
})

it('weist ungültige Eingaben und kaputte Daten ohne Backend-Aufruf ab', async () => {
  const state = await createPlanAction('ksv', 'p1', initial, form({ ...DRAFT, title: '' }))
  expect(state).toEqual({ error: 'Bitte die markierten Felder prüfen.', fieldErrors: { title: 'Bitte einen Titel eintragen.' } })
  for (const broken of ['{kaputt', '[]', JSON.stringify({ title: 'A', days: 'x' }), JSON.stringify({ title: 'A', starts_on: '', notes: '', days: [{ name: 'T', exercises: [{ name: 1 }] }] })]) {
    const result = await createPlanAction('ksv', 'p1', initial, form(broken))
    expect(result.error).toBe('Der Plan konnte nicht gelesen werden. Bitte die Seite neu laden.')
  }
  expect(createPlayerTrainingPlanAdmin).not.toHaveBeenCalled()
})

it('Backend-Fehler: nur Feldname, nie Inhalte; Sitzung und Löschen', async () => {
  vi.mocked(createPlayerTrainingPlanAdmin).mockRejectedValueOnce(new PlayerRecordError('Trainingsplan konnte nicht gespeichert werden. Bitte die Eingaben prüfen.', 'days'))
  const state = await createPlanAction('ksv', 'p1', initial, form(DRAFT))
  expect(state).toEqual({ error: 'Trainingsplan konnte nicht gespeichert werden. Bitte die Eingaben prüfen.', fieldErrors: { days: 'Bitte prüfen.' } })
  expect(JSON.stringify(state)).not.toContain(SECRET)
  vi.mocked(updatePlayerTrainingPlanAdmin).mockRejectedValueOnce(new AdminAuthError())
  expect((await updatePlanAction('ksv', 'p1', 'tp1', initial, form(DRAFT))).error).toContain('Sitzung abgelaufen')
  expect(await deletePlanAction('ksv', 'p1', 'tp1', { error: null, success: null })).toEqual({ error: null, success: 'Trainingsplan gelöscht.' })
  expect(deletePlayerTrainingPlanAdmin).toHaveBeenCalledWith('ksv', 'p1', 'tp1', 'tok')
  vi.mocked(deletePlayerTrainingPlanAdmin).mockRejectedValueOnce(new Error(SECRET))
  expect(await deletePlanAction('ksv', 'p1', 'tp1', { error: null, success: null })).toEqual({ error: 'Trainingsplan konnte nicht gelöscht werden.', success: null })
})
