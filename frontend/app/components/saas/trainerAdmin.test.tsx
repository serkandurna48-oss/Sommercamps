// @vitest-environment jsdom
/**
 * Verwaltung für Personaltrainer (Teilnehmer buchen selbst): Begriffe und Inhalte
 * drehen sich um Trainingsangebote, Kunden und Athleten statt Camps und Spieler.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adminNav, adminNavItems } from './navTabs'
import { computeTrainerOnboardingSteps } from './onboardingSteps'
import OrgDashboardScreen from './screens/OrgDashboardScreen'
import PlayersScreen from './screens/PlayersScreen'
import { camps as fixtures, organization } from '../../dev/admin-vorschau/fixtures'
import type { OrganizationAdmin, TrainingOffer, TrainingSessionAdmin } from '../../lib/saasAdminApi'
import type { TrainingOverview } from './trainingAdminData'

vi.mock('next/navigation', () => ({ usePathname: () => '/pilot/pt/dashboard' }))
vi.mock('next/link', () => ({
  default: ({ children, href, prefetch, ...props }: { children: React.ReactNode; href: string; prefetch?: boolean }) => {
    void prefetch
    return <a href={href} {...props}>{children}</a>
  },
  useLinkStatus: () => ({ pending: false }),
}))
vi.mock('./shell/logoutAction', () => ({ logoutAction: vi.fn() }))

const trainerOrg: OrganizationAdmin = {
  ...organization, slug: 'pt', name: 'PT Demo', participant_mode: 'self',
  modules: ['camps', 'trainings', 'players'], terms_text: 'Absage bis 24 h vorher kostenlos.',
}
const offer = (status: TrainingOffer['status'] = 'published'): TrainingOffer => ({
  id: 'o1', slug: 'pt-1', title: 'Personal Training 1:1', kind: 'einzel', description: null, duration_minutes: 60,
  location: 'Studio', price_member_cents: 6900, price_nonmember_cents: 6900, status, category: 'athletik',
  created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z',
})
const session = (local_date: string, booked = 0): TrainingSessionAdmin => ({
  id: `s-${local_date}`, offer_id: 'o1', slug: `s-${local_date}`, status: 'published',
  starts_at: `${local_date}T17:00:00Z`, ends_at: `${local_date}T18:00:00Z`, local_date, local_time: '18:00',
  capacity: 1, booked_count: booked, free_spots: 1 - booked, price_member_cents: 6900, price_nonmember_cents: 6900,
  age_min: 18, age_max: 99, location: 'Studio',
})
const overview = (status: TrainingOffer['status'] = 'published'): TrainingOverview => ({
  offers: [offer(status)],
  upcoming: [{ offer: offer(status), session: session('2026-12-07', 1) }, { offer: offer(status), session: session('2026-12-08') }],
  error: false,
})

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-02T12:00:00Z')) })
afterEach(() => vi.useRealTimers())

const dashboard = (org: OrganizationAdmin, training = overview()) =>
  renderToStaticMarkup(<OrgDashboardScreen orgSlug="pt" org={org} camps={[{ ...fixtures[0], status: 'draft' }]} registrationsByCamp={[[]]} training={training} trainingPayments={[]} />)

describe('Navigation', () => {
  it('trainer: no camps, no camp registrations or waitlist; customers and athletes', () => {
    const groups = adminNav('pt', ['camps', 'trainings', 'players'], true)
    const labels = groups.flatMap(g => g.items.map(i => i.label))
    expect(labels).toContain('Trainings')
    expect(labels).toContain('Athleten')
    expect(labels).not.toContain('Camps')
    expect(labels).not.toContain('Anmeldungen')
    expect(labels).not.toContain('Spieler')
    expect(groups.map(g => g.label)).toContain('Kunden')
    expect(adminNavItems('pt', ['camps', 'trainings'], true).some(i => i.href.endsWith('/camps'))).toBe(false)
  })
  it('clubs keep their navigation', () => {
    const labels = adminNav('pt', ['camps', 'trainings', 'players']).flatMap(g => g.items.map(i => i.label))
    expect(labels).toEqual(expect.arrayContaining(['Camps', 'Trainings', 'Anmeldungen', 'Spieler']))
  })
})

describe('Einrichtung für Trainer', () => {
  it('counts offers instead of camps', () => {
    const served = { ...trainerOrg, site_published: true, review_status: 'approved' as const }
    expect(computeTrainerOnboardingSteps(trainerOrg, [])).toMatchObject({ step1Done: true, step2Done: false })
    expect(computeTrainerOnboardingSteps({ ...trainerOrg, terms_text: null }, [offer()]).step1Done).toBe(false)
    expect(computeTrainerOnboardingSteps(served, [offer('draft')]).step3Done).toBe(false)
  })
})

describe('Übersicht für Trainer', () => {
  it('shows trainer launch steps without camps while terms are missing', () => {
    const html = dashboard({ ...trainerOrg, terms_text: null }, overview('draft'))
    expect(html).toContain('In 3 Schritten zur Buchungsseite')
    expect(html).toContain('Deine Angaben vervollständigen')
    expect(html).toContain('Erstes Trainingsangebot anlegen')
    expect(html).toContain('href="/pilot/pt/konfiguration"')
    expect(html).not.toContain('Erstes Camp anlegen')
    expect(html).not.toContain('Vereinsangaben')
  })
  it('live page with missing terms: a clear hint instead of a field list', () => {
    const html = dashboard({ ...trainerOrg, terms_text: null, site_published: true, review_status: 'approved' })
    expect(html).not.toContain('In 3 Schritten')
    expect(html).toContain('Deine Teilnahmebedingungen fehlen')
  })
  it('KPIs and lists are about trainings, not camps', () => {
    const html = dashboard(trainerOrg)
    expect(html).toContain('Auslastung 7 Tage')
    expect(html).toContain('1/2')
    expect(html).toContain('Buchungen heute')
    expect(html).toContain('Termine 7 Tage')
    expect(html).toContain('Nächster Termin')
    expect(html).not.toContain('Belegte Plätze')
    expect(html).not.toContain('aktiven Camps')
    expect(html).not.toContain('Deine Camps')
    expect(html).not.toContain('Camp anlegen')
  })
  it('clubs keep the camp dashboard', () => {
    const html = dashboard({ ...trainerOrg, participant_mode: 'guardian' })
    expect(html).toContain('Belegte Plätze')
    expect(html).toContain('Deine Camps')
    expect(html).not.toContain('Auslastung 7 Tage')
  })
})

describe('Athleten', () => {
  it('trainer: athletes without the children hint', () => {
    const html = renderToStaticMarkup(<PlayersScreen orgSlug="pt" org={trainerOrg} players={[]} />)
    expect(html).toContain('Athleten')
    expect(html).not.toContain('Spieler')
    expect(html).not.toContain('Kindern')
  })
})
