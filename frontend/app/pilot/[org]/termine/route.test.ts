import { NextRequest } from 'next/server'
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('../../../lib/saasApi', () => ({
  fetchOrganization: vi.fn(),
  fetchTrainingOffers: vi.fn(),
  fetchTrainingOffer: vi.fn(),
}))

import { fetchOrganization, fetchTrainingOffer, fetchTrainingOffers } from '../../../lib/saasApi'
import { GET } from './route'

const org = { slug: 'pt', name: 'PT Demo', modules: ['camps', 'trainings'] }
const detail = {
  slug: 'a', title: 'PT a', kind: 'einzel', description: null, duration_minutes: 60, location: 'Studio',
  price_member_cents: 6900, price_nonmember_cents: 6900,
  sessions: [{ slug: 's1', starts_at: '', ends_at: '', local_date: '2026-12-07', local_time: '18:00', capacity: 1, free_spots: 1, price_member_cents: 6900, price_nonmember_cents: 6900, age_min: 18, age_max: 99 }],
}
const call = (slug = 'pt') => GET(new NextRequest(`https://cp.example/pilot/${slug}/termine`), { params: Promise.resolve({ org: slug }) })

beforeEach(() => {
  vi.mocked(fetchOrganization).mockResolvedValue(org as never)
  vi.mocked(fetchTrainingOffers).mockResolvedValue([{ slug: 'a' }] as never)
  vi.mocked(fetchTrainingOffer).mockResolvedValue(detail as never)
})

it('returns the public feed with absolute booking links and open CORS', async () => {
  const res = await call()
  expect(res.status).toBe(200)
  expect(res.headers.get('access-control-allow-origin')).toBe('*')
  const body = await res.json()
  expect(body.offers[0].sessions[0].url).toBe('https://cp.example/pilot/pt/training/a?termin=s1')
})

it('is 404 for unknown providers and providers without the trainings module', async () => {
  vi.mocked(fetchOrganization).mockResolvedValueOnce(null)
  expect((await call('x')).status).toBe(404)
  vi.mocked(fetchOrganization).mockResolvedValueOnce({ ...org, modules: ['camps'] } as never)
  expect((await call()).status).toBe(404)
})

it('is 502 without caching when the API fails', async () => {
  vi.mocked(fetchTrainingOffers).mockRejectedValueOnce(new Error('down'))
  const res = await call()
  expect(res.status).toBe(502)
  expect(res.headers.get('cache-control')).toBe('no-store')
})

it('skips an offer whose details fail instead of failing the whole feed', async () => {
  vi.mocked(fetchTrainingOffers).mockResolvedValueOnce([{ slug: 'a' }, { slug: 'kaputt' }] as never)
  vi.mocked(fetchTrainingOffer).mockImplementation(async (_org, slug) => {
    if (slug === 'kaputt') throw new Error('500')
    return detail as never
  })
  const res = await call()
  expect(res.status).toBe(200)
  expect((await res.json()).offers).toHaveLength(1)
})
