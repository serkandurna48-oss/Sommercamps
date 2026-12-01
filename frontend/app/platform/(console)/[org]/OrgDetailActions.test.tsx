// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import OrgDetailActions from './OrgDetailActions'

const org = { slug: 'coach', site_published: true, review_status: 'approved', plan_status: 'pilot' }

function links(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return [...doc.querySelectorAll('a')].map(a => ({
    text: a.textContent, href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel'),
  }))
}

it('ohne eigene Website bleiben die bisherigen Knöpfe unverändert', () => {
  const html = renderToStaticMarkup(<OrgDetailActions org={org} />)
  expect(links(html).map(l => [l.text, l.href])).toEqual([
    ['Vereinsverwaltung öffnen', '/pilot/coach/dashboard'],
    ['Bearbeiten', '/pilot/coach/konfiguration'],
    ['Vorschau', '/platform/coach/preview'],
    ['Öffentliche Seite', '/pilot/coach'],
  ])
  expect(html).not.toContain('Website öffnen')
})

it('mit eigener Website gibt es zusätzlich „Website öffnen“ im neuen Tab', () => {
  const html = renderToStaticMarkup(<OrgDetailActions org={{ ...org, website_url: 'https://coach.example.com' }} />)
  const site = links(html).find(l => l.text?.startsWith('Website öffnen'))!
  expect(site.href).toBe('https://coach.example.com')
  expect(site.target).toBe('_blank')
  expect(site.rel).toContain('noopener')
  expect(links(html)).toHaveLength(5)
})

it.each(['javascript:alert(1)', 'http://coach.example.com', ''])('zeigt keinen Website-Link für unsichere Werte (%s)', value => {
  const html = renderToStaticMarkup(<OrgDetailActions org={{ ...org, website_url: value }} />)
  expect(html).not.toContain('Website öffnen')
})
