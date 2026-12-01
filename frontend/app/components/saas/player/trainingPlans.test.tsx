// @vitest-environment jsdom
/**
 * Trainingsplan in der Spielerakte: Anzeige, Anlegen, Bearbeiten, Fehler, Löschen.
 * Nur erfundene Daten; die Server Actions sind gemockt.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { organization } from '../../../dev/admin-vorschau/fixtures'
import type { PlayerDetail, PlayerTrainingPlan } from '../../../lib/saasAdminApi'
import PlayerRecordScreen from '../screens/PlayerRecordScreen'
import { createPlanAction, deletePlanAction, updatePlanAction } from '../actions/trainingPlanActions'

vi.mock('next/navigation', () => ({ usePathname: () => '/pilot/demo/spieler/p1' }))
vi.mock('next/link', () => ({
  default: ({ children, href, prefetch, ...props }: { children: React.ReactNode; href: string; prefetch?: boolean }) => {
    void prefetch
    return <a href={href} {...props}>{children}</a>
  },
  useLinkStatus: () => ({ pending: false }),
}))
vi.mock('../shell/logoutAction', () => ({ logoutAction: vi.fn() }))
vi.mock('../actions/playerActions', () => ({
  createNoteAction: vi.fn(), updateNoteAction: vi.fn(), deleteNoteAction: vi.fn(), createGoalAction: vi.fn(),
  setGoalStatusAction: vi.fn(), createMeasurementAction: vi.fn(), deleteMeasurementAction: vi.fn(),
  deletePlayerRecordAction: vi.fn(),
}))
vi.mock('../actions/trainingPlanActions', () => ({ createPlanAction: vi.fn(), updatePlanAction: vi.fn(), deletePlanAction: vi.fn() }))

const org = { ...organization, name: 'Testcoach', slug: 'demo', logo_url: null, primary_color: null }
const TODAY = '2027-04-02'

const plan = (patch: Partial<PlayerTrainingPlan>): PlayerTrainingPlan => ({
  id: 'tp2', player_id: 'p1', title: 'Kraft Block B', starts_on: '2027-03-01', notes: 'Fokus saubere Technik',
  days: [
    { name: 'Oberkörper', exercises: [
      { name: 'Bankdrücken', sets: 4, reps: '6-8', load: '70 kg', rest: '2 min', note: 'Pausen einhalten' },
      { name: 'Klimmzüge', sets: 3, reps: null, load: null, rest: null, note: null },
    ] },
    { name: 'Beine', exercises: [{ name: 'Kniebeuge', sets: 5, reps: '5', load: '90 kg', rest: '3 min', note: null }] },
  ],
  created_at: '2027-03-01T10:00:00Z', updated_at: '2027-03-01T10:00:00Z', ...patch,
})
const PLANS = [plan({}), plan({ id: 'tp1', title: 'Kraft Block A', starts_on: null, notes: null, days: [], created_at: '2027-01-04T10:00:00Z' })]

const record = (patch: Partial<PlayerDetail> = {}): PlayerDetail => ({
  player: { id: 'p1', first_name: 'Alex', last_name: 'Beispiel', birth_date: '1990-02-01', age: 37 },
  bookings: [], notes: [], goals: [], measurements: [], metrics: [], training_plans: PLANS, ...patch,
})
const screen = (rec = record()) => <PlayerRecordScreen orgSlug="demo" org={org} record={rec} today={TODAY} />

function html(node: React.ReactElement): Document {
  const doc = document.implementation.createHTMLDocument()
  doc.body.innerHTML = renderToStaticMarkup(node)
  return doc
}

describe('Trainingspläne (Darstellung)', () => {
  it('Bereich „Trainingspläne“ in der Akte, neuester Plan oben und aufgeklappt, Tage mit Übungen', () => {
    const doc = html(screen())
    const section = doc.querySelector('section[aria-labelledby="training-plans-heading"]')!
    expect(doc.getElementById('training-plans-heading')?.textContent).toContain('Trainingspläne')
    const items = [...section.querySelectorAll('[data-plan-id]')]
    expect(items.map(item => item.getAttribute('data-plan-id'))).toEqual(['tp2', 'tp1'])
    const [first, second] = items.map(item => item.querySelector('details')!)
    expect(first.hasAttribute('open')).toBe(true)
    expect(second.hasAttribute('open')).toBe(false)
    expect(first.querySelector('summary')?.textContent).toContain('Kraft Block B')
    expect(first.textContent).toContain('ab 01.03.2027')
    expect(first.textContent).toContain('2 Tage')
    expect(first.textContent).toContain('Fokus saubere Technik')
    expect([...first.querySelectorAll('h3,h4')].map(h => h.textContent)).toEqual(['Oberkörper', 'Beine'])
    expect(first.textContent).toContain('Bankdrücken')
    expect(first.textContent).toContain('4 × 6-8 · 70 kg · Pause 2 min')
    expect(first.textContent).toContain('Pausen einhalten')
    expect(first.textContent).toContain('3 Sätze')
    expect(second.textContent).toContain('Noch keine Tage.')
  })

  it('ohne Pläne (oder älteres Backend ohne Feld): leerer Zustand und Knopf zum Anlegen', () => {
    for (const rec of [record({ training_plans: [] }), record({ training_plans: undefined })]) {
      const doc = html(screen(rec))
      const section = doc.querySelector('section[aria-labelledby="training-plans-heading"]')!
      expect(section.textContent).toContain('Noch kein Trainingsplan.')
      expect([...section.querySelectorAll('button')].some(b => b.textContent === 'Plan anlegen')).toBe(true)
    }
  })

  it('steht in der Hauptspalte vor den Notizen; ids eindeutig', () => {
    const doc = html(screen())
    const ids = [...doc.querySelectorAll('[id]')].map(el => el.id)
    expect(ids.indexOf('training-plans-heading')).toBeLessThan(ids.indexOf('notes-heading'))
    expect(doc.querySelector('[data-pinned] #training-plans-heading')).toBeNull()
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
  })
})

describe('Trainingsplan-Editor (interaktiv)', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    vi.mocked(createPlanAction).mockReset()
    vi.mocked(updatePlanAction).mockReset()
    vi.mocked(deletePlanAction).mockReset()
  })
  afterEach(async () => {
    await act(() => root.unmount())
    container.remove()
    vi.restoreAllMocks()
  })

  const section = () => container.querySelector('section[aria-labelledby="training-plans-heading"]')!
  const editor = () => section().querySelector<HTMLFormElement>('form[data-plan-editor]')
  const button = (scope: ParentNode, name: string | RegExp) => [...scope.querySelectorAll('button')]
    .find(b => (typeof name === 'string' ? (b.getAttribute('aria-label') ?? b.textContent) === name : name.test(b.getAttribute('aria-label') ?? b.textContent ?? '')))
  const byLabel = (scope: ParentNode, label: string, index = 0) => {
    const labels = [...scope.querySelectorAll('label')].filter(l => l.textContent === label)
    return scope.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[id="${labels[index]?.getAttribute('for')}"]`)!
  }
  const setValue = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    await act(async () => {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  const click = async (el: HTMLElement | undefined) => {
    expect(el).toBeDefined()
    await act(async () => el!.click())
  }
  async function submit() {
    await act(async () => {
      editor()!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await new Promise(resolve => setTimeout(resolve, 20))
    })
  }
  const sentPlan = (mock: typeof createPlanAction | typeof updatePlanAction, index: number) =>
    JSON.parse(String((vi.mocked(mock).mock.calls[0][index] as FormData).get('plan')))

  it('legt einen Plan an: Tage und Übungen hinzufügen, verschieben, entfernen; Fokus folgt; Payload stimmt', async () => {
    vi.mocked(createPlanAction).mockResolvedValue({ error: null, saved: true })
    await act(() => root.render(screen(record({ training_plans: [] }))))
    expect(editor()).toBeNull()
    await click(button(section(), 'Plan anlegen'))
    expect(editor()?.getAttribute('aria-label')).toBe('Trainingsplan anlegen')
    expect(document.activeElement).toBe(byLabel(editor()!, 'Titel'))
    await setValue(byLabel(editor()!, 'Titel'), 'Grundlagen')
    await setValue(byLabel(editor()!, 'Start (optional)'), '2027-04-05')
    await setValue(byLabel(editor()!, 'Name des Tages'), 'Ganzkörper')
    await setValue(byLabel(editor()!, 'Übung'), 'Kniebeuge')
    await setValue(byLabel(editor()!, 'Sätze'), '3')
    await setValue(byLabel(editor()!, 'Wdh.'), '10')
    await click(button(editor()!, 'Übung hinzufügen zu Ganzkörper'))
    expect(document.activeElement).toBe(byLabel(editor()!, 'Übung', 1))
    await setValue(byLabel(editor()!, 'Übung', 1), 'Liegestütze')
    await setValue(byLabel(editor()!, 'Pause', 1), '60 s')
    // Move "Liegestütze" up: the moved row keeps keyboard focus on a usable button.
    await click(button(editor()!, 'Übung 2 von Ganzkörper nach oben'))
    expect(byLabel(editor()!, 'Übung', 0).value).toBe('Liegestütze')
    expect(document.activeElement).toBe(button(editor()!, 'Übung 1 von Ganzkörper nach unten'))
    expect((button(editor()!, 'Übung 1 von Ganzkörper nach oben') as HTMLButtonElement).disabled).toBe(true)
    await click(button(editor()!, 'Tag hinzufügen'))
    expect(byLabel(editor()!, 'Name des Tages', 1).value).toBe('Tag 2')
    expect(document.activeElement).toBe(byLabel(editor()!, 'Name des Tages', 1))
    await click(button(editor()!, 'Tag 2 entfernen'))
    expect(byLabel(editor()!, 'Name des Tages', 1)).toBeNull()
    expect(document.activeElement).toBe(button(editor()!, 'Tag hinzufügen'))
    await submit()
    expect(createPlanAction).toHaveBeenCalledTimes(1)
    expect(vi.mocked(createPlanAction).mock.calls[0].slice(0, 2)).toEqual(['demo', 'p1'])
    expect(sentPlan(createPlanAction, 3)).toMatchObject({
      title: 'Grundlagen', starts_on: '2027-04-05', notes: '',
      days: [{ name: 'Ganzkörper', exercises: [
        { name: 'Liegestütze', sets: '', reps: '', load: '', rest: '60 s', note: '' },
        { name: 'Kniebeuge', sets: '3', reps: '10', load: '', rest: '', note: '' },
      ] }],
    })
    expect(editor()).toBeNull()
    expect(section().querySelector('[role="status"]')?.textContent).toContain('Trainingsplan gespeichert.')
    // K5: focus returns to the section heading.
    const heading = document.getElementById('training-plans-heading')!
    expect(heading.getAttribute('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(heading)
  })

  it('zeigt Prüffehler am Feld, ruft die Aktion nicht auf und setzt den Fokus auf das erste Feld', async () => {
    await act(() => root.render(screen(record({ training_plans: [] }))))
    await click(button(section(), 'Plan anlegen'))
    await setValue(byLabel(editor()!, 'Sätze'), '25')
    await submit()
    expect(createPlanAction).not.toHaveBeenCalled()
    expect([...editor()!.querySelectorAll('[role="alert"]')].map(el => el.textContent)).toContain('Bitte die markierten Felder prüfen.')
    const title = byLabel(editor()!, 'Titel')
    expect(title.getAttribute('aria-invalid')).toBe('true')
    expect(document.getElementById(`${title.id}-error`)?.textContent).toBe('Bitte einen Titel eintragen.')
    expect(byLabel(editor()!, 'Übung').getAttribute('aria-invalid')).toBe('true')
    expect(byLabel(editor()!, 'Sätze').getAttribute('aria-invalid')).toBe('true')
    expect(editor()!.textContent).toContain('Bitte 1 bis 20 Sätze oder leer lassen.')
    expect(document.activeElement).toBe(title)
    await setValue(title, 'Neu')
    expect(title.getAttribute('aria-invalid')).not.toBe('true')
  })

  it('Serverfehler: Meldung als alert, Feldhinweis zu den Tagen, Eingaben bleiben', async () => {
    vi.mocked(createPlanAction).mockResolvedValue({ error: 'Trainingsplan konnte nicht gespeichert werden. Bitte die Eingaben prüfen.', fieldErrors: { days: 'Bitte prüfen.' } })
    await act(() => root.render(screen(record({ training_plans: [] }))))
    await click(button(section(), 'Plan anlegen'))
    await setValue(byLabel(editor()!, 'Titel'), 'Block C')
    await setValue(byLabel(editor()!, 'Übung'), 'Kreuzheben')
    await submit()
    const alerts = [...editor()!.querySelectorAll('[role="alert"]')].map(el => el.textContent)
    expect(alerts).toContain('Trainingsplan konnte nicht gespeichert werden. Bitte die Eingaben prüfen.')
    expect(alerts.some(text => text?.includes('Tage und Übungen'))).toBe(true)
    expect(byLabel(editor()!, 'Titel').value).toBe('Block C')
    expect(byLabel(editor()!, 'Übung').value).toBe('Kreuzheben')
  })

  it('bearbeitet einen Plan: Felder vorbelegt, Abbrechen schließt, Speichern sendet an den Plan', async () => {
    vi.mocked(updatePlanAction).mockResolvedValue({ error: null, saved: true })
    await act(() => root.render(screen()))
    const item = () => section().querySelector('[data-plan-id="tp2"]')!
    await click(button(item(), 'Bearbeiten'))
    expect(editor()?.getAttribute('aria-label')).toBe('Trainingsplan bearbeiten')
    expect(byLabel(editor()!, 'Titel').value).toBe('Kraft Block B')
    expect(byLabel(editor()!, 'Notiz (optional)').value).toBe('Fokus saubere Technik')
    expect(byLabel(editor()!, 'Übung', 2).value).toBe('Kniebeuge')
    await click(button(editor()!, 'Abbrechen'))
    expect(editor()).toBeNull()
    expect(document.activeElement).toBe(document.getElementById('training-plans-heading'))
    await click(button(item(), 'Bearbeiten'))
    await setValue(byLabel(editor()!, 'Titel'), 'Kraft Block B2')
    await click(button(editor()!, 'Übung 2 von Oberkörper entfernen'))
    await submit()
    expect(vi.mocked(updatePlanAction).mock.calls[0].slice(0, 3)).toEqual(['demo', 'p1', 'tp2'])
    const sent = sentPlan(updatePlanAction, 4)
    expect(sent.title).toBe('Kraft Block B2')
    expect(sent.days[0].exercises.map((e: { name: string }) => e.name)).toEqual(['Bankdrücken'])
    expect(sent.days[1].exercises[0]).toMatchObject({ name: 'Kniebeuge', sets: '5', load: '90 kg' })
  })

  it('offener Editor sperrt „Bearbeiten“ anderer Pläne und „Plan anlegen“ mit Hinweis', async () => {
    await act(() => root.render(screen()))
    const item = (id: string) => section().querySelector(`[data-plan-id="${id}"]`)!
    await click(button(item('tp2'), 'Bearbeiten'))
    const other = button(item('tp1'), 'Bearbeiten') as HTMLButtonElement
    const create = button(section(), 'Plan anlegen') as HTMLButtonElement
    for (const locked of [other, create]) {
      expect(locked.disabled).toBe(true)
      const hint = document.getElementById(locked.getAttribute('aria-describedby') ?? '')
      expect(hint?.textContent).toBe('Erst den offenen Plan speichern oder abbrechen.')
    }
    await click(button(editor()!, 'Abbrechen'))
    expect((button(item('tp1'), 'Bearbeiten') as HTMLButtonElement).disabled).toBe(false)
    expect((button(section(), 'Plan anlegen') as HTMLButtonElement).disabled).toBe(false)
    expect(section().textContent).not.toContain('Erst den offenen Plan speichern oder abbrechen.')
  })

  it('verschwindet der bearbeitete Plan (z. B. in anderem Tab gelöscht), ist der Bereich nicht dauerhaft gesperrt', async () => {
    await act(() => root.render(screen()))
    await click(button(section().querySelector('[data-plan-id="tp2"]')!, 'Bearbeiten'))
    expect((button(section(), 'Plan anlegen') as HTMLButtonElement).disabled).toBe(true)
    await act(() => root.render(screen(record({ training_plans: PLANS.filter((p) => p.id !== 'tp2') }))))
    expect(editor()).toBeNull()
    expect((button(section(), 'Plan anlegen') as HTMLButtonElement).disabled).toBe(false)
    expect((button(section().querySelector('[data-plan-id="tp1"]')!, 'Bearbeiten') as HTMLButtonElement).disabled).toBe(false)
    expect(section().textContent).not.toContain('Erst den offenen Plan speichern oder abbrechen.')
  })

  it('Abbrechen bei geändertem Entwurf fragt inline nach: Weiter bearbeiten behält, Verwerfen schließt', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await act(() => root.render(screen()))
    await click(button(section().querySelector('[data-plan-id="tp2"]')!, 'Bearbeiten'))
    await setValue(byLabel(editor()!, 'Titel'), 'Kraft Block B neu')
    await click(button(editor()!, 'Abbrechen'))
    expect(editor()).not.toBeNull()
    expect(editor()!.textContent).toContain('Änderungen verwerfen?')
    expect(document.activeElement).toBe(button(editor()!, 'Weiter bearbeiten'))
    await click(button(editor()!, 'Weiter bearbeiten'))
    expect(editor()!.textContent).not.toContain('Änderungen verwerfen?')
    expect(byLabel(editor()!, 'Titel').value).toBe('Kraft Block B neu')
    expect(document.activeElement).toBe(button(editor()!, 'Abbrechen'))
    await click(button(editor()!, 'Abbrechen'))
    await click(button(editor()!, 'Verwerfen'))
    expect(editor()).toBeNull()
    expect(document.activeElement).toBe(document.getElementById('training-plans-heading'))
    expect(confirm).not.toHaveBeenCalled()
    expect(updatePlanAction).not.toHaveBeenCalled()
  })

  it('„Tag entfernen“ fragt bei Übungen mit Inhalt nach, leerer Tag geht sofort', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await act(() => root.render(screen()))
    await click(button(section().querySelector('[data-plan-id="tp2"]')!, 'Bearbeiten'))
    await click(button(editor()!, 'Tag 1 entfernen'))
    expect(byLabel(editor()!, 'Name des Tages', 0).value).toBe('Oberkörper')
    expect(editor()!.textContent).toContain('Tag mit 2 Übungen entfernen?')
    expect(document.activeElement).toBe(button(editor()!, 'Behalten'))
    await click(button(editor()!, 'Behalten'))
    expect(editor()!.textContent).not.toContain('Übungen entfernen?')
    expect(document.activeElement).toBe(button(editor()!, 'Tag 1 entfernen'))
    await click(button(editor()!, 'Tag 2 entfernen'))
    expect(editor()!.textContent).toContain('Tag mit 1 Übung entfernen?')
    await click(button(editor()!, 'Ja, entfernen'))
    expect(byLabel(editor()!, 'Name des Tages', 1)).toBeNull()
    expect(byLabel(editor()!, 'Name des Tages', 0).value).toBe('Oberkörper')
    // A new day has only an empty exercise row: removed at once.
    await click(button(editor()!, 'Tag hinzufügen'))
    await click(button(editor()!, 'Tag 2 entfernen'))
    expect(byLabel(editor()!, 'Name des Tages', 1)).toBeNull()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('zu großer Plan: eigener Hinweis, keine Aktion', async () => {
    await act(() => root.render(screen(record({ training_plans: [plan({
      days: Array.from({ length: 14 }, (_, i) => ({ name: `Tag ${i + 1}`, exercises: Array.from({ length: 25 }, () => (
        { name: 'n'.repeat(120), sets: null, reps: null, load: null, rest: null, note: 'ä'.repeat(300) })) })),
    })] }))))
    await click(button(section().querySelector('[data-plan-id="tp2"]')!, 'Bearbeiten'))
    await submit()
    expect(updatePlanAction).not.toHaveBeenCalled()
    expect([...editor()!.querySelectorAll('[role="alert"]')].map(el => el.textContent))
      .toContain('Der Plan ist zu groß. Bitte Notizen kürzen oder Übungen entfernen.')
  })

  it('Löschen fragt inline nach (kein Browser-Dialog) und meldet das Ergebnis', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
    vi.mocked(deletePlanAction).mockResolvedValue({ error: null, success: 'Trainingsplan gelöscht.' })
    await act(() => root.render(screen()))
    const item = () => section().querySelector('[data-plan-id="tp2"]')!
    await click(button(item(), 'Löschen'))
    expect(item().textContent).toContain('Trainingsplan „Kraft Block B“ endgültig löschen?')
    expect(deletePlanAction).not.toHaveBeenCalled()
    await act(async () => {
      item().querySelector<HTMLFormElement>('form')!.requestSubmit()
      await new Promise(resolve => setTimeout(resolve, 20))
    })
    expect(deletePlanAction).toHaveBeenCalledTimes(1)
    expect(vi.mocked(deletePlanAction).mock.calls[0].slice(0, 3)).toEqual(['demo', 'p1', 'tp2'])
    expect(section().querySelector('[role="status"]')?.textContent).toContain('Trainingsplan gelöscht.')
    expect(confirm).not.toHaveBeenCalled()
    expect(alert).not.toHaveBeenCalled()
  })

  it('alle Felder im offenen Editor haben genau ein Label und eindeutige ids', async () => {
    await act(() => root.render(screen()))
    await click(button(section().querySelector('[data-plan-id="tp2"]')!, 'Bearbeiten'))
    const ids = [...container.querySelectorAll('[id]')].map(el => el.id)
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
    for (const control of editor()!.querySelectorAll('input, textarea, select')) {
      expect(container.querySelectorAll(`label[for="${control.id}"]`), control.outerHTML).toHaveLength(1)
    }
    // Each exercise is a named group, so repeated labels stay distinguishable for screen readers.
    const legends = [...editor()!.querySelectorAll('fieldset > legend')].map(l => l.textContent)
    expect(legends).toEqual(expect.arrayContaining(['Tag 1', 'Übung 1 von Oberkörper', 'Übung 2 von Oberkörper', 'Übung 1 von Beine']))
  })
})
