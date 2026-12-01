import { loadOrgAdminData } from '../../../../components/saas/orgAdminData'
import EinrichtungScreen from '../../../../components/saas/screens/EinrichtungScreen'
import { loadTrainingOverview } from '../../../../components/saas/trainingAdminData'
import { participantModeOf } from '../../../../lib/participantMode'
import { hasModule } from '../../../../lib/orgModules'
import type { Metadata } from 'next'

export const metadata: Metadata = { title: 'Einrichtung' }

type Props = {
  params: Promise<{ org: string }>
  searchParams?: Promise<{ schritt?: string | string[] }>
}

export default async function EinrichtungPage({ params, searchParams }: Props) {
  const { org: orgSlug } = await params
  const query = await searchParams
  const schritt = typeof query?.schritt === 'string' ? parseInt(query.schritt, 10) : undefined

  const { org, camps } = await loadOrgAdminData(orgSlug)
  // Personal trainers launch with a training offer instead of a camp.
  const trainer = participantModeOf(org) === 'self' && hasModule(org, 'trainings')
  const trainerOfferCount = trainer ? (await loadTrainingOverview(orgSlug)).offers.length : undefined

  return (
    <EinrichtungScreen
      key={schritt ?? 'auto'}
      orgSlug={orgSlug}
      org={org}
      camps={camps}
      requestedStep={schritt}
      trainerOfferCount={trainerOfferCount}
    />
  )
}
