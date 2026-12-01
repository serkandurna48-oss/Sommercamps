/**
 * Direktlink aus der eigenen Website eines Anbieters: ?termin=<slug> öffnet
 * sofort das Buchungsformular; die Kopfzeile führt zurück zur Website.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { OrganizationPublic, TrainingOfferDetail } from '../../../lib/saasApi'

vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('notFound') }, useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('../GrainOverlay', () => ({ default: () => null }))
vi.mock('../publicFonts', () => ({ publicFontClassName: () => '' }))
vi.mock('../../AnalyticsConsent', () => ({ default: () => null }))
vi.mock('../publicData', () => ({
  getPublicOrganization: vi.fn(),
  getPublicTrainingOffers: vi.fn(),
  getPublicTrainingOffer: vi.fn(),
}))

import { getPublicOrganization, getPublicTrainingOffer } from '../publicData'
import TrainingOfferPage from './[offerSlug]/page'
import TrainingOfferFlow from './TrainingOfferFlow'

const org = {
  modules: ['camps', 'trainings'], participant_mode: 'self',
  slug: 'pt', name: 'PT Demo', legal_name: null, legal_address: null,
  contact_person_name: null, contact_email: 'pt@example.com', contact_phone: null,
  logo_url: null, primary_color: null, theme: 'akademie', iban: null,
  intro_heading: null, intro_text: null, hero_image_url: null,
  trainer_image_url: null, trainer_text: null, terms_text: null,
  website_url: 'https://coach.example/knallgas',
} as OrganizationPublic

const s = (slug: string, free: number) => ({
  slug, starts_at: '', ends_at: '', local_date: '2026-12-07', local_time: '18:00', capacity: 1, free_spots: free,
  price_member_cents: 6900, price_nonmember_cents: 6900, age_min: 18, age_max: 99,
})
const offer: TrainingOfferDetail = {
  slug: 'pt-1', title: 'Personal Training', kind: 'einzel', description: null, duration_minutes: 60, location: 'Studio',
  price_member_cents: 6900, price_nonmember_cents: 6900, sessions: [s('frei', 1), s('voll', 0)],
}

beforeEach(() => {
  vi.mocked(getPublicOrganization).mockReset().mockResolvedValue(org)
  vi.mocked(getPublicTrainingOffer).mockReset().mockResolvedValue(offer)
})

it('opens the booking form directly for a free session from the link', () => {
  const html = renderToStaticMarkup(<TrainingOfferFlow org={org} initialOffer={offer} initialSessionSlug="frei" />)
  expect(html).toContain('Verbindlich buchen')
  expect(html).not.toContain('Termin wählen')
})

it('falls back to the date list with a notice for a full or unknown session', () => {
  for (const slug of ['voll', 'gibt-es-nicht']) {
    const html = renderToStaticMarkup(<TrainingOfferFlow org={org} initialOffer={offer} initialSessionSlug={slug} />)
    expect(html).toContain('Termin wählen')
    expect(html).toContain('Dieser Termin ist nicht mehr buchbar')
  }
})

it('the offer page passes ?termin= through and the header leads back to the own website', async () => {
  const html = renderToStaticMarkup(await TrainingOfferPage({
    params: Promise.resolve({ org: 'pt', offerSlug: 'pt-1' }),
    searchParams: Promise.resolve({ termin: 'frei' }),
  }))
  expect(html).toContain('Verbindlich buchen')
  expect(html).toContain('href="https://coach.example/knallgas"')
  expect(html).toContain('Zur Website')
  expect(html).not.toContain('Zur Übersicht')
})

it('without own website the header keeps "Zur Übersicht"', async () => {
  vi.mocked(getPublicOrganization).mockResolvedValueOnce({ ...org, website_url: null })
  const html = renderToStaticMarkup(await TrainingOfferPage({ params: Promise.resolve({ org: 'pt', offerSlug: 'pt-1' }) }))
  expect(html).toContain('Zur Übersicht')
  expect(html).toContain('href="/pilot/pt"')
})

it('clubs (parents book) keep "Zur Übersicht" even with an own website', async () => {
  vi.mocked(getPublicOrganization).mockResolvedValueOnce({ ...org, participant_mode: 'guardian' } as OrganizationPublic)
  const html = renderToStaticMarkup(await TrainingOfferPage({ params: Promise.resolve({ org: 'pt', offerSlug: 'pt-1' }) }))
  expect(html).toContain('Zur Übersicht')
  expect(html).not.toContain('Zur Website</a></nav>')
})
