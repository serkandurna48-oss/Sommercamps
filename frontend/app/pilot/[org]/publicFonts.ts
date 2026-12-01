/**
 * Schriften für den öffentlichen Eltern-Flow — Ticket §4.
 *
 * next/font/local mit Dateien im Repo (app/fonts, SIL OFL): next/font/google ließ am
 * 01.12.2026 mehrere Vercel-Builds scheitern, weil der Download bei Google abbrach. Dieselben
 * Variable Fonts mit denselben Achsen; weiterhin kein Request des Eltern-Browsers an Google.
 *
 * "Nur laden, was das aktive Theme braucht": jedes Theme bekommt sein eigenes next/font-Objekt;
 * (org-admin: server-rendertes) publicTheme wendet serverseitig nur die className/Variable des
 * tatsächlichen org.theme an — die anderen beiden werden für diese Anfrage nie referenziert.
 */
import localFont from 'next/font/local'

// tradition: Anzeigeschrift Fraunces (opsz, wght), Bedienschrift Archivo (wdth, wght)
export const fraunces = localFont({
  src: '../../fonts/fraunces-variable.woff2',
  variable: '--font-cp-public-display',
  weight: '100 900',
  display: 'swap',
})

export const archivoTradition = localFont({
  src: '../../fonts/archivo-variable.woff2',
  // Width axis (wdth 62–125) for font-stretch in the CSS.
  declarations: [{ prop: 'font-stretch', value: '62% 125%' }],
  variable: '--font-cp-public-ui',
  weight: '100 900',
  display: 'swap',
})

// akademie: eine variable Familie (Archivo) trägt Anzeige- und Bedienschrift.
export const archivoAkademie = localFont({
  src: '../../fonts/archivo-variable.woff2',
  // Width axis (wdth 62–125) for font-stretch in the CSS.
  declarations: [{ prop: 'font-stretch', value: '62% 125%' }],
  variable: '--font-cp-public-akademie',
  weight: '100 900',
  display: 'swap',
})

// kompakt: eine Familie (Space Grotesk) für Anzeige und Bedienung.
export const spaceGrotesk = localFont({
  src: '../../fonts/space-grotesk-variable.woff2',
  variable: '--font-cp-public-kompakt',
  weight: '300 700',
  display: 'swap',
})

export type PublicTheme = 'tradition' | 'akademie' | 'kompakt'

/** Nur die für das aktive Theme nötigen CSS-Variablen-Klassen — nie alle drei gleichzeitig. */
export function publicFontClassName(theme: PublicTheme): string {
  switch (theme) {
    case 'tradition':
      return `${fraunces.variable} ${archivoTradition.variable}`
    case 'akademie':
      return archivoAkademie.variable
    case 'kompakt':
      return spaceGrotesk.variable
  }
}
