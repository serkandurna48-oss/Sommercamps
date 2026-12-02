/**
 * Hinweis „Nur für Mitglieder“: je Verein in clubAssets.ts hinterlegt, sichtbar auf der
 * Trainingskarte der Vereinsseite. Nur ein Hinweis, die Buchung wird nicht gesperrt.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import {
  fetchCamps, fetchOrganization, fetchTrainingOffers,
  type OrganizationPublic, type TrainingOfferListItem,
} from '../../lib/saasApi'
import { isMembersOnlyOffer } from './clubAssets'
import PilotOrgPage from './page'

vi.mock('./motion', () => ({ useParentFlowMotion: () => {} }))
vi.mock('./GrainOverlay', () => ({ default: () => null }))
vi.mock('./publicFonts', () => ({ publicFontClassName: (theme: string) => `font-${theme}` }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  notFound: () => { throw new Error('NEXT_NOT_FOUND') },
}))
vi.mock('../../lib/saasApi', async (original) => ({
  ...await original<typeof import('../../lib/saasApi')>(),
  fetchOrganization: vi.fn(), fetchCamps: vi.fn(), fetchTrainingOffers: vi.fn(),
}))

const org: OrganizationPublic = {
  modules: ['camps', 'trainings', 'members'],
  slug: 'jk-academy-demo', name: 'JK Demo', theme: 'akademie', primary_color: '#e1b650',
  logo_url: '/test-logo.svg', contact_email: 'kontakt@example.org', contact_phone: null,
  legal_name: null, legal_address: null, contact_person_name: null, intro_heading: null,
  intro_text: null, hero_image_url: null, trainer_image_url: null, trainer_text: null,
  terms_text: null, iban: null,
}
const einzel: TrainingOfferListItem = {
  slug: 'fussball-einzeltraining', title: 'Fußball-Einzeltraining', kind: 'einzel', description: null,
  duration_minutes: 60, location: null, price_member_cents: 10000, price_nonmember_cents: 10000,
  from_price_member_cents: null, from_price_nonmember_cents: null,
}
const gruppe: TrainingOfferListItem = { ...einzel, slug: 'individualtraining', title: 'Individualtraining', kind: 'gruppe' }
const TAG = 'data-testid="offer-members-only"'

const render = async (current: OrganizationPublic) => {
  vi.mocked(fetchOrganization).mockResolvedValue(current)
  return renderToStaticMarkup(await PilotOrgPage({ params: Promise.resolve({ org: current.slug }) }))
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(fetchCamps).mockResolvedValue([])
  vi.mocked(fetchTrainingOffers).mockResolvedValue([einzel, gruppe])
})

it('kennt die Mitglieder-Angebote nur für die hinterlegten Vereine und Angebote', () => {
  expect(isMembersOnlyOffer('jk-performance-academy', 'fussball-einzeltraining')).toBe(true)
  expect(isMembersOnlyOffer('jk-academy-demo', 'fussball-einzeltraining')).toBe(true)
  expect(isMembersOnlyOffer('jk-performance-academy', 'individualtraining')).toBe(false)
  expect(isMembersOnlyOffer('ksv-baunatal', 'fussball-einzeltraining')).toBe(false)
  expect(isMembersOnlyOffer('unbekannt', 'fussball-einzeltraining')).toBe(false)
  expect(isMembersOnlyOffer('jk-performance-academy', 'Fussball-Einzeltraining')).toBe(false)
})

it('zeigt den Hinweis nur an der hinterlegten Trainingskarte', async () => {
  const html = await render(org)
  expect(html.match(new RegExp(TAG, 'g'))).toHaveLength(1)
  expect(html).toContain('Nur für Mitglieder')
  const card = html.slice(html.indexOf('/training/fussball-einzeltraining'), html.indexOf('/training/individualtraining'))
  expect(card).toContain(TAG)
  expect(card).toContain('ab 100 €')
})

it('reicht die Kontaktadresse des Vereins an die Video-Kachel durch', async () => {
  const html = await render(org)
  expect(html).toContain(`href="mailto:kontakt@example.org?subject=${encodeURIComponent('Videobereich: bitte vormerken')}"`)
  expect(html).toContain('Vormerken lassen')
})

it('zeigt bei anderen Vereinen keinen Hinweis, auch bei gleichem Angebotsnamen', async () => {
  const html = await render({ ...org, slug: 'testverein', name: 'Testverein' })
  expect(html).toContain('/training/fussball-einzeltraining')
  expect(html).not.toContain(TAG)
  expect(html).not.toContain('Nur für Mitglieder')
})
