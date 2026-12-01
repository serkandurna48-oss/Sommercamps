import { beforeEach, expect, it, vi } from 'vitest'

// Same hook mock as RegistrationFormScreen.training.test.tsx: the component runs as a plain function.
const hooks = vi.hoisted(() => ({ slots: [] as unknown[], cursor: 0 }))

vi.mock('react', () => ({
  useState: (initial: unknown) => {
    const index = hooks.cursor++
    if (!(index in hooks.slots)) hooks.slots[index] = initial
    return [hooks.slots[index], (value: unknown) => {
      hooks.slots[index] = typeof value === 'function' ? (value as (previous: unknown) => unknown)(hooks.slots[index]) : value
    }]
  },
  useRef: (initial: unknown) => {
    const index = hooks.cursor++
    if (!(index in hooks.slots)) hooks.slots[index] = { current: initial }
    return hooks.slots[index]
  },
  useMemo: (factory: () => unknown) => factory(),
  useEffect: () => { /* no-op */ },
}))

vi.mock('../../lib/saasApi', () => ({
  submitRegistration: vi.fn(async () => ({ ok: true, data: { registration_token: 'test', status: 'registered', payment_status: 'open', payment_reference: 'CP-1' } })),
}))

import RegistrationFormScreen from './RegistrationFormScreen'
import { submitRegistration } from '../../lib/saasApi'

type ElementNode = { type: string; props: Record<string, unknown> }

function walk(node: unknown): ElementNode[] {
  if (Array.isArray(node)) return node.flatMap(walk)
  if (!node || typeof node !== 'object' || !('props' in node)) return []
  const element = node as ElementNode
  return [element, ...walk(element.props.children)]
}

const CAMP = {
  slug: 'kraft-60', title: 'Krafttraining 60 Min', start_date: '2026-12-10', end_date: '2026-12-10',
  age_min: 18, age_max: 99, capacity: 1, price_cents: 0, currency: 'EUR', registration_open: true,
  location: 'Studio', is_full: false, spots_remaining: 1,
}
const TRAINING = { dateTimeLabel: 'Do., 10. Dez. 2026, 18:00 Uhr', priceText: '60 €', billingAddressRequired: false }
const SIBLINGS = [CAMP, { ...CAMP, slug: 'kraft-90', title: 'Krafttraining 90 Min' }]

function render(opts: { mode?: 'guardian' | 'self'; training?: boolean; onSubmitted?: (...args: unknown[]) => void } = {}) {
  hooks.cursor = 0
  return walk(RegistrationFormScreen({
    orgSlug: 'testcoach', orgName: 'Testcoach', hasBankDetails: true,
    camp: CAMP as never,
    training: opts.training ? TRAINING : undefined,
    participantMode: opts.mode,
    siblingCamps: SIBLINGS as never, onCampChange: vi.fn(),
    onBack: vi.fn(), onSubmitted: opts.onSubmitted ?? vi.fn(),
  }))
}

/** Every visible text and label-like attribute, so no "Kind" can hide in a placeholder or aria-label. */
function allText(nodes: ElementNode[]): string {
  return JSON.stringify(nodes.map(node => [node.props.children, node.props.placeholder, node.props['aria-label'], node.props.title]))
}
const byId = (nodes: ElementNode[], id: string) => nodes.find(node => node.props.id === id)
function change(input: ElementNode, value: string | boolean) {
  ;(input.props.onChange as (event: unknown) => void)({ target: typeof value === 'boolean' ? { checked: value } : { value } })
}
const heading = (nodes: ElementNode[]) => nodes.filter(node => node.type === 'h2').map(node => node.props.children)

function fillSelf(nodes: ElementNode[]) {
  change(byId(nodes, 'child_first_name')!, 'Mira')
  change(byId(nodes, 'child_last_name')!, 'Beispiel')
  change(byId(nodes, 'child_birth_date')!, '01.02.1990')
  change(byId(nodes, 'parent_email')!, 'mira@example.de')
  change(byId(nodes, 'parent_phone')!, '0123 456')
  change(byId(nodes, 'emergency_phone')!, '0123 789')
  change(byId(nodes, 'terms_accepted')!, true)
  change(byId(nodes, 'privacy_accepted')!, true)
}
async function submit(nodes: ElementNode[]) {
  const form = nodes.find(node => node.type === 'form')!
  await (form.props.onSubmit as (event: unknown) => Promise<void>)({ preventDefault() {} })
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { callback(); return 0 })
  hooks.slots = []
  hooks.cursor = 0
  vi.clearAllMocks()
})

it('Selbstbucher: Abschnitt „Ihre Angaben“, keine Eingabe für Elternnamen, autocomplete ohne section-child', () => {
  for (const training of [false, true]) {
    hooks.slots = []
    const nodes = render({ mode: 'self', training })
    expect(heading(nodes)).toContain('Ihre Angaben')
    expect(heading(nodes)).not.toContain('Angaben zum Kind')
    expect(byId(nodes, 'parent_name')).toBeUndefined()
    expect(byId(nodes, 'pickup_authorized')).toBeUndefined()
    expect(byId(nodes, 'child_first_name')?.props.autoComplete).toBe('given-name')
    expect(byId(nodes, 'child_last_name')?.props.autoComplete).toBe('family-name')
    expect(byId(nodes, 'child_birth_date')?.props.autoComplete).toBe('bday')
    expect(byId(nodes, 'parent_email')).toBeDefined()
    expect(byId(nodes, 'parent_phone')).toBeDefined()
  }
})

it('Selbstbucher: kein „Kind“ in Texten, auch nicht mit Gesundheitsangaben, Fehlern und Altershinweis', async () => {
  for (const training of [false, true]) {
    hooks.slots = []
    let nodes = render({ mode: 'self', training })
    change(byId(nodes, 'allergies')!, 'Pollen')
    change(byId(nodes, 'child_birth_date')!, '01.02.2015') // outside 18–99: shows the age hint
    nodes = render({ mode: 'self', training })
    await submit(nodes)
    nodes = render({ mode: 'self', training })
    const rendered = allText(nodes)
    expect(rendered).toContain('Teilnehmende von 18 bis 99 Jahren')
    expect(rendered).toContain('Bitte tragen Sie eine Notfallnummer ein')
    expect(rendered).not.toMatch(/Kind/)
  }
})

it('Selbstbucher: keine Geschwister-Auswahl „weiteres Kind“', () => {
  const nodes = render({ mode: 'self' })
  expect(byId(nodes, 'sibling_camp')).toBeUndefined()
})

it('Selbstbucher: Elternnamen im Payload = Teilnehmer-Vor- und Nachname, ohne Abholberechtigte', async () => {
  const onSubmitted = vi.fn()
  let nodes = render({ mode: 'self', onSubmitted })
  fillSelf(nodes)
  nodes = render({ mode: 'self', onSubmitted })
  await submit(nodes)
  expect(submitRegistration).toHaveBeenCalledOnce()
  const payload = vi.mocked(submitRegistration).mock.calls[0][2]
  expect(payload).toMatchObject({
    child_first_name: 'Mira', child_last_name: 'Beispiel', parent_first_name: 'Mira', parent_last_name: 'Beispiel',
    parent_email: 'mira@example.de', pickup_authorized: null,
  })
  expect((onSubmitted.mock.calls[0] as unknown[])[1]).toBe('Mira')
})

it('Selbstbucher: Serverfehler zum Elternnamen markiert die Namensfelder der Person', async () => {
  vi.mocked(submitRegistration).mockResolvedValueOnce({ ok: false, status: 422, detail: 'x', fieldErrors: { parent_last_name: 'Bitte prüfen.' } } as never)
  let nodes = render({ mode: 'self' })
  fillSelf(nodes)
  nodes = render({ mode: 'self' })
  await submit(nodes)
  nodes = render({ mode: 'self' })
  expect(byId(nodes, 'child_last_name')?.props['aria-invalid']).toBe(true)
})

it('Eltern-Modus (Standard und ausdrücklich): Elternfeld, Geschwister-Auswahl und Texte wie bisher', () => {
  for (const mode of [undefined, 'guardian'] as const) {
    hooks.slots = []
    const nodes = render({ mode })
    expect(heading(nodes)).toContain('Angaben zum Kind')
    expect(byId(nodes, 'parent_name')).toBeDefined()
    expect(byId(nodes, 'pickup_authorized')).toBeDefined()
    expect(byId(nodes, 'sibling_camp')).toBeDefined()
    expect(byId(nodes, 'child_first_name')?.props.autoComplete).toBe('section-child given-name')
    expect(allText(nodes)).toContain('melde mein Kind verbindlich an')
  }
})

it('Selbstbucher: Altersfehler des Servers (Backend englisch, Client „Kind“) erscheint ohne „Kind“', async () => {
  vi.mocked(submitRegistration).mockResolvedValueOnce({ ok: false, status: 422, detail: 'x',
    fieldErrors: { child_birth_date: 'Das Alter Ihres Kindes passt zum Campbeginn nicht zur angegebenen Altersgruppe.' },
    fieldErrorCodes: { child_birth_date: 'age_out_of_range' } } as never)
  let nodes = render({ mode: 'self' })
  fillSelf(nodes)
  nodes = render({ mode: 'self' })
  await submit(nodes)
  nodes = render({ mode: 'self' })
  expect(byId(nodes, 'child_birth_date')?.props['aria-invalid']).toBe(true)
  expect(allText(nodes)).toContain('Ihr Alter passt')
  expect(allText(nodes)).not.toMatch(/Kind/)
})

const MINOR = 'Selbst buchen können nur Volljährige. Für Minderjährige bucht ein Elternteil.'

it('Selbstbucher: Server lehnt Minderjährige ab (participant_minor) → Text am Geburtsdatum', async () => {
  vi.mocked(submitRegistration).mockResolvedValueOnce({ ok: false, status: 422, detail: 'x',
    fieldErrors: { child_birth_date: MINOR }, fieldErrorCodes: { child_birth_date: 'participant_minor' } } as never)
  let nodes = render({ mode: 'self' })
  fillSelf(nodes)
  nodes = render({ mode: 'self' })
  await submit(nodes)
  nodes = render({ mode: 'self' })
  expect(byId(nodes, 'child_birth_date')?.props['aria-invalid']).toBe(true)
  expect(byId(nodes, 'err-child-birth-date')?.props.children).toBe(MINOR)
})

it('Selbstbucher: unter 18 am heutigen Tag → Feldfehler am Geburtsdatum, kein Absenden', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-01T10:00:00Z'))
  try {
    let nodes = render({ mode: 'self' })
    fillSelf(nodes)
    change(byId(nodes, 'child_birth_date')!, '02.12.2008') // 18 erst morgen
    nodes = render({ mode: 'self' })
    await submit(nodes)
    nodes = render({ mode: 'self' })
    expect(submitRegistration).not.toHaveBeenCalled()
    expect(byId(nodes, 'child_birth_date')?.props['aria-invalid']).toBe(true)
    expect(byId(nodes, 'err-child-birth-date')?.props.children).toBe(MINOR)
  } finally {
    vi.useRealTimers()
  }
})

it('Selbstbucher: genau 18 am heutigen Tag (Berliner Datum) → Absenden', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  // 23:30 UTC am 30.11. ist in Berlin schon der 01.12.
  vi.setSystemTime(new Date('2026-11-30T23:30:00Z'))
  try {
    let nodes = render({ mode: 'self' })
    fillSelf(nodes)
    change(byId(nodes, 'child_birth_date')!, '01.12.2008')
    nodes = render({ mode: 'self' })
    await submit(nodes)
    expect(submitRegistration).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
  }
})

it('Eltern-Modus: minderjähriges Kind wird ohne Altersfehler abgesendet (unverändert)', async () => {
  let nodes = render({ mode: 'guardian' })
  fillSelf(nodes)
  change(byId(nodes, 'parent_name')!, 'Eva Beispiel')
  change(byId(nodes, 'child_birth_date')!, '01.02.2015')
  nodes = render({ mode: 'guardian' })
  await submit(nodes)
  expect(submitRegistration).toHaveBeenCalledTimes(1)
})
