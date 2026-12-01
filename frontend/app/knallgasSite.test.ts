import { readFileSync, existsSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it } from 'vitest'
import nextConfig from '../next.config'

const dir = resolve(__dirname, '../public/knallgas')
const html = readFileSync(resolve(dir, 'index.html'), 'utf-8')

describe('Coach-Website Knallgas unter /knallgas', () => {
  it('wird über eine Rewrite-Regel ausgeliefert', async () => {
    const rewrites = await (nextConfig as { rewrites: () => Promise<{ source: string; destination: string }[]> }).rewrites()
    expect(rewrites).toContainEqual({ source: '/knallgas', destination: '/knallgas/index.html' })
  })
  it('bleibt bis Impressum und Datenschutz vorliegen aus Suchmaschinen raus', () => {
    expect(html).toContain('<meta name="robots" content="noindex">')
  })
  it('verspricht keinen Athleten-Login, den die Plattform nicht hat', () => {
    expect(html).not.toMatch(/Zugang zu deinem Portal/)
  })
  it('Bildpfade sind absolut unter /knallgas (die Seite läuft ohne Schrägstrich am Ende)', () => {
    expect(html).not.toMatch(/["']img\//)
  })
  it('alle eingebundenen Bilder liegen im Ordner', () => {
    const srcs = [...html.matchAll(/\/knallgas\/(img\/[\w-]+\.jpg)/g)].map((m) => m[1])
    expect(srcs.length).toBeGreaterThan(5)
    for (const src of srcs) expect(existsSync(resolve(dir, src)), src).toBe(true)
  })

  const BOOKING = '/pilot/knallgas-coaching'

  it('Impressum und Datenschutz verlinken auf die Anbieterseiten statt auf tote Sprungmarken', () => {
    expect(html).toContain(`href="${BOOKING}/impressum"`)
    expect(html).toContain(`href="${BOOKING}/datenschutz"`)
    expect(html).not.toMatch(/href="#(impressum|datenschutz)"/)
  })
  const ptOffer = () => html.match(/<article class="offer reveal" aria-labelledby="h-pt">[\s\S]*?<\/article>/)?.[0] ?? ''

  it('Personal Training: primärer Link „Termin buchen“ auf die Buchungsseite', () => {
    const offer = ptOffer()
    expect(offer).toContain(`<a class="btn" href="${BOOKING}">Termin buchen</a>`)
  })
  it('Personal Training: WhatsApp bleibt als ruhiger zweiter Link darunter', () => {
    const offer = ptOffer()
    const wa = offer.match(/<a class="ghost" id="pt-wa"[^>]*>([^<]*)<\/a>/)
    expect(wa?.[1]).toBe('Termin per WhatsApp anfragen')
    expect(offer.indexOf('Termin buchen')).toBeLessThan(offer.indexOf('id="pt-wa"'))
    expect(offer).not.toMatch(/<a class="btn"[^>]*id="pt-wa"/)
    // Das Skript setzt den WhatsApp-Link weiterhin.
    expect(html).toContain("document.getElementById('pt-wa').href")
  })
  it('Kopf-Navigation hat einen Eintrag „Termine“ auf die Buchungsseite', () => {
    const nav = html.match(/<nav aria-label="Hauptmenü">[\s\S]*?<\/nav>/)?.[0] ?? ''
    expect(nav).toContain(`<a href="${BOOKING}">Termine</a>`)
  })
  it('Startkarte hat zwischen 701 und 1100 px eine eigene, kleinere Position (Gesicht bleibt frei)', () => {
    const rule = html.match(/@media\(min-width:701px\) and \(max-width:1100px\)\{([^\n]*)\}/)?.[1] ?? ''
    expect(rule).toContain('.bib{')
    expect(rule).toMatch(/top:auto/)
    expect(rule).toMatch(/bottom:/)
  })
})
