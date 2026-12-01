/**
 * Trainingsplan der Spielerakte: Entwurf im Editor (nur Texte), Prüfung mit den
 * Grenzen des Backends und Anzeigehilfen. Keine React- oder Server-Abhängigkeit.
 * Planinhalte sind Personendaten: nichts davon wird geloggt oder in Fehlertexte übernommen.
 */
import type { PlayerTrainingExercise, PlayerTrainingPlan, PlayerTrainingPlanInput } from '../../../lib/saasAdminApi'
import type { FieldErrors, Parsed } from './playerLogic'

/** Grenzen wie im Backend (repositories/players.py). */
export const PLAN_LIMITS = {
  title: 200, notes: 4000, days: 14, dayName: 80, exercises: 30, exerciseName: 120, setsMin: 1, setsMax: 20, short: 30, note: 300,
} as const

/** Größengrenze der Tage im Backend (repositories/players.py _MAX_DAYS_BYTES). */
export const PLAN_MAX_DAYS_BYTES = 200_000
export const PLAN_TOO_LARGE = 'Der Plan ist zu groß. Bitte Notizen kürzen oder Übungen entfernen.'

/** JSON text like Python's json.dumps(ensure_ascii=False, separators=(", ", ": ")), which the backend measures. */
function pythonJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(pythonJson).join(', ')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value).map(([key, item]) => `${JSON.stringify(key)}: ${pythonJson(item)}`).join(', ')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/** UTF-8 bytes of the days as the backend counts them. */
export function planDaysBytes(days: PlayerTrainingPlanInput['days']): number {
  return new TextEncoder().encode(pythonJson(days)).length
}

export interface ExerciseDraft {
  /** Stable key for React lists and focus; never sent. */
  key: string
  name: string
  sets: string
  reps: string
  load: string
  rest: string
  note: string
}

export interface DayDraft {
  key: string
  name: string
  exercises: ExerciseDraft[]
}

export interface PlanDraft {
  title: string
  starts_on: string
  notes: string
  days: DayDraft[]
}

let counter = 0
/** Local key for a new row (unique within the page). */
export function newKey(prefix: string): string {
  counter += 1
  return `${prefix}${counter}`
}

export function emptyExercise(): ExerciseDraft {
  return { key: newKey('e'), name: '', sets: '', reps: '', load: '', rest: '', note: '' }
}

export function emptyDay(index: number): DayDraft {
  return { key: newKey('d'), name: `Tag ${index + 1}`, exercises: [emptyExercise()] }
}

export function emptyDraft(): PlanDraft {
  return { title: '', starts_on: '', notes: '', days: [emptyDay(0)] }
}

export function draftFromPlan(plan: PlayerTrainingPlan): PlanDraft {
  return {
    title: plan.title,
    starts_on: plan.starts_on ?? '',
    notes: plan.notes ?? '',
    days: plan.days.map(day => ({
      key: newKey('d'),
      name: day.name,
      exercises: day.exercises.map(exercise => ({
        key: newKey('e'),
        name: exercise.name,
        sets: exercise.sets === null ? '' : String(exercise.sets),
        reps: exercise.reps ?? '',
        load: exercise.load ?? '',
        rest: exercise.rest ?? '',
        note: exercise.note ?? '',
      })),
    })),
  }
}

/** Moves one entry by `step` (−1 up, +1 down); returns the same list when it cannot move. */
export function moveItem<T>(list: T[], index: number, step: -1 | 1): T[] {
  const target = index + step
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return list
  const next = [...list]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/
function isDay(value: string): boolean {
  const match = DAY_RE.exec(value)
  if (!match) return false
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const check = new Date(Date.UTC(y, m - 1, d))
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d
}

function optional(value: string): string | null {
  const text = value.trim()
  return text === '' ? null : text
}

// German thousands separator without Intl (admin date/number formatting lives in lib/i18n).
const tooLong = (max: number) => `Höchstens ${String(max).replace(/\B(?=(\d{3})+$)/g, '.')} Zeichen.`

function blankExercise(exercise: ExerciseDraft): boolean {
  return [exercise.name, exercise.sets, exercise.reps, exercise.load, exercise.rest, exercise.note].every(value => value.trim() === '')
}

/**
 * Prüft den Entwurf wie das Backend. Fehler-Schlüssel: `title`, `starts_on`, `notes`, `days`,
 * `days.<i>.name`, `days.<i>.exercises`, `days.<i>.exercises.<j>.<feld>`. Ganz leere
 * Übungszeilen fallen weg (die Positionen in den Schlüsseln zählen sie mit, wie im Editor).
 */
export function parsePlanInput(draft: PlanDraft): Parsed<PlayerTrainingPlanInput> {
  const errors: FieldErrors = {}
  const title = draft.title.trim()
  if (title === '') errors.title = 'Bitte einen Titel eintragen.'
  else if (title.length > PLAN_LIMITS.title) errors.title = tooLong(PLAN_LIMITS.title)
  const startsOn = optional(draft.starts_on)
  if (startsOn && !isDay(startsOn)) errors.starts_on = 'Bitte ein Datum wählen.'
  const notes = optional(draft.notes)
  if (notes && notes.length > PLAN_LIMITS.notes) errors.notes = tooLong(PLAN_LIMITS.notes)
  if (draft.days.length > PLAN_LIMITS.days) errors.days = `Höchstens ${PLAN_LIMITS.days} Tage.`

  const days = draft.days.map((day, i) => {
    const name = day.name.trim()
    if (name === '') errors[`days.${i}.name`] = 'Bitte einen Namen für den Tag eintragen.'
    else if (name.length > PLAN_LIMITS.dayName) errors[`days.${i}.name`] = tooLong(PLAN_LIMITS.dayName)
    const kept = day.exercises.map((exercise, j) => ({ exercise, j })).filter(({ exercise }) => !blankExercise(exercise))
    if (kept.length > PLAN_LIMITS.exercises) errors[`days.${i}.exercises`] = `Höchstens ${PLAN_LIMITS.exercises} Übungen je Tag.`
    const exercises = kept.map(({ exercise, j }): PlayerTrainingExercise => {
      const at = `days.${i}.exercises.${j}`
      const exerciseName = exercise.name.trim()
      if (exerciseName === '') errors[`${at}.name`] = 'Bitte eine Übung eintragen.'
      else if (exerciseName.length > PLAN_LIMITS.exerciseName) errors[`${at}.name`] = tooLong(PLAN_LIMITS.exerciseName)
      const setsText = exercise.sets.trim()
      let sets: number | null = null
      if (setsText !== '') {
        sets = /^\d{1,2}$/.test(setsText) ? Number(setsText) : null
        if (sets === null || sets < PLAN_LIMITS.setsMin || sets > PLAN_LIMITS.setsMax) {
          errors[`${at}.sets`] = 'Bitte 1 bis 20 Sätze oder leer lassen.'
        }
      }
      const short = (field: 'reps' | 'load' | 'rest') => {
        const value = optional(exercise[field])
        if (value && value.length > PLAN_LIMITS.short) errors[`${at}.${field}`] = tooLong(PLAN_LIMITS.short)
        return value
      }
      const reps = short('reps')
      const load = short('load')
      const rest = short('rest')
      const note = optional(exercise.note)
      if (note && note.length > PLAN_LIMITS.note) errors[`${at}.note`] = tooLong(PLAN_LIMITS.note)
      return { name: exerciseName, sets, reps, load, rest, note }
    })
    return { name, exercises }
  })

  if (Object.keys(errors).length > 0) return { ok: false, errors }
  if (planDaysBytes(days) > PLAN_MAX_DAYS_BYTES) return { ok: false, errors: { days: PLAN_TOO_LARGE } }
  return { ok: true, value: { title, starts_on: startsOn, notes, days } }
}

/** "3 × 8-10 · 60 kg · Pause 90 s"; fehlende Teile entfallen. */
export function exerciseSummary(exercise: PlayerTrainingExercise): string {
  const volume = exercise.sets !== null && exercise.reps
    ? `${exercise.sets} × ${exercise.reps}`
    : exercise.sets !== null
      ? `${exercise.sets} ${exercise.sets === 1 ? 'Satz' : 'Sätze'}`
      : exercise.reps ?? ''
  return [volume, exercise.load ?? '', exercise.rest ? `Pause ${exercise.rest}` : ''].filter(Boolean).join(' · ')
}
