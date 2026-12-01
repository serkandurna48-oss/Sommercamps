/**
 * Eigene Website eines Anbieters (organizations.website_url).
 *
 * Same rule as the DB constraint chk_organizations_website_url and
 * backend_saas admin_schemas._check_website_url: https:// only, no
 * whitespace, at most 500 characters. Links in the console and on the public
 * page render only through safeWebsiteUrl, so a bad stored value never
 * becomes an href.
 */
export const WEBSITE_URL_MAX_LENGTH = 500

export function isValidWebsiteUrl(value: string): boolean {
  return value.length <= WEBSITE_URL_MAX_LENGTH && /^https:\/\/\S+$/.test(value)
}

export function safeWebsiteUrl(value: string | null | undefined): string | null {
  return typeof value === 'string' && isValidWebsiteUrl(value) ? value : null
}
