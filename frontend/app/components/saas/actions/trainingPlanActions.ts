'use server'

import { revalidatePath } from 'next/cache'
import { getValidAccessToken } from '../../../lib/supabaseServer'
import {
  AdminAuthError,
  AdminConnectionError,
  PlayerRecordError,
  createPlayerTrainingPlanAdmin,
  deletePlayerTrainingPlanAdmin,
  updatePlayerTrainingPlanAdmin,
} from '../../../lib/saasAdminApi'
import type { ActionFormState } from '../ui/ActionForm'
import type { FieldErrors } from '../player/playerLogic'
import { parsePlanInput, type PlanDraft } from '../player/trainingPlanLogic'
import type { PlayerFormState } from './playerActions'

/**
 * Server Actions für Trainingspläne der Spielerakte. Eigene Datei, damit die bestehenden
 * Aktionen der Akte unverändert bleiben. Planinhalte sind Personendaten: nichts davon wird
 * geloggt oder in Fehlertexte übernommen; Fehler tragen feste deutsche Texte.
 */
const NO_SESSION = 'Sitzung abgelaufen – bitte neu anmelden.'
const UNREADABLE = 'Der Plan konnte nicht gelesen werden. Bitte die Seite neu laden.'
const SAVE_FAILED = 'Trainingsplan konnte nicht gespeichert werden.'

const isString = (value: unknown): value is string => typeof value === 'string'

/** The editor sends its draft as JSON; anything with another shape is refused before parsing. */
function readDraft(formData: FormData): PlanDraft | null {
  const raw = formData.get('plan')
  if (!isString(raw)) return null
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const plan = data as Record<string, unknown>
  if (!isString(plan.title) || !isString(plan.starts_on) || !isString(plan.notes) || !Array.isArray(plan.days)) return null
  const days = plan.days.map(day => {
    if (!day || typeof day !== 'object') return null
    const { name, exercises } = day as Record<string, unknown>
    if (!isString(name) || !Array.isArray(exercises)) return null
    const list = exercises.map(exercise => {
      if (!exercise || typeof exercise !== 'object') return null
      const e = exercise as Record<string, unknown>
      const fields = ['name', 'sets', 'reps', 'load', 'rest', 'note'] as const
      if (!fields.every(field => isString(e[field]))) return null
      return { key: '', name: e.name as string, sets: e.sets as string, reps: e.reps as string, load: e.load as string, rest: e.rest as string, note: e.note as string }
    })
    if (list.some(item => item === null)) return null
    return { key: '', name, exercises: list as PlanDraft['days'][number]['exercises'] }
  })
  if (days.some(day => day === null)) return null
  return { title: plan.title, starts_on: plan.starts_on, notes: plan.notes, days: days as PlanDraft['days'] }
}

function failure(error: unknown, fallback: string): { error: string; fieldErrors?: FieldErrors } {
  if (error instanceof AdminAuthError) return { error: NO_SESSION }
  if (error instanceof PlayerRecordError) {
    return { error: error.message, ...(error.field ? { fieldErrors: { [error.field]: 'Bitte prüfen.' } } : {}) }
  }
  if (error instanceof AdminConnectionError) return { error: error.message }
  return { error: fallback }
}

async function savePlan(orgSlug: string, planId: string | null, playerId: string, formData: FormData): Promise<PlayerFormState> {
  const token = await getValidAccessToken()
  if (!token) return { error: NO_SESSION }
  const draft = readDraft(formData)
  if (!draft) return { error: UNREADABLE }
  const parsed = parsePlanInput(draft)
  if (!parsed.ok) return { error: 'Bitte die markierten Felder prüfen.', fieldErrors: parsed.errors }
  try {
    if (planId) await updatePlayerTrainingPlanAdmin(orgSlug, playerId, planId, token, parsed.value)
    else await createPlayerTrainingPlanAdmin(orgSlug, playerId, token, parsed.value)
  } catch (error) {
    return failure(error, SAVE_FAILED)
  }
  revalidatePath(`/pilot/${orgSlug}`, 'layout')
  return { error: null, saved: true }
}

export async function createPlanAction(orgSlug: string, playerId: string, _prev: PlayerFormState, formData: FormData): Promise<PlayerFormState> {
  return savePlan(orgSlug, null, playerId, formData)
}

export async function updatePlanAction(orgSlug: string, playerId: string, planId: string, _prev: PlayerFormState, formData: FormData): Promise<PlayerFormState> {
  return savePlan(orgSlug, planId, playerId, formData)
}

export async function deletePlanAction(orgSlug: string, playerId: string, planId: string, _prev: ActionFormState): Promise<ActionFormState> {
  const token = await getValidAccessToken()
  if (!token) return { error: NO_SESSION, success: null }
  try {
    await deletePlayerTrainingPlanAdmin(orgSlug, playerId, planId, token)
  } catch (error) {
    return { error: failure(error, 'Trainingsplan konnte nicht gelöscht werden.').error, success: null }
  }
  revalidatePath(`/pilot/${orgSlug}`, 'layout')
  return { error: null, success: 'Trainingsplan gelöscht.' }
}
