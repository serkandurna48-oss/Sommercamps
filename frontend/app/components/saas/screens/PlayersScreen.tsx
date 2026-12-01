import PageHeader from '../shell/PageHeader'
import { ADMIN_PAGE } from '../ui/pageLayout'
import PlayerList from '../player/PlayerList'
import { hasModule } from '../../../lib/orgModules'
import { participantModeOf } from '../../../lib/participantMode'
import type { OrganizationIdentityProps } from './types'
import type { PlayerSummary } from '../../../lib/saasAdminApi'

export default function PlayersScreen({ orgSlug, org, players }: OrganizationIdentityProps & { players: PlayerSummary[] }) {
  const withNotes = players.filter(player => player.note_count > 0).length
  // Personal trainers coach adults: athletes, no hint about children's data.
  const trainer = participantModeOf(org) === 'self'
  const noun = trainer ? 'Athleten' : 'Spieler'

  return (
    <>
      <PageHeader
        title={noun}
        subtitle={trainer
          ? 'Akte je Athlet: Trainingspläne, Ziele und Messwerte – nur für dich sichtbar. Enthält Gesundheitsangaben: bitte nicht weitergeben.'
          : 'Interne Trainingsdokumentation, Ziele und Messwerte – nur für dich sichtbar. Enthält Daten von Kindern: bitte nicht weitergeben.'}
        metrics={[{ label: noun, value: String(players.length) }, { label: 'Mit Notizen', value: String(withNotes) }]}
      />

      <main className={ADMIN_PAGE}>
        <h2 className="sr-only">{trainer ? 'Athletenakten' : 'Spielerakten'}</h2>
        <PlayerList orgSlug={orgSlug} players={players} showMembership={hasModule(org, 'members')} noun={noun} />
      </main>
    </>
  )
}
