import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { CampPublic, OrganizationPublic } from '../../lib/saasApi'
import ParentFlow from './ParentFlow'
import { clubDescription, clubMetadata } from './socialMetadata'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('./motion', () => ({ useParentFlowMotion: () => {} }))

const org: OrganizationPublic = {
  slug: 'pt-demo', name: 'PT Demo', legal_name: null, legal_address: null,
  contact_person_name: null, contact_email: 'pt@example.com', contact_phone: null,
  logo_url: null, primary_color: '#cc0000', theme: 'tradition', iban: null,
  intro_heading: 'Stärker werden', intro_text: 'Personal Training.',
  hero_image_url: null, trainer_image_url: null, trainer_text: null, terms_text: null,
  participant_mode: 'self',
} as OrganizationPublic

const offer = {
  slug: 'pt-1', title: 'Personal Training 1:1', kind: 'einzel', description: '', duration_minutes: 60,
  location: 'Studio', price_member_cents: 6900, price_nonmember_cents: 6900, category: 'athletik',
  from_price_member_cents: 6900, from_price_nonmember_cents: 6900,
}

const camp = {
  slug: 'c1', title: 'Sommercamp', start_date: '2099-07-01', end_date: '2099-07-05', age_min: 6, age_max: 12,
  capacity: 20, price_cents: 9900, currency: 'EUR', is_full: false, registration_open: true, location: 'Platz',
} as unknown as CampPublic

it.each(['tradition', 'akademie', 'kompakt'] as const)('%s: provider with trainings only shows trainings instead of an empty camp list', theme => {
  const html = renderToStaticMarkup(<ParentFlow org={{ ...org, theme }} camps={[]} trainings={[offer] as never} />)
  expect(html).toContain('id="s-trainings"')
  expect(html).toContain('Personal Training 1:1')
  expect(html).not.toContain('id="s-camps"')
  expect(html).not.toContain('Aktuell keine Camps')
  expect(html).not.toContain('Camps ansehen')
  expect(html).not.toContain('Platz sichern')
  expect(html).not.toContain('Camp-Team')
  expect(html).not.toContain('Fragen zum Camp')
  expect(html).toMatch(/class="sticky-cta-btn"[^>]*>Termin buchen</)
  expect(html).toMatch(/(nav-cta|nav-cta-brand)"[^>]*>Termin buchen</)
  expect(html).toContain('Angebot wählen')
  expect(html).toMatch(/id="s-trainings" tabindex="-1"/i)
  expect(html).not.toContain('Die Anmeldung dauert')
})

it('provider with camps keeps the camp page unchanged', () => {
  const html = renderToStaticMarkup(<ParentFlow org={{ ...org, participant_mode: 'guardian' } as OrganizationPublic} camps={[camp]} trainings={[offer] as never} />)
  expect(html).toContain('id="s-camps"')
  expect(html).toContain('Camp-Team')
  expect(html).toContain('Platz wählen')
})

it('provider with only past camps and trainings keeps the camp archive', () => {
  const past = { ...camp, slug: 'old', start_date: '2020-07-01', end_date: '2020-07-05' } as CampPublic
  const html = renderToStaticMarkup(<ParentFlow org={org} camps={[]} pastCamps={[past]} trainings={[offer] as never} />)
  expect(html).toContain('id="s-camps"')
  expect(html).toContain('Vergangene Camps')
})

it('trainings-only page without intro text does not mention camps in the hero', () => {
  const html = renderToStaticMarkup(<ParentFlow org={{ ...org, intro_text: null } as OrganizationPublic} camps={[]} trainings={[offer] as never} />)
  expect(html).toContain('Alle Trainingsangebote auf einen Blick')
  expect(html).not.toContain('Alle Camps auf einen Blick')
})

it('provider without camps and without trainings still shows the empty camp state', () => {
  const html = renderToStaticMarkup(<ParentFlow org={org} camps={[]} trainings={[]} />)
  expect(html).toContain('Aktuell keine Camps')
})

it('self-booking provider gets a training title instead of "Fußballcamps"', () => {
  const meta = clubMetadata({ ...org, intro_text: null } as OrganizationPublic, new URL('https://example.com'))
  expect(String(meta.title)).toBe('Training – PT Demo | Buchung')
  expect(clubDescription({ ...org, intro_text: null } as OrganizationPublic)).toBe('Training buchen bei PT Demo')
})

it('guardian clubs keep the camp title', () => {
  const meta = clubMetadata({ ...org, participant_mode: 'guardian' } as OrganizationPublic, new URL('https://example.com'))
  expect(String(meta.title)).toBe('Fußballcamps – PT Demo | Anmeldung')
})
