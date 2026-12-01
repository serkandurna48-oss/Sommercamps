// @vitest-environment jsdom
/** Personaltrainer: Freigabe ohne Camp, Fehlerzustände der Übersicht, Seitenleiste mit Trainer-Kontext. */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { OrganizationAdmin } from '../../lib/saasAdminApi'

vi.mock('./shell/PageHeader', () => ({ default: () => null }))
vi.mock('./actions/wizardActions', () => ({ saveAuftrittAction: vi.fn(), saveRechtlichesAction: vi.fn() }))
vi.mock('./actions/configActions', () => ({ createCampAction: vi.fn(), updateCampConfigAction: vi.fn() }))
vi.mock('./state/reviewActions', () => ({ submitReviewAction: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => '/pilot/pt/trainings' }))
vi.mock('next/link', () => ({
  default: ({ children, prefetch, ...props }: { children: React.ReactNode; prefetch?: boolean; [k: string]: unknown }) => { void prefetch; return <a {...props}>{children}</a> },
  useLinkStatus: () => ({ pending: false }),
}))
vi.mock('next/image', () => ({ default: (props: { alt: string }) => <span data-img={props.alt} /> }))
vi.mock('./shell/logoutAction', () => ({ logoutAction: vi.fn() }))

const { default: EinrichtungScreen } = await import('./screens/EinrichtungScreen')
const { default: OrgDashboardScreen } = await import('./screens/OrgDashboardScreen')
const { default: AdminSidebar } = await import('./shell/AdminSidebar')
const { OrganizationProvider } = await import('./shell/OrganizationContext')

const org: OrganizationAdmin = {
  id: 'org', slug: 'pt', name: 'PT Demo', legal_name: null, legal_address: 'Musterstraße 1',
  contact_email: 'pt@example.test', contact_phone: null, contact_person_name: null,
  logo_url: null, primary_color: '#116644', plan_status: 'active', theme: 'default',
  iban: null, intro_heading: null, intro_text: null, hero_image_url: null,
  trainer_image_url: null, trainer_text: null, terms_text: 'Bedingungen', site_published: false,
  review_status: 'draft', review_note: null, participant_mode: 'self', modules: ['camps', 'trainings', 'players'],
}
const text = (el: React.ReactNode) => { const d = document.createElement('div'); d.innerHTML = renderToStaticMarkup(el); return d }

it('trainer can submit for review with an offer and without any camp', () => {
  const dom = text(<EinrichtungScreen orgSlug="pt" org={org} camps={[]} requestedStep={4} trainerOfferCount={1} />)
  expect(dom.textContent).toContain('Erstes Trainingsangebot')
  expect(dom.textContent).not.toContain('Erstes Camp')
  expect(dom.textContent).not.toContain('Zunächst alle Pflichtangaben ergänzen')
})

it('trainer without an offer is sent to create one, not to the camp step', () => {
  const dom = text(<EinrichtungScreen orgSlug="pt" org={org} camps={[]} requestedStep={4} trainerOfferCount={0} />)
  expect(dom.querySelector('a[href="/pilot/pt/trainings/new"]')).not.toBeNull()
  expect(dom.textContent).toContain('Zunächst alle Pflichtangaben ergänzen')
})

it('trainer wizard skips the camp step automatically', () => {
  const dom = text(<EinrichtungScreen orgSlug="pt" org={org} camps={[]} trainerOfferCount={0} />)
  expect(dom.textContent).toContain('Erstes Trainingsangebot')
})

it('dashboard: failed training data shows no launch steps, only the error', () => {
  const dom = text(<OrgDashboardScreen orgSlug="pt" org={{ ...org, site_published: true, review_status: 'approved' }} camps={[]} registrationsByCamp={[]}
    training={{ offers: [], upcoming: [], error: true }} trainingPayments={[]} trainingPaymentsError />)
  expect(dom.textContent).not.toContain('In 3 Schritten')
  expect(dom.textContent).toContain('Termine nicht geladen')
  expect(dom.textContent).toContain('Buchungen nicht geladen')
})

it('dashboard: a review in draft offers the trainer submit text', () => {
  const dom = text(<OrgDashboardScreen orgSlug="pt" org={org} camps={[]} registrationsByCamp={[]}
    training={{ offers: [{ id: 'o', slug: 'o', title: 'PT', kind: 'einzel', description: null, duration_minutes: 60, location: null, price_member_cents: 1, price_nonmember_cents: 1, status: 'draft', created_at: '', updated_at: '' }], upcoming: [], error: false }} trainingPayments={[]} />)
  expect(dom.textContent).toContain('Reich deine Angaben zur Prüfung ein')
  expect(dom.textContent).not.toContain('Verein')
})

it('sidebar: trainer context hides camps and shows athletes; without trainings module it stays a club menu', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  await act(() => root.render(<OrganizationProvider org={org}><AdminSidebar orgSlug="pt" orgName="PT" orgLogoUrl={null} modules={['camps', 'trainings', 'players']} /></OrganizationProvider>))
  const labels = () => [...host.querySelectorAll('nav[aria-label="Verwaltung"] a')].map(a => a.textContent?.trim())
  expect(labels()).toContain('Athleten')
  expect(labels()).not.toContain('Camps')
  expect(host.querySelector('a[aria-current="page"]')?.textContent).toContain('Trainings')
  await act(() => root.render(<OrganizationProvider org={{ ...org, modules: ['camps', 'players'] }}><AdminSidebar orgSlug="pt" orgName="PT" orgLogoUrl={null} modules={['camps', 'players']} /></OrganizationProvider>))
  expect(labels()).toContain('Camps')
  await act(() => root.unmount())
  host.remove()
})
