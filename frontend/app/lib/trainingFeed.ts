import type { TrainingOfferDetail } from './saasApi'
import { formatSessionDateTime, sessionAvailability, uniformSessionPriceText, memberPriceText } from './trainingFormat'

/**
 * Public training feed of one provider, for the provider's own website.
 *
 * A provider's own site (e.g. /knallgas, later a custom domain) shows the
 * bookable dates in its own design and links each date straight into the
 * CampsPilot booking form (`?termin=<session slug>`), so customers never see
 * a second landing page. Only public data: titles, places, prices, dates and
 * free spots, nothing about bookings or people.
 */
export const FEED_SESSIONS_PER_OFFER = 6

export interface TrainingFeedSession {
  label: string
  spots: string
  url: string
}

export interface TrainingFeedOffer {
  title: string
  kind: 'einzel' | 'gruppe'
  description: string | null
  location: string | null
  duration_minutes: number
  price: string | null
  url: string
  sessions: TrainingFeedSession[]
  more_sessions: number
}

export interface TrainingFeed {
  provider: { name: string; url: string }
  offers: TrainingFeedOffer[]
}

export function buildTrainingFeed(
  org: { slug: string; name: string },
  offers: TrainingOfferDetail[],
  origin: string,
): TrainingFeed {
  const base = `${origin}/pilot/${encodeURIComponent(org.slug)}`
  const feedOffers: TrainingFeedOffer[] = []
  for (const offer of offers) {
    const bookable = offer.sessions.filter(session => sessionAvailability(session).bookable)
    if (bookable.length === 0) continue
    const offerUrl = `${base}/training/${encodeURIComponent(offer.slug)}`
    const first = bookable[0]
    feedOffers.push({
      title: offer.title,
      kind: offer.kind,
      description: offer.description,
      location: offer.location,
      duration_minutes: offer.duration_minutes,
      price: uniformSessionPriceText(bookable) ?? `ab ${memberPriceText(first.price_member_cents, first.price_nonmember_cents)}`,
      url: offerUrl,
      sessions: bookable.slice(0, FEED_SESSIONS_PER_OFFER).map(session => ({
        label: formatSessionDateTime(session.local_date, session.local_time),
        spots: sessionAvailability(session).label,
        url: `${offerUrl}?termin=${encodeURIComponent(session.slug)}`,
      })),
      more_sessions: Math.max(0, bookable.length - FEED_SESSIONS_PER_OFFER),
    })
  }
  return { provider: { name: org.name, url: base }, offers: feedOffers }
}
