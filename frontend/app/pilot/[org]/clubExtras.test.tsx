import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import ClubExtras, { safeExternalHref } from './ClubExtras'
import { getClubAssets } from './clubAssets'

const video = { title: 'Videobereich', text: 'Trainingsvideos für unsere Spieler.' }
const merch = (href: string | null) => ({ href, title: 'Trikots und mehr', text: 'Die Kollektion.', cta: 'Zum Shop' })
const html = (extras?: Parameters<typeof ClubExtras>[0]['extras']) => renderToStaticMarkup(<ClubExtras orgName="Testverein" extras={extras} />)

it('zeigt ohne Kacheln keinen Abschnitt', () => {
  expect(html()).toBe('')
  expect(html({})).toBe('')
  expect(html({ merch: merch(null) })).toBe('')
})

it('zeigt den Videobereich als „Bald verfügbar“ ohne Link', () => {
  const out = html({ video })
  expect(out).toContain('id="s-extras"')
  expect(out).toContain('Mehr von Testverein')
  expect(out).toContain('Bald verfügbar')
  expect(out).not.toContain('<a ')
  expect(out).toContain('data-cols="1"')
})

it('verlinkt Merch extern in einem neuen Tab', () => {
  const out = html({ video, merch: merch('https://shop.example.org/jk') })
  expect(out.match(/<a /g)).toHaveLength(1)
  expect(out).toContain('href="https://shop.example.org/jk"')
  expect(out).toContain('target="_blank"')
  expect(out).toContain('rel="noopener noreferrer"')
  expect(out).toContain('Zum Shop')
  expect(out).toContain('>Shop und Videos<')
  expect(out).toContain('data-cols="2"')
})

it('blendet Merch ohne sicheren https-Link aus', () => {
  for (const href of [null, '', 'javascript:alert(1)', 'http://shop.example.org', '/intern', 'shop.example.org']) {
    expect(safeExternalHref(href)).toBeNull()
    expect(html({ video, merch: merch(href) })).not.toContain('<a ')
  }
  expect(safeExternalHref('https://shop.example.org/jk')).toBe('https://shop.example.org/jk')
})

it('ist nur für JK hinterlegt', () => {
  expect(getClubAssets('jk-performance-academy')?.extras?.video).toBeTruthy()
  expect(getClubAssets('jk-performance-academy')?.extras?.merch?.href).toBe('https://app.grinta.eu/jkperformanceacademy/kid/official')
  expect(getClubAssets('jk-academy-demo')?.extras?.video).toBeTruthy()
  expect(getClubAssets('ksv-baunatal')?.extras).toBeUndefined()
  expect(getClubAssets('unbekannt')?.extras).toBeUndefined()
})
