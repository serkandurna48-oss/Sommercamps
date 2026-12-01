// @vitest-environment jsdom
/**
 * Eigene Website: dezenter Link „Zur Website“ im Fußbereich der öffentlichen Vereinsseite.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { OrganizationPublic } from '../../lib/saasApi'
import PublicFooter from './PublicFooter'

const base: OrganizationPublic = {
  slug: 'coach', name: 'Coach Demo', legal_name: null, legal_address: null,
  contact_person_name: null, contact_email: 'coach@example.com', contact_phone: null,
  logo_url: null, primary_color: null, theme: 'tradition', iban: null,
  intro_heading: null, intro_text: null, hero_image_url: null,
  trainer_image_url: null, trainer_text: null, terms_text: null,
}

function websiteLink(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return [...doc.querySelectorAll('a')].find(a => a.textContent?.startsWith('Zur Website')) ?? null
}

it('ohne eigene Website ist der Fußbereich unverändert', () => {
  const without = renderToStaticMarkup(<PublicFooter org={base} />)
  expect(websiteLink(without)).toBeNull()
  expect(renderToStaticMarkup(<PublicFooter org={{ ...base, website_url: null }} />)).toBe(without)
})

it('mit eigener Website zeigt der Fußbereich „Zur Website“ im neuen Tab', () => {
  const html = renderToStaticMarkup(<PublicFooter org={{ ...base, website_url: 'https://coach.example.com' }} />)
  const link = websiteLink(html)!
  expect(link.getAttribute('href')).toBe('https://coach.example.com')
  expect(link.getAttribute('target')).toBe('_blank')
  expect(link.getAttribute('rel')).toContain('noopener')
  expect(link.className).toBe('foot-email')
})

it('zeigt keinen Link für einen unsicheren Wert', () => {
  const html = renderToStaticMarkup(<PublicFooter org={{ ...base, website_url: 'javascript:alert(1)' }} />)
  expect(websiteLink(html)).toBeNull()
})
