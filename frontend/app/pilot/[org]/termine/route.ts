import { NextRequest, NextResponse } from 'next/server'
import { hasModule } from '../../../lib/orgModules'
import { fetchOrganization, fetchTrainingOffer, fetchTrainingOffers } from '../../../lib/saasApi'
import { buildTrainingFeed } from '../../../lib/trainingFeed'

// Public data only; any site (a provider's own domain) may read it.
const HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300',
}

/** Bookable training dates of one provider as JSON, for the provider's own website. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ org: string }> }) {
  const { org: orgSlug } = await params
  try {
    const org = await fetchOrganization(orgSlug)
    if (!org || !hasModule(org, 'trainings')) {
      return NextResponse.json({ error: 'not_found' }, { status: 404, headers: HEADERS })
    }
    const list = await fetchTrainingOffers(orgSlug)
    // One broken offer must not hide all others: failed or vanished offers are skipped.
    const outcomes = await Promise.allSettled(list.map(offer => fetchTrainingOffer(orgSlug, offer.slug)))
    const details = outcomes.flatMap(outcome => outcome.status === 'fulfilled' && outcome.value ? [outcome.value] : [])
    return NextResponse.json(buildTrainingFeed(org, details, request.nextUrl.origin), { headers: HEADERS })
  } catch {
    return NextResponse.json({ error: 'unavailable' }, { status: 502, headers: { ...HEADERS, 'Cache-Control': 'no-store' } })
  }
}
