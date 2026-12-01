import { expect, it } from 'vitest'
import { buildTrainingFeed } from './trainingFeed'
import type { TrainingOfferDetail } from './saasApi'

const session = (slug: string, date: string, free = 1) => ({
  slug, starts_at: '', ends_at: '', local_date: date, local_time: '18:00', capacity: 1, free_spots: free,
  price_member_cents: 6900, price_nonmember_cents: 6900, age_min: 18, age_max: 99,
})

const offer = (slug: string, sessions: ReturnType<typeof session>[]): TrainingOfferDetail => ({
  slug, title: `PT ${slug}`, kind: 'einzel', description: 'Beschreibung', duration_minutes: 60, location: 'Studio',
  price_member_cents: 6900, price_nonmember_cents: 6900, category: 'athletik', sessions,
})

const origin = 'https://campspilot.example'

it('lists offers with bookable sessions and direct booking links', () => {
  const feed = buildTrainingFeed({ slug: 'pt', name: 'PT Demo' }, [
    offer('a', [session('s1', '2026-12-07'), session('s2', '2026-12-14', 0), session('s3', '2026-12-21')]),
  ], origin)
  expect(feed.provider).toEqual({ name: 'PT Demo', url: `${origin}/pilot/pt` })
  expect(feed.offers).toHaveLength(1)
  const [o] = feed.offers
  expect(o.title).toBe('PT a')
  expect(o.kind).toBe('einzel')
  expect(o.price).toBe('69 €')
  expect(o.url).toBe(`${origin}/pilot/pt/training/a`)
  // Full sessions are not offered as a direct link.
  expect(o.sessions.map(s => s.url)).toEqual([
    `${origin}/pilot/pt/training/a?termin=s1`,
    `${origin}/pilot/pt/training/a?termin=s3`,
  ])
  expect(o.sessions[0].label).toBe('Mo., 7. Dez. 2026, 18:00 Uhr')
})

it('caps the sessions per offer and skips offers without a free session', () => {
  const many = Array.from({ length: 9 }, (_, i) => session(`s${i}`, `2027-01-${String(i + 1).padStart(2, '0')}`))
  const feed = buildTrainingFeed({ slug: 'pt', name: 'PT Demo' }, [offer('a', many), offer('b', [session('x', '2026-12-08', 0)])], origin)
  expect(feed.offers.map(o => o.title)).toEqual(['PT a'])
  expect(feed.offers[0].sessions).toHaveLength(6)
  expect(feed.offers[0].more_sessions).toBe(3)
})

it('encodes slugs in the links', () => {
  const feed = buildTrainingFeed({ slug: 'p t', name: 'X' }, [offer('a/b', [session('s 1', '2026-12-07')])], origin)
  expect(feed.offers[0].sessions[0].url).toBe(`${origin}/pilot/p%20t/training/a%2Fb?termin=s%201`)
})
