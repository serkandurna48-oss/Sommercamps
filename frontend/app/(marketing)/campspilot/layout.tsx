import type { Metadata } from 'next'
import localFont from 'next/font/local'
import './marketing.css'
import './landing.css'

// Scoped to /campspilot only — the KSV/JK site keeps its Geist fonts and
// Tailwind utilities (app/layout.tsx). This nested layout adds Archivo and
// the marketing tokens without touching anything outside this route group.
// Fonts ship with the repo (app/fonts, SIL OFL): next/font/google failed builds on Vercel
// when the Google download broke (01.12.2026). Same files, same axes, no request to Google.
const archivo = localFont({
  src: '../../fonts/archivo-variable.woff2',
  // Width axis (wdth 62–125) for font-stretch in the CSS.
  declarations: [{ prop: 'font-stretch', value: '62% 125%' }],
  weight: '100 900',
  display: 'swap',
  adjustFontFallback: 'Arial',
  variable: '--font-archivo',
})

const title = 'CampsPilot'
const description = 'Anmeldung und Verwaltung für Fußballcamps. Ein System statt fünf.'

export const metadata: Metadata = {
  title,
  description,
  icons: { icon: '/brand/campspilot-favicon.svg' },
  openGraph: {
    title,
    description,
    siteName: 'CampsPilot',
    locale: 'de_DE',
    type: 'website',
  },
}

export default function CampsPilotLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${archivo.variable} cp-mkt`}>{children}</div>
}
