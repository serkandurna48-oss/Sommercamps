import localFont from 'next/font/local'
import StagingBanner from '../components/saas/StagingBanner'
import type { Metadata } from 'next'

export const metadata: Metadata = { robots: { index: false } }

// Scoped to /pilot only — the legacy KSV/JK site keeps its own Geist fonts
// (app/layout.tsx). Oswald (condensed, scoreboard/kit-numbering register)
// carries camp titles, dates and the org identity; Work Sans carries body
// copy and form fields. Two families, clearly distinct roles.
// Fonts ship with the repo (app/fonts, SIL OFL): next/font/google failed builds on Vercel
// when the Google download broke (01.12.2026). Same files, same axes, no request to Google.
const oswald = localFont({
  src: '../fonts/oswald-variable.woff2',
  variable: '--font-pilot-display',
  weight: '200 700',
})

const workSans = localFont({
  src: '../fonts/work-sans-variable.woff2',
  variable: '--font-pilot-body',
  weight: '100 900',
})

export default function PilotLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${oswald.variable} ${workSans.variable} [font-family:var(--font-pilot-body)]`}>
      <StagingBanner />
      {children}
    </div>
  )
}
