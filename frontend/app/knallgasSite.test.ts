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
})
