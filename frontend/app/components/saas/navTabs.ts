import { de } from '../../lib/i18n/de'
import { ALL_MODULES, type OrgModule } from '../../lib/orgModules'

/**
 * Icon kommt als Name (String), nicht als Komponentenreferenz: die
 * Navigationsdaten werden serverseitig gebaut und in Client-Module
 * gereicht; Funktionen lassen sich nicht über die Server/Client-Grenze
 * serialisieren, Strings schon.
 */
export type NavIconName =
  | 'board' | 'coin' | 'hourglass' | 'flag' | 'gear' | 'jersey'
  | 'tent' | 'whistle' | 'inbox' | 'people' | 'help'

export interface TabItem {
  label: string
  href: string
  icon?: NavIconName
}

export interface NavGroup {
  /** Gruppen ohne id/Überschrift sind einzelne Einträge auf oberster Ebene. */
  id?: string
  label?: string
  items: TabItem[]
}

/** Seitenleiste des Verwaltungsbereichs (Launch-UX-Brief): Übersicht,
 * Angebote, Teilnehmer, Zahlungen, Aufgaben. Einstellungen/Hilfe stehen
 * unten in {@link adminNavFooter}. */
export function adminNav(orgSlug: string, modules: readonly OrgModule[] = ALL_MODULES, trainer = false): NavGroup[] {
  const base = `/pilot/${orgSlug}`
  const on = (module: OrgModule) => modules.includes(module)
  // Personal trainers (participants book themselves) sell trainings, not camps:
  // no camp entry, and their participants are customers and athletes.
  // Their bookings live with each training offer; the camp registration list and camp waitlist stay hidden.
  const t = trainer ? { group: 'Kunden', players: 'Athleten' } : { group: 'Teilnehmer', players: 'Spieler' }
  const groups: NavGroup[] = [
    { items: [{ label: 'Übersicht', href: `${base}/dashboard`, icon: 'board' }] },
    {
      id: 'angebote',
      label: 'Angebote',
      items: [
        ...(trainer ? [] : [{ label: 'Camps', href: `${base}/camps`, icon: 'tent' } as TabItem]),
        ...(on('trainings') ? [{ label: 'Trainings', href: `${base}/trainings`, icon: 'whistle' } as TabItem] : []),
      ],
    },
    {
      id: 'teilnehmer',
      label: t.group,
      items: [
        ...(trainer ? [] : [
          { label: 'Anmeldungen', href: `${base}/anmeldungen`, icon: 'inbox' } as TabItem,
          { label: de.command.waitlist, href: `${base}/warteliste`, icon: 'hourglass' } as TabItem,
        ]),
        ...(on('players') ? [{ label: t.players, href: `${base}/spieler`, icon: 'jersey' } as TabItem] : []),
        ...(on('members') ? [{ label: 'Mitglieder', href: `${base}/mitglieder`, icon: 'people' } as TabItem] : []),
      ],
    },
    {
      items: [
        { label: de.command.payments, href: `${base}/zahlungen`, icon: 'coin' },
        { label: de.command.tasks, href: `${base}/aufgaben`, icon: 'flag' },
      ],
    },
  ]
  return groups
}

export function adminNavFooter(orgSlug: string): TabItem[] {
  return [
    { label: 'Einstellungen', href: `/pilot/${orgSlug}/konfiguration`, icon: 'gear' },
    { label: 'Hilfe', href: `/pilot/${orgSlug}/hilfe`, icon: 'help' },
  ]
}

/** Alle Ziele der Seitenleiste in Reihenfolge (für Aktiv-Markierung und Tests). */
export function adminNavItems(orgSlug: string, modules: readonly OrgModule[] = ALL_MODULES, trainer = false): TabItem[] {
  return [...adminNav(orgSlug, modules, trainer).flatMap(group => group.items), ...adminNavFooter(orgSlug)]
}

/** Camp-Ebene: kompakte Reiterzeile im Seitenkopf jeder Camp-Seite. */
export function campTabs(orgSlug: string, campSlug: string): TabItem[] {
  const base = `/pilot/${orgSlug}/camps/${campSlug}`
  return [
    { label: de.command.participants, href: base, icon: 'jersey' },
    { label: de.command.payments, href: `${base}/zahlungen`, icon: 'coin' },
    { label: de.command.waitlist, href: `${base}/warteliste`, icon: 'hourglass' },
    { label: de.command.tasks, href: `${base}/aufgaben`, icon: 'flag' },
    { label: 'Einstellungen', href: `${base}/konfiguration`, icon: 'gear' },
  ]
}

/**
 * Aktiver Eintrag = das Ziel, dessen href das längste segmentweise Präfix
 * des aktuellen Pfads ist; Unterseiten (/trainings/[id], /spieler/[id],
 * /camps/[slug]/…) markieren so ihren Bereich.
 */
export function activeTabHref(pathname: string, hrefs: string[]): string | undefined {
  let best: string | undefined
  for (const href of hrefs) {
    const matches = pathname === href || pathname.startsWith(href.endsWith('/') ? href : `${href}/`)
    if (matches && (!best || href.length > best.length)) best = href
  }
  return best
}
