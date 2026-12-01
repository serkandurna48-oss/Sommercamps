import { describe, expect, it } from 'vitest'
import type { PlayerTrainingPlan } from '../../../lib/saasAdminApi'
import { PLAN_LIMITS, PLAN_TOO_LARGE, draftFromPlan, emptyDraft, exerciseSummary, moveItem, parsePlanInput, planDaysBytes, type PlanDraft } from './trainingPlanLogic'

const exercise = (patch: Record<string, string> = {}) => ({ key: 'e', name: 'Kniebeuge', sets: '3', reps: '8-10', load: '60 kg', rest: '90 s', note: '', ...patch })
const draft = (patch: Partial<PlanDraft> = {}): PlanDraft => ({
  title: ' Kraft Block A ', starts_on: '2027-01-04', notes: '',
  days: [{ key: 'd', name: ' Tag 1 ', exercises: [exercise()] }],
  ...patch,
})

describe('parsePlanInput', () => {
  it('normalisiert: trimmt, leere Texte werden null, Sätze als Zahl, leere Übungszeilen fallen weg', () => {
    const result = parsePlanInput(draft({ days: [{ key: 'd', name: ' Tag 1 ', exercises: [exercise({ sets: '', note: ' locker ' }), exercise({ name: ' ', sets: '', reps: '', load: '', rest: '' })] }] }))
    expect(result).toEqual({
      ok: true,
      value: {
        title: 'Kraft Block A', starts_on: '2027-01-04', notes: null,
        days: [{ name: 'Tag 1', exercises: [{ name: 'Kniebeuge', sets: null, reps: '8-10', load: '60 kg', rest: '90 s', note: 'locker' }] }],
      },
    })
    expect(parsePlanInput(draft({ starts_on: '', notes: ' Fokus Technik ' }))).toMatchObject({ ok: true, value: { starts_on: null, notes: 'Fokus Technik' } })
  })

  it('prüft Titel, Datum und Notiz wie das Backend', () => {
    expect(parsePlanInput(draft({ title: '  ' }))).toEqual({ ok: false, errors: { title: 'Bitte einen Titel eintragen.' } })
    expect(parsePlanInput(draft({ title: 'x'.repeat(201) }))).toMatchObject({ ok: false, errors: { title: 'Höchstens 200 Zeichen.' } })
    expect(parsePlanInput(draft({ title: 'x'.repeat(200) })).ok).toBe(true)
    expect(parsePlanInput(draft({ starts_on: '2027-02-30' }))).toMatchObject({ ok: false, errors: { starts_on: 'Bitte ein Datum wählen.' } })
    expect(parsePlanInput(draft({ notes: 'x'.repeat(4001) }))).toMatchObject({ ok: false, errors: { notes: 'Höchstens 4.000 Zeichen.' } })
  })

  it('prüft Tage und Übungen mit Feldnamen je Position', () => {
    const tooManyDays = Array.from({ length: PLAN_LIMITS.days + 1 }, (_, i) => ({ key: `d${i}`, name: `Tag ${i}`, exercises: [] }))
    expect(parsePlanInput(draft({ days: tooManyDays }))).toMatchObject({ ok: false, errors: { days: 'Höchstens 14 Tage.' } })
    const tooManyExercises = Array.from({ length: PLAN_LIMITS.exercises + 1 }, (_, i) => exercise({ key: `e${i}` }))
    expect(parsePlanInput(draft({ days: [{ key: 'd', name: 'Tag', exercises: tooManyExercises }] }))).toMatchObject({ ok: false, errors: { 'days.0.exercises': 'Höchstens 30 Übungen je Tag.' } })
    const result = parsePlanInput(draft({
      days: [
        { key: 'd0', name: '', exercises: [] },
        { key: 'd1', name: 'x'.repeat(81), exercises: [
          exercise({ name: '', sets: '3' }),
          exercise({ sets: '0', reps: 'x'.repeat(31), load: 'x'.repeat(31), rest: 'x'.repeat(31), note: 'x'.repeat(301) }),
          exercise({ name: 'x'.repeat(121), sets: '2,5' }),
          exercise({ sets: '21' }),
        ] },
      ],
    }))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors).toEqual({
        'days.0.name': 'Bitte einen Namen für den Tag eintragen.',
        'days.1.name': 'Höchstens 80 Zeichen.',
        'days.1.exercises.0.name': 'Bitte eine Übung eintragen.',
        'days.1.exercises.1.sets': 'Bitte 1 bis 20 Sätze oder leer lassen.',
        'days.1.exercises.1.reps': 'Höchstens 30 Zeichen.',
        'days.1.exercises.1.load': 'Höchstens 30 Zeichen.',
        'days.1.exercises.1.rest': 'Höchstens 30 Zeichen.',
        'days.1.exercises.1.note': 'Höchstens 300 Zeichen.',
        'days.1.exercises.2.name': 'Höchstens 120 Zeichen.',
        'days.1.exercises.2.sets': 'Bitte 1 bis 20 Sätze oder leer lassen.',
        'days.1.exercises.3.sets': 'Bitte 1 bis 20 Sätze oder leer lassen.',
      })
    }
  })

  it('ein Plan ohne Tage ist gültig', () => {
    expect(parsePlanInput(draft({ days: [] }))).toMatchObject({ ok: true, value: { days: [] } })
  })
})

describe('Größe des Plans (wie das Backend: JSON der Tage in UTF-8-Bytes ≤ 200000)', () => {
  it('planDaysBytes zählt wie Pythons json.dumps(ensure_ascii=False, separators=(", ", ": "))', () => {
    // Referenzwert aus Python für genau diese Tage: 142 Bytes.
    expect(planDaysBytes([{ name: 'Tag 1', exercises: [{ name: 'Kniebeuge ä "x"', sets: 3, reps: null, load: '70 kg', rest: null, note: 'a\nb €' }] }])).toBe(142)
  })

  const bigDays = (perDay: number, note: string) => Array.from({ length: PLAN_LIMITS.days }, (_, i) => ({
    key: `d${i}`, name: `Tag ${i + 1}`,
    exercises: Array.from({ length: perDay }, (_, j) => ({ key: `e${i}-${j}`, name: 'n'.repeat(120), sets: '', reps: '', load: '', rest: '', note })),
  }))

  it('zu großer Plan: eigener Text am Feld days', () => {
    expect(PLAN_TOO_LARGE).toBe('Der Plan ist zu groß. Bitte Notizen kürzen oder Übungen entfernen.')
    expect(parsePlanInput(draft({ days: bigDays(25, 'ä'.repeat(300)) }))).toEqual({ ok: false, errors: { days: PLAN_TOO_LARGE } })
  })

  it('zählt Bytes, nicht Zeichen: dieselbe Länge in ASCII passt', () => {
    expect(parsePlanInput(draft({ days: bigDays(25, 'a'.repeat(300)) })).ok).toBe(true)
  })
})

describe('Editor-Hilfen', () => {
  const plan: PlayerTrainingPlan = {
    id: 'tp1', player_id: 'p1', title: 'Block A', starts_on: null, notes: 'N',
    days: [{ name: 'Tag 1', exercises: [{ name: 'Kniebeuge', sets: 3, reps: '8', load: null, rest: null, note: null }] }],
    created_at: '', updated_at: '',
  }

  it('draftFromPlan macht Texte aus allen Feldern und vergibt eindeutige Schlüssel', () => {
    const result = draftFromPlan(plan)
    expect(result).toMatchObject({ title: 'Block A', starts_on: '', notes: 'N', days: [{ name: 'Tag 1', exercises: [{ name: 'Kniebeuge', sets: '3', reps: '8', load: '', rest: '', note: '' }] }] })
    const keys = [result.days[0].key, result.days[0].exercises[0].key]
    expect(new Set(keys).size).toBe(2)
    expect(parsePlanInput(result)).toEqual({ ok: true, value: { title: 'Block A', starts_on: null, notes: 'N', days: plan.days } })
  })

  it('emptyDraft beginnt mit einem Tag und einer leeren Übung', () => {
    const result = emptyDraft()
    expect(result.title).toBe('')
    expect(result.days).toHaveLength(1)
    expect(result.days[0].name).toBe('Tag 1')
    expect(result.days[0].exercises).toHaveLength(1)
  })

  it('moveItem verschiebt innerhalb der Grenzen und lässt das Original unverändert', () => {
    const list = ['a', 'b', 'c']
    expect(moveItem(list, 0, 1)).toEqual(['b', 'a', 'c'])
    expect(moveItem(list, 2, -1)).toEqual(['a', 'c', 'b'])
    expect(moveItem(list, 0, -1)).toBe(list)
    expect(moveItem(list, 2, 1)).toBe(list)
    expect(list).toEqual(['a', 'b', 'c'])
  })

  it('exerciseSummary: Sätze × Wdh., Last, Pause in einer Zeile, leere Teile fehlen', () => {
    expect(exerciseSummary({ name: 'K', sets: 3, reps: '8-10', load: '60 kg', rest: '90 s', note: null })).toBe('3 × 8-10 · 60 kg · Pause 90 s')
    expect(exerciseSummary({ name: 'K', sets: 3, reps: null, load: null, rest: null, note: null })).toBe('3 Sätze')
    expect(exerciseSummary({ name: 'K', sets: 1, reps: null, load: null, rest: null, note: null })).toBe('1 Satz')
    expect(exerciseSummary({ name: 'K', sets: null, reps: '30 s', load: null, rest: null, note: null })).toBe('30 s')
    expect(exerciseSummary({ name: 'K', sets: null, reps: null, load: null, rest: null, note: null })).toBe('')
  })
})
