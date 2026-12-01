// Richtung C "Hybrid Matchday" — one variable family (Archivo) carries the
// entire type scale in Abschnitt 3.2 of the CampsPilot design order. Scoped
// to the new org-admin screens only (via the className this exports, applied
// in (org-admin)/layout.tsx) — never touches the parent-facing /pilot/[org]
// flow, which keeps its own Oswald/Work Sans pairing (see pilot/layout.tsx).
import localFont from 'next/font/local'

// Fonts ship with the repo (app/fonts, SIL OFL): next/font/google failed builds on Vercel
// when the Google download broke (01.12.2026). Same files, same axes, no request to Google.
export const archivo = localFont({
  src: '../../fonts/archivo-variable.woff2',
  // Width axis (wdth 62–125) for font-stretch in the CSS.
  declarations: [{ prop: 'font-stretch', value: '62% 125%' }],
  variable: '--font-cp',
  weight: '100 900',
  display: 'swap',
})
