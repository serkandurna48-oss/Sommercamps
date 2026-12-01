// @vitest-environment jsdom
/**
 * Selbstbucher (participant_mode = self): Erwachsene buchen für sich selbst. Im ganzen
 * öffentlichen Ablauf gibt es dann keinen Elternteil und kein „Kind“. Nur synthetische Daten.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { CampPublic, OrganizationPublic, RegistrationCreated, TrainingOfferDetail } from '../../lib/saasApi'
import { submitRegistration } from '../../lib/saasApi'
import { trainingSubmitErrorMessage } from '../../lib/trainingFormat'
import ParentFlow from './ParentFlow'
import TransferDetails from './TransferDetails'
import TrainingDoneScreen from './training/TrainingDoneScreen'
import TrainingOfferFlow from './training/TrainingOfferFlow'
import { submitErrorMessage } from './submitError'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('./motion', () => ({ useParentFlowMotion: () => {} }))
vi.mock('../../lib/saasApi', () => ({
  submitRegistration: vi.fn(), fetchTrainingOffer: vi.fn(),
  getStripePaymentOptions: vi.fn().mockResolvedValue({ available: false, payee: 'club' }), createStripeCheckout: vi.fn(),
}))

const KIND = /Kind/

const org: OrganizationPublic = {
  slug: 'testcoach', name: 'Testcoach', legal_name: null, legal_address: null,
  contact_person_name: null, contact_email: 'coach@example.test', contact_phone: null,
  logo_url: null, primary_color: null, theme: 'tradition', iban: 'DE89370400440532013000',
  intro_heading: null, intro_text: null, hero_image_url: null,
  trainer_image_url: null, trainer_text: null, terms_text: null,
  participant_mode: 'self',
}
const camp: CampPublic = {
  slug: 'bootcamp', title: 'Bootcamp', start_date: '2027-07-05', end_date: '2027-07-09',
  registration_start: null, registration_end: null, age_min: 18, age_max: 99,
  capacity: 20, price_cents: 14900, currency: 'EUR', registration_open: true,
  location: 'Park', care_info: null, meals_info: null, includes: null,
  registered_count: 10, spots_remaining: 10, waitlist_count: 0, is_full: false,
}
const result: RegistrationCreated = {
  registration_token: 'synthetic-token', status: 'registered', payment_status: 'open', payment_reference: 'CP-TEST',
}
const offer: TrainingOfferDetail = {
  slug: 'kraft-60', title: 'Krafttraining 60 Min', kind: 'einzel', description: null,
  duration_minutes: 60, location: 'Studio', price_member_cents: 6000, price_nonmember_cents: 6000,
  sessions: [{ slug: 's1', starts_at: '2027-07-01T16:00:00Z', ends_at: '2027-07-01T17:00:00Z', local_date: '2027-07-01', local_time: '18:00',
    capacity: 1, free_spots: 1, price_member_cents: 6000, price_nonmember_cents: 6000, age_min: 18, age_max: 99 }],
} as TrainingOfferDetail

let host: HTMLDivElement
let root: Root
let initialUrl: string

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('scrollTo', vi.fn())
  HTMLElement.prototype.scrollIntoView = vi.fn()
  initialUrl = location.href
  vi.mocked(submitRegistration).mockResolvedValue({ ok: true, data: result })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  window.history.replaceState(null, '', initialUrl)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const field = (name: string) => host.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[name="${name}"]`)
async function change(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(() => {
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function click(text: string) {
  const button = [...host.querySelectorAll('button')].find(element => element.textContent?.trim() === text)
  expect(button, `Schaltfläche ${text} fehlt`).toBeDefined()
  await act(() => button!.click())
}
/** Text plus label-like attributes of the whole screen. */
function screenText(): string {
  const attrs = [...host.querySelectorAll('[aria-label],[placeholder],[title]')]
    .flatMap(element => ['aria-label', 'placeholder', 'title'].map(name => element.getAttribute(name) ?? ''))
  return `${host.textContent} ${attrs.join(' ')}`
}
async function fillAndSubmit() {
  const values: Record<string, string> = {
    child_first_name: 'Mira', child_last_name: 'Beispiel', child_birth_date: '01.02.1990',
    parent_email: 'mira@example.test', parent_phone: '0123 456', emergency_phone: '0123 789', allergies: 'Pollen',
    parent_street: 'Musterweg 1', parent_postal_code: '34117', parent_city: 'Kassel',
  }
  for (const [name, value] of Object.entries(values)) {
    const element = field(name)
    if (element) await change(element as HTMLInputElement, value)
  }
  await act(() => host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach(input => { if (!input.checked) input.click() }))
  await act(() => host.querySelectorAll<HTMLInputElement>('input[type="radio"][value="ueberweisung"]').forEach(input => input.click()))
  expect(screenText()).not.toMatch(KIND)
  await act(() => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
}

it('Camp: Übersicht, Campseite, Formular und Bestätigung ohne „Kind“ und ohne Elternteil', async () => {
  await act(() => root.render(<ParentFlow org={org} camps={[camp]} />))
  expect(screenText()).not.toMatch(KIND)
  await act(() => host.querySelector<HTMLButtonElement>('button.camp')!.click())
  expect(screenText()).not.toMatch(KIND)
  await click('Jetzt anmelden')
  expect(field('parent_name')).toBeNull()
  await fillAndSubmit()
  expect(submitRegistration).toHaveBeenCalledWith('testcoach', 'bootcamp', expect.objectContaining({
    parent_first_name: 'Mira', parent_last_name: 'Beispiel', child_first_name: 'Mira', child_last_name: 'Beispiel',
  }))
  expect(host.querySelector('#s-done')).not.toBeNull()
  expect(screenText()).not.toMatch(KIND)
  expect(host.textContent).toContain('Sie sind angemeldet')
  expect(host.textContent).not.toContain('Weiteres')
  const share = host.querySelector<HTMLAnchorElement>('a[href^="https://wa.me/"]')
  if (share) expect(decodeURIComponent(share.href)).not.toMatch(KIND)
})

it('Camp ausgebucht: Wartelisten-Seite und Bestätigung ohne „Kind“', async () => {
  const full = { ...camp, is_full: true, spots_remaining: 0, waitlist_count: 1 }
  vi.mocked(submitRegistration).mockResolvedValue({ ok: true, data: { ...result, status: 'waitlist', payment_status: 'none' } })
  await act(() => root.render(<ParentFlow org={org} camps={[full]} initialCampSlug="bootcamp" />))
  expect(host.querySelector('#s-wait')).not.toBeNull()
  expect(screenText()).not.toMatch(KIND)
  await click('Auf die Warteliste setzen')
  await fillAndSubmit()
  expect(screenText()).not.toMatch(KIND)
  expect(host.textContent).toContain('Sie stehen auf der Warteliste')
})

it('Training: Formular wird im Modus self gezeigt, Bestätigung spricht die Person an', async () => {
  await act(() => root.render(<TrainingOfferFlow org={org} initialOffer={offer} />))
  await act(() => host.querySelector<HTMLButtonElement>('button.tr-session')!.click())
  expect(field('parent_name')).toBeNull()
  expect(host.querySelector('h2')?.textContent ?? '').not.toMatch(KIND)
  await fillAndSubmit()
  expect(submitRegistration).toHaveBeenCalledWith('testcoach', 's1', expect.objectContaining({ parent_first_name: 'Mira', parent_last_name: 'Beispiel' }))
  expect(host.querySelector('#s-done')).not.toBeNull()
  expect(screenText()).not.toMatch(KIND)
  expect(host.textContent).toContain('Sie sind gebucht')
})

it('Bestätigung Training und Überweisungsdaten: Eltern-Modus unverändert, Modus self ohne „Kind“', () => {
  const props = {
    offer: { title: 'Krafttraining', location: null }, session: { local_date: '2027-07-01', local_time: '18:00' },
    result, childName: 'Mira', parentEmail: 'mira@example.test', paymentMethod: 'ueberweisung' as const, onBookAnother: vi.fn(),
  }
  const guardian = renderToStaticMarkup(<TrainingDoneScreen org={{ ...org, participant_mode: undefined }} {...props} />)
  expect(guardian).toContain('Mira ist gebucht')
  expect(guardian).toContain('<dt>Kind</dt>')
  expect(guardian).toContain('Ihrem Kind zu')
  const self = renderToStaticMarkup(<TrainingDoneScreen org={org} {...props} />)
  expect(self).not.toMatch(KIND)
  expect(self).toContain('<dt>Name</dt>')
  const transfer = { payTo: 'Testcoach', iban: 'DE89370400440532013000', amountText: '60 €', paymentReference: 'CP-1' }
  expect(renderToStaticMarkup(<TransferDetails {...transfer} />)).toContain('Ihrem Kind zu')
  expect(renderToStaticMarkup(<TransferDetails {...transfer} participantMode="self" />)).not.toMatch(KIND)
})

it('Fehlertexte bei Doppelbuchung und 422: Eltern-Modus unverändert, Modus self ohne „Kind“', () => {
  expect(submitErrorMessage(409, 'Testcoach')).toContain('Für dieses Kind')
  expect(submitErrorMessage(409, 'Testcoach', 'self')).not.toMatch(KIND)
  expect(trainingSubmitErrorMessage(409, 'duplicate')).toContain('Für dieses Kind')
  expect(trainingSubmitErrorMessage(409, 'duplicate', 'self')).not.toMatch(KIND)
  expect(trainingSubmitErrorMessage(422)).toContain('Ihres Kindes')
  expect(trainingSubmitErrorMessage(422, undefined, 'self')).not.toMatch(KIND)
})
