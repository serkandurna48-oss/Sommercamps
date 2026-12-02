import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import ClubExtras, { contactMailHref, safeExternalHref } from './ClubExtras'
import { getClubAssets } from './clubAssets'

const video = { title: 'Videobereich', text: 'Trainingsvideos für unsere Spieler.' }
const merch = (href: string | null) => ({ href, title: 'Trikots und mehr', text: 'Die Kollektion.', cta: 'Zum Shop' })
const html = (extras?: Parameters<typeof ClubExtras>[0]['extras'], contactEmail?: string | null) => renderToStaticMarkup(<ClubExtras orgName="Testverein" extras={extras} contactEmail={contactEmail} />)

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

it('zeigt hinterlegte Fotos im Fenster der Kacheln, sonst die Platzhalterfläche', () => {
  const withPhotos = html({
    video: { ...video, imageSrc: '/test/video.jpg', imageAlt: 'Training' },
    merch: { ...merch('https://shop.example.org/jk'), imageSrc: '/test/merch.jpg', imageAlt: 'Trikots' },
  })
  expect(withPhotos.match(/class="extra-media has-photo"/g)).toHaveLength(2)
  expect(withPhotos).toContain('alt="Trikots"')
  expect(withPhotos).toContain('alt="Training"')
  expect(withPhotos).not.toContain('extra-mark')
  const without = html({ video, merch: merch('https://shop.example.org/jk') })
  expect(without).not.toContain('has-photo')
  expect(without).toContain('extra-mark')
})

it('hat für JK Fotos zu Merch und Video hinterlegt', () => {
  const extras = getClubAssets('jk-performance-academy')?.extras
  expect(extras?.merch?.imageSrc).toBe('/jk/slideshow/01.jpg')
  expect(extras?.video?.imageSrc).toBe('/jk/about/04.jpg')
})

const promoVideo = { ...video, label: 'Video · startet bald', cta: 'Vormerken lassen', mailSubject: 'Videobereich: bitte vormerken' }

it('macht die Video-Kachel mit Knopftext und Kontaktadresse zum Vormerken per E-Mail', () => {
  const out = html({ video: promoVideo }, 'kontakt@example.org')
  expect(out.match(/<a /g)).toHaveLength(1)
  expect(out).toContain(`href="mailto:kontakt@example.org?subject=${encodeURIComponent('Videobereich: bitte vormerken')}"`)
  expect(out).toContain('Vormerken lassen')
  expect(out).toContain('Video · startet bald')
  expect(out).not.toContain('Bald verfügbar')
  expect(out).not.toContain('target="_blank"')
})

it('nimmt ohne eigenen Betreff den Titel der Kachel als Betreff', () => {
  const out = html({ video: { ...video, cta: 'Vormerken lassen' } }, 'kontakt@example.org')
  expect(out).toContain(`href="mailto:kontakt@example.org?subject=${encodeURIComponent('Videobereich')}"`)
})

it('bleibt ohne brauchbare Kontaktadresse bei „Bald verfügbar“ ohne Link', () => {
  for (const email of [undefined, null, '', '   ', 'keine-adresse', 'a@b.de?cc=x@y.de', 'a b@c.de']) {
    const out = html({ video: promoVideo }, email)
    expect(out).not.toContain('<a ')
    expect(out).toContain('Bald verfügbar')
    expect(out).not.toContain('Vormerken lassen')
  }
})

it('wirbt bei JK für den Videobereich, ohne einen Preis zu nennen', () => {
  for (const slug of ['jk-performance-academy', 'jk-academy-demo']) {
    const jkVideo = getClubAssets(slug)?.extras?.video
    expect(jkVideo?.cta).toBe('Vormerken lassen')
    expect(jkVideo?.title).toBe('Training für zu Hause')
    expect(`${jkVideo?.title} ${jkVideo?.text} ${jkVideo?.label}`).not.toMatch(/€|Euro|\d/)
  }
})

it('bleibt ohne Knopftext auch mit Kontaktadresse bei „Bald verfügbar“ ohne Link', () => {
  const out = html({ video }, 'kontakt@example.org')
  expect(out).not.toContain('<a ')
  expect(out).toContain('Bald verfügbar')
})

it('lehnt Adressen mit Fragment- oder Prozentzeichen ab', () => {
  for (const email of ['a#b@x.de', 'a@b.de#frag', 'a@b.de%0D%0ABcc:x', 'mailto:a@b.de']) {
    expect(contactMailHref(email, 'Betreff')).toBeNull()
  }
  expect(contactMailHref(' kontakt@example.org ', 'Betreff')).toBe('mailto:kontakt@example.org?subject=Betreff')
})
