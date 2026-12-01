'use client'

import { useEffect, useId, useRef, useState } from 'react'
import type { PlayerTrainingPlan } from '../../../lib/saasAdminApi'
import { createPlanAction, deletePlanAction, updatePlanAction } from '../actions/trainingPlanActions'
import EmptyState from '../state/EmptyState'
import ActionForm from '../ui/ActionForm'
import Button from '../ui/Button'
import Field from '../ui/Field'
import { INPUT_CLASS, INPUT_STYLE } from '../ui/formFieldStyles'
import { COMPACT_BUTTONS, COMPACT_CARD, DISCLOSURE_SUMMARY } from './compact'
import Notice, { FormError, type NoticeState } from './Notice'
import { formatDay } from './playerLogic'
import {
  PLAN_LIMITS, draftFromPlan, emptyDay, emptyDraft, emptyExercise, exerciseSummary, moveItem, parsePlanInput,
  type DayDraft, type ExerciseDraft, type PlanDraft,
} from './trainingPlanLogic'
import { useSubmit } from './useSubmit'

type ExerciseField = 'name' | 'sets' | 'reps' | 'load' | 'rest' | 'note'
const EXERCISE_FIELDS: { field: Exclude<ExerciseField, 'name' | 'note'>; label: string; maxLength: number; numeric?: boolean }[] = [
  { field: 'sets', label: 'Sätze', maxLength: 2, numeric: true },
  { field: 'reps', label: 'Wdh.', maxLength: PLAN_LIMITS.short },
  { field: 'load', label: 'Last', maxLength: PLAN_LIMITS.short },
  { field: 'rest', label: 'Pause', maxLength: PLAN_LIMITS.short },
]

const SUB_ROW = 'flex flex-col gap-3 rounded-[var(--cp-r-chip)] border p-3'
const SUB_ROW_STYLE = { borderColor: 'var(--cp-line-2)' }
const dayLabel = (day: { name: string }, index: number) => day.name.trim() || `Tag ${index + 1}`
const LOCK_HINT_ID = 'training-plans-lock-hint'

/** Draft content without the local row keys: equal snapshots mean nothing was changed. */
const snapshot = (draft: PlanDraft) => JSON.stringify(draft, (name, value) => (name === 'key' ? undefined : value))
const filledExercises = (day: DayDraft) =>
  day.exercises.filter(e => [e.name, e.sets, e.reps, e.load, e.rest, e.note].some(value => value.trim() !== '')).length

/**
 * Editor für einen Trainingsplan: Titel, Start, Notiz, Tage mit Übungen. Alle Felder gehören
 * der Komponente; sie bleiben bei Fehlern erhalten. Fokus folgt jeder Aktion (neue Zeile,
 * entfernte Zeile, verschobene Zeile, erster Fehler).
 */
function PlanEditor({ orgSlug, playerId, plan, onDone, onCancel }: {
  orgSlug: string
  playerId: string
  plan: PlayerTrainingPlan | null
  onDone: () => void
  onCancel: () => void
}) {
  const id = useId()
  const action = plan ? updatePlanAction.bind(null, orgSlug, playerId, plan.id) : createPlanAction.bind(null, orgSlug, playerId)
  const { pending, result, submit, clearField } = useSubmit(action)
  const [draft, setDraft] = useState<PlanDraft>(() => (plan ? draftFromPlan(plan) : emptyDraft()))
  const [initial] = useState(() => snapshot(draft))
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [confirmDay, setConfirmDay] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [checked, setChecked] = useState(false)
  const pendingFocus = useRef<string | null>(`${id}-title`)

  useEffect(() => {
    if (!pendingFocus.current) return
    document.getElementById(pendingFocus.current)?.focus()
    pendingFocus.current = null
  })

  const fieldId = (key: string, field: string) => `${id}-${key}-${field}`
  const err = (key: string) => errors[key] ?? result?.fieldErrors?.[key]

  /** Error keys use positions (days.0.exercises.1.sets); the inputs use stable row keys. */
  function idForError(key: string, current: PlanDraft): string | null {
    if (key === 'title' || key === 'starts_on' || key === 'notes') return `${id}-${key}`
    const parts = key.split('.')
    const day = current.days[Number(parts[1])]
    if (!day) return `${id}-add-day`
    if (parts[2] === 'name') return fieldId(day.key, 'name')
    if (parts.length === 3) return fieldId(day.key, 'add') // days.<i>.exercises: too many
    const exercise = day.exercises[Number(parts[3])]
    return exercise ? fieldId(exercise.key, parts[4]) : fieldId(day.key, 'add')
  }

  function forget(key: string) {
    setErrors(current => {
      if (!(key in current)) return current
      const { [key]: _removed, ...rest } = current
      void _removed
      return rest
    })
    clearField(key)
  }

  const update = (change: (current: PlanDraft) => PlanDraft) => setDraft(current => change(current))
  const setDay = (dayIndex: number, change: (day: DayDraft) => DayDraft) =>
    update(current => ({ ...current, days: current.days.map((day, i) => (i === dayIndex ? change(day) : day)) }))
  const setExercises = (dayIndex: number, change: (list: ExerciseDraft[]) => ExerciseDraft[]) =>
    setDay(dayIndex, day => ({ ...day, exercises: change(day.exercises) }))

  function addDay() {
    const day = emptyDay(draft.days.length)
    pendingFocus.current = fieldId(day.key, 'name')
    update(current => ({ ...current, days: [...current.days, day] }))
    forget('days')
  }

  function removeDay(dayIndex: number) {
    pendingFocus.current = `${id}-add-day`
    setConfirmDay(null)
    setErrors({})
    update(current => ({ ...current, days: current.days.filter((_, i) => i !== dayIndex) }))
  }

  /** A day with filled exercises asks first (inline); an empty day goes at once. */
  function askRemoveDay(dayIndex: number) {
    const day = draft.days[dayIndex]
    if (filledExercises(day) === 0) return removeDay(dayIndex)
    pendingFocus.current = fieldId(day.key, 'keep')
    setConfirmDay(day.key)
  }

  function keepDay(dayKey: string) {
    pendingFocus.current = fieldId(dayKey, 'remove')
    setConfirmDay(null)
  }

  /** Unchanged draft: cancel at once. Changed draft: ask inline first, focus on the safe choice. */
  function cancel() {
    if (snapshot(draft) === initial) return onCancel()
    pendingFocus.current = `${id}-keep-editing`
    setConfirmCancel(true)
  }

  function keepEditing() {
    pendingFocus.current = `${id}-cancel`
    setConfirmCancel(false)
  }

  function addExercise(dayIndex: number) {
    const exercise = emptyExercise()
    pendingFocus.current = fieldId(exercise.key, 'name')
    setExercises(dayIndex, list => [...list, exercise])
  }

  function removeExercise(dayIndex: number, exerciseIndex: number) {
    pendingFocus.current = fieldId(draft.days[dayIndex].key, 'add')
    setErrors({})
    setExercises(dayIndex, list => list.filter((_, j) => j !== exerciseIndex))
  }

  function moveExercise(dayIndex: number, exerciseIndex: number, step: -1 | 1) {
    const list = draft.days[dayIndex].exercises
    const target = exerciseIndex + step
    if (target < 0 || target >= list.length) return
    // Keep focus on a usable button of the moved row: the same direction while possible, else the other one.
    const atEdge = step === -1 ? target === 0 : target === list.length - 1
    pendingFocus.current = fieldId(list[exerciseIndex].key, (step === -1) === atEdge ? 'down' : 'up')
    setErrors({})
    setExercises(dayIndex, current => moveItem(current, exerciseIndex, step))
  }

  function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    setChecked(true)
    const parsed = parsePlanInput(draft)
    if (!parsed.ok) {
      setErrors(parsed.errors)
      const first = Object.keys(parsed.errors).map(key => idForError(key, draft)).find(Boolean)
      if (first) pendingFocus.current = first
      return
    }
    setErrors({})
    const data = new FormData()
    data.set('plan', JSON.stringify({
      title: draft.title, starts_on: draft.starts_on, notes: draft.notes,
      days: draft.days.map(day => ({
        name: day.name,
        exercises: day.exercises.map(({ name, sets, reps, load, rest, note }) => ({ name, sets, reps, load, rest, note })),
      })),
    }))
    submit(data, onDone)
  }

  const clientInvalid = checked && Object.keys(errors).length > 0
  const daysError = err('days')
  const heading = plan ? 'Trainingsplan bearbeiten' : 'Trainingsplan anlegen'

  return (
    <form data-plan-editor className={`${COMPACT_CARD} ${COMPACT_BUTTONS} flex flex-col gap-4`} aria-label={heading} noValidate onSubmit={onSubmit}>
      <h3 className="cp-subheading" style={{ color: 'var(--cp-ink)' }}>{heading}</h3>
      <Field label="Titel" htmlFor={`${id}-title`} error={err('title')}>
        <input id={`${id}-title`} required maxLength={PLAN_LIMITS.title} autoComplete="off" value={draft.title} className={INPUT_CLASS} style={INPUT_STYLE}
          onChange={event => { const value = event.target.value; update(current => ({ ...current, title: value })); forget('title') }} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Start (optional)" htmlFor={`${id}-starts_on`} error={err('starts_on')}>
          <input id={`${id}-starts_on`} type="date" value={draft.starts_on} className={INPUT_CLASS} style={INPUT_STYLE}
            onChange={event => { const value = event.target.value; update(current => ({ ...current, starts_on: value })); forget('starts_on') }} />
        </Field>
      </div>
      <Field label="Notiz (optional)" htmlFor={`${id}-notes`} error={err('notes')}>
        <textarea id={`${id}-notes`} rows={3} maxLength={PLAN_LIMITS.notes} value={draft.notes} className={INPUT_CLASS} style={INPUT_STYLE}
          onChange={event => { const value = event.target.value; update(current => ({ ...current, notes: value })); forget('notes') }} />
      </Field>

      <div className="flex flex-col gap-3">
        <h4 className="cp-label" style={{ color: 'var(--cp-ink)' }}>Tage</h4>
        {daysError && <FormError message={daysError === 'Bitte prüfen.' ? 'Bitte Tage und Übungen prüfen.' : daysError} />}
        {draft.days.length === 0 && <p className="cp-body" style={{ color: 'var(--cp-muted)' }}>Noch keine Tage.</p>}
        <ol className="flex flex-col gap-3">
          {draft.days.map((day, dayIndex) => {
            const label = dayLabel(day, dayIndex)
            const listError = err(`days.${dayIndex}.exercises`)
            const filled = filledExercises(day)
            const questionId = fieldId(day.key, 'question')
            return (
              <li key={day.key}>
                <fieldset className={SUB_ROW} style={SUB_ROW_STYLE}>
                  <legend className="sr-only">{`Tag ${dayIndex + 1}`}</legend>
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-0 flex-1 basis-48">
                      <Field label="Name des Tages" htmlFor={fieldId(day.key, 'name')} error={err(`days.${dayIndex}.name`)}>
                        <input id={fieldId(day.key, 'name')} maxLength={PLAN_LIMITS.dayName} autoComplete="off" value={day.name} className={INPUT_CLASS} style={INPUT_STYLE}
                          onChange={event => { const value = event.target.value; setDay(dayIndex, current => ({ ...current, name: value })); forget(`days.${dayIndex}.name`) }} />
                      </Field>
                    </div>
                    <Button type="button" id={fieldId(day.key, 'remove')} variant="danger" aria-label={`Tag ${dayIndex + 1} entfernen`}
                      disabled={pending || confirmDay === day.key} onClick={() => askRemoveDay(dayIndex)}>
                      Tag entfernen
                    </Button>
                  </div>
                  {confirmDay === day.key && (
                    <div role="group" aria-label={`Tag ${dayIndex + 1} entfernen: Bestätigung`} className="cp-body flex flex-col gap-2" style={{ color: 'var(--cp-muted)' }}>
                      <p id={questionId} className="cp-subheading" style={{ color: 'var(--cp-ink)' }}>
                        {`Tag mit ${filled} ${filled === 1 ? 'Übung' : 'Übungen'} entfernen?`}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" variant="danger" aria-describedby={questionId} disabled={pending} onClick={() => removeDay(dayIndex)}>Ja, entfernen</Button>
                        <Button type="button" id={fieldId(day.key, 'keep')} aria-describedby={questionId} onClick={() => keepDay(day.key)}>Behalten</Button>
                      </div>
                    </div>
                  )}

                  {listError && <FormError message={listError} />}
                  <ol className="flex flex-col gap-3">
                    {day.exercises.map((exercise, exerciseIndex) => {
                      const at = `days.${dayIndex}.exercises.${exerciseIndex}`
                      const name = `Übung ${exerciseIndex + 1} von ${label}`
                      const input = (field: ExerciseField, value: string) => {
                        setExercises(dayIndex, list => list.map((item, j) => (j === exerciseIndex ? { ...item, [field]: value } : item)))
                        forget(`${at}.${field}`)
                      }
                      return (
                        <li key={exercise.key}>
                          <fieldset className={SUB_ROW} style={{ ...SUB_ROW_STYLE, background: 'var(--cp-surface-2, transparent)' }}>
                            <legend className="cp-chip px-1" style={{ color: 'var(--cp-muted)' }}>{name}</legend>
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                              <div className="col-span-2 sm:col-span-4">
                                <Field label="Übung" htmlFor={fieldId(exercise.key, 'name')} error={err(`${at}.name`)}>
                                  <input id={fieldId(exercise.key, 'name')} maxLength={PLAN_LIMITS.exerciseName} autoComplete="off" value={exercise.name}
                                    className={INPUT_CLASS} style={INPUT_STYLE} onChange={event => input('name', event.target.value)} />
                                </Field>
                              </div>
                              {EXERCISE_FIELDS.map(({ field, label: fieldLabel, maxLength, numeric }) => (
                                <Field key={field} label={fieldLabel} htmlFor={fieldId(exercise.key, field)} error={err(`${at}.${field}`)}>
                                  <input id={fieldId(exercise.key, field)} maxLength={maxLength} autoComplete="off" value={exercise[field]}
                                    inputMode={numeric ? 'numeric' : undefined} className={INPUT_CLASS} style={INPUT_STYLE}
                                    onChange={event => input(field, event.target.value)} />
                                </Field>
                              ))}
                              <div className="col-span-2 sm:col-span-4">
                                <Field label="Hinweis" htmlFor={fieldId(exercise.key, 'note')} error={err(`${at}.note`)}>
                                  <input id={fieldId(exercise.key, 'note')} maxLength={PLAN_LIMITS.note} autoComplete="off" value={exercise.note}
                                    className={INPUT_CLASS} style={INPUT_STYLE} onChange={event => input('note', event.target.value)} />
                                </Field>
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <Button type="button" id={fieldId(exercise.key, 'up')} aria-label={`${name} nach oben`}
                                disabled={pending || exerciseIndex === 0} onClick={() => moveExercise(dayIndex, exerciseIndex, -1)}>Nach oben</Button>
                              <Button type="button" id={fieldId(exercise.key, 'down')} aria-label={`${name} nach unten`}
                                disabled={pending || exerciseIndex === day.exercises.length - 1} onClick={() => moveExercise(dayIndex, exerciseIndex, 1)}>Nach unten</Button>
                              <Button type="button" variant="danger" aria-label={`${name} entfernen`} disabled={pending}
                                onClick={() => removeExercise(dayIndex, exerciseIndex)}>Entfernen</Button>
                            </div>
                          </fieldset>
                        </li>
                      )
                    })}
                  </ol>
                  <Button type="button" id={fieldId(day.key, 'add')} className="self-start" aria-label={`Übung hinzufügen zu ${label}`}
                    disabled={pending || day.exercises.length >= PLAN_LIMITS.exercises} onClick={() => addExercise(dayIndex)}>
                    Übung hinzufügen
                  </Button>
                </fieldset>
              </li>
            )
          })}
        </ol>
        <Button type="button" id={`${id}-add-day`} className="self-start" disabled={pending || draft.days.length >= PLAN_LIMITS.days} onClick={addDay}>
          Tag hinzufügen
        </Button>
      </div>

      {clientInvalid && <FormError message="Bitte die markierten Felder prüfen." />}
      {!pending && !clientInvalid && <FormError message={result?.error} />}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="secondary" disabled={pending} className="flex-1">
          {pending ? 'Wird gespeichert …' : 'Plan speichern'}
        </Button>
        {!confirmCancel && <Button type="button" id={`${id}-cancel`} disabled={pending} onClick={cancel}>Abbrechen</Button>}
      </div>
      {confirmCancel && (
        <div role="group" aria-label="Abbrechen: Bestätigung" className="cp-body flex flex-col gap-2" style={{ color: 'var(--cp-muted)' }}>
          <p id={`${id}-discard-question`} className="cp-subheading" style={{ color: 'var(--cp-ink)' }}>Änderungen verwerfen?</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="danger" aria-describedby={`${id}-discard-question`} disabled={pending} onClick={onCancel}>Verwerfen</Button>
            <Button type="button" id={`${id}-keep-editing`} aria-describedby={`${id}-discard-question`} onClick={keepEditing}>Weiter bearbeiten</Button>
          </div>
        </div>
      )}
    </form>
  )
}

function PlanItem({ orgSlug, playerId, plan, open, locked, onEdit, onNotice }: {
  orgSlug: string
  playerId: string
  plan: PlayerTrainingPlan
  open: boolean
  /** Another plan is open in the editor: editing this one would drop that draft. */
  locked: boolean
  onEdit: () => void
  onNotice: (notice: NoticeState) => void
}) {
  const meta = [plan.starts_on ? `ab ${formatDay(plan.starts_on)}` : '', `${plan.days.length} ${plan.days.length === 1 ? 'Tag' : 'Tage'}`].filter(Boolean).join(' · ')
  return (
    <details className={`group ${COMPACT_CARD} ${COMPACT_BUTTONS}`} open={open}>
      <summary className={`${DISCLOSURE_SUMMARY} w-full`} style={{ color: 'var(--cp-ink)' }}>
        <span className="min-w-0 break-words">{plan.title}</span>
      </summary>
      <div className="flex flex-col gap-3 pt-1">
        <p className="cp-chip" style={{ color: 'var(--cp-muted)' }}>{meta}</p>
        {plan.notes && <p className="cp-body whitespace-pre-wrap break-words" style={{ color: 'var(--cp-ink)' }}>{plan.notes}</p>}
        {plan.days.length === 0 ? (
          <p className="cp-body" style={{ color: 'var(--cp-muted)' }}>Noch keine Tage.</p>
        ) : plan.days.map((day, dayIndex) => (
          <section key={dayIndex} className="flex flex-col gap-1.5 border-t pt-2.5" style={{ borderTopColor: 'var(--cp-line-2)' }}>
            <h4 className="cp-label break-words" style={{ color: 'var(--cp-ink)' }}>{day.name}</h4>
            {day.exercises.length === 0 ? (
              <p className="cp-chip" style={{ color: 'var(--cp-muted)' }}>Keine Übungen.</p>
            ) : (
              <ol className="flex flex-col gap-1.5">
                {day.exercises.map((exercise, index) => {
                  const summary = exerciseSummary(exercise)
                  return (
                    <li key={index} className="flex flex-col">
                      <p className="cp-body break-words" style={{ color: 'var(--cp-ink)' }}>
                        <span className="cp-label">{exercise.name}</span>
                        {summary && <span style={{ color: 'var(--cp-ink-2)' }}>{` · ${summary}`}</span>}
                      </p>
                      {exercise.note && <p className="cp-chip break-words" style={{ color: 'var(--cp-muted)' }}>{exercise.note}</p>}
                    </li>
                  )
                })}
              </ol>
            )}
          </section>
        ))}
        <div className="flex flex-wrap items-start gap-2 border-t pt-3" style={{ borderTopColor: 'var(--cp-line-2)' }}>
          <Button type="button" disabled={locked} aria-describedby={locked ? LOCK_HINT_ID : undefined} onClick={onEdit}>Bearbeiten</Button>
          <ActionForm action={deletePlanAction.bind(null, orgSlug, playerId, plan.id)} label="Löschen" pendingLabel="Wird gelöscht …" variant="danger"
            cancelLabel="Behalten"
            requireConfirm={<>
              <p className="cp-subheading">{`Trainingsplan „${plan.title}“ endgültig löschen?`}</p>
              <p>Das lässt sich nicht rückgängig machen.</p>
            </>}
            onResult={result => { if (!result.error && result.success) onNotice({ kind: 'ok', text: result.success }) }} />
        </div>
      </div>
    </details>
  )
}

/** Trainingspläne der Akte: neuester oben und aufgeklappt, Editor zum Anlegen und Bearbeiten an Ort und Stelle. */
export default function TrainingPlansSection({ orgSlug, playerId, plans }: {
  orgSlug: string
  playerId: string
  plans: PlayerTrainingPlan[]
}) {
  const [notice, setNotice] = useState<NoticeState | null>(null)
  const [editing, setEditing] = useState<'new' | string | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const focusHeading = useRef(false)
  useEffect(() => {
    if (!focusHeading.current || editing !== null) return
    focusHeading.current = false
    headingRef.current?.focus()
  })
  const close = () => { focusHeading.current = true; setEditing(null) }
  const done = () => { close(); setNotice({ kind: 'ok', text: 'Trainingsplan gespeichert.' }) }
  const cancel = close
  // A plan that vanished while being edited (deleted elsewhere, list reloaded) must not lock the section.
  const locked = editing === 'new' || (editing !== null && plans.some((p) => p.id === editing))

  return (
    <section className="flex min-w-0 flex-col gap-3" aria-labelledby="training-plans-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="training-plans-heading" ref={headingRef} tabIndex={-1} className="cp-heading" style={{ color: 'var(--cp-ink)' }}>
          Trainingspläne <span className="cp-chip align-middle" style={{ color: 'var(--cp-muted)' }}>{plans.length}</span>
        </h2>
        {editing !== 'new' && plans.length > 0 && (
          <Button type="button" disabled={locked} aria-describedby={locked ? LOCK_HINT_ID : undefined}
            onClick={() => { setNotice(null); setEditing('new') }}>Plan anlegen</Button>
        )}
      </div>
      {locked && (
        <p id={LOCK_HINT_ID} className="cp-chip" style={{ color: 'var(--cp-muted)' }}>Erst den offenen Plan speichern oder abbrechen.</p>
      )}
      <Notice notice={notice} />
      {editing === 'new' && <PlanEditor orgSlug={orgSlug} playerId={playerId} plan={null} onDone={done} onCancel={cancel} />}
      {plans.length === 0 ? (
        editing !== 'new' && (
          <div className="flex flex-col items-center gap-3">
            <EmptyState title="Noch kein Trainingsplan." body="Ein Plan hat Tage, jeder Tag seine Übungen mit Sätzen, Wiederholungen, Last und Pause." />
            <Button type="button" onClick={() => { setNotice(null); setEditing('new') }}>Plan anlegen</Button>
          </div>
        )
      ) : (
        <ol className="flex flex-col gap-3">
          {plans.map((plan, index) => (
            <li key={plan.id} data-plan-id={plan.id}>
              {editing === plan.id
                ? <PlanEditor orgSlug={orgSlug} playerId={playerId} plan={plan} onDone={done} onCancel={cancel} />
                : <PlanItem orgSlug={orgSlug} playerId={playerId} plan={plan} open={index === 0} locked={locked} onEdit={() => { setNotice(null); setEditing(plan.id) }} onNotice={setNotice} />}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
