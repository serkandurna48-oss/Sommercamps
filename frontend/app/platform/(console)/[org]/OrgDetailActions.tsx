import { ButtonLink } from '../../../components/saas/ui/Button'
import { isPubliclyServed, type PublicReachOrg } from '../../../lib/publicReach'
import { safeWebsiteUrl } from '../../../lib/websiteUrl'

/** Direct actions on the console's organization page. "Website öffnen" appears
 * only when the provider has a valid own website (https only). */
export default function OrgDetailActions({ org }: { org: PublicReachOrg & { slug: string; website_url?: string | null } }) {
  const website = safeWebsiteUrl(org.website_url)
  return (
    <div className="flex flex-wrap gap-2">
      <ButtonLink href={`/pilot/${org.slug}/dashboard`} variant="primary">Vereinsverwaltung öffnen</ButtonLink>
      <ButtonLink href={`/pilot/${org.slug}/konfiguration`}>Bearbeiten</ButtonLink>
      <ButtonLink href={`/platform/${org.slug}/preview`}>Vorschau</ButtonLink>
      {isPubliclyServed(org) && <ButtonLink href={`/pilot/${org.slug}`}>Öffentliche Seite</ButtonLink>}
      {website && (
        <ButtonLink href={website} target="_blank" rel="noopener noreferrer">
          Website öffnen<span className="sr-only"> (neuer Tab)</span>
        </ButtonLink>
      )}
    </div>
  )
}
