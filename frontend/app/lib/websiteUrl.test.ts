import { expect, it } from 'vitest'
import { isValidWebsiteUrl, safeWebsiteUrl, WEBSITE_URL_MAX_LENGTH } from './websiteUrl'

it.each(['https://coach.example.com', 'https://campspilot.vercel.app/knallgas', 'https://example.com/' + 'a'.repeat(480)])(
  'akzeptiert https-Adressen bis 500 Zeichen: %s', value => {
    expect(isValidWebsiteUrl(value)).toBe(true)
    expect(safeWebsiteUrl(value)).toBe(value)
  })

it.each(['http://coach.example.com', 'javascript:alert(1)', '//coach.example.com', '/knallgas', 'coach.example.com',
  'https://', 'https://coach example.com', 'https://example.com/' + 'a'.repeat(481)])(
  'lehnt andere Werte ab: %s', value => {
    expect(isValidWebsiteUrl(value)).toBe(false)
    expect(safeWebsiteUrl(value)).toBeNull()
  })

it('leer, null und undefined ergeben keinen Link', () => {
  expect(WEBSITE_URL_MAX_LENGTH).toBe(500)
  expect(safeWebsiteUrl('')).toBeNull()
  expect(safeWebsiteUrl(null)).toBeNull()
  expect(safeWebsiteUrl(undefined)).toBeNull()
})
