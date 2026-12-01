/**
 * Admin-Client für backend_saas (Richtung-C Auftrag). Getrennt von
 * app/lib/saasApi.ts (Eltern-Ansicht) — andere Auth (Bearer-Token statt
 * anonym), andere Datenform (PII, alle Status statt nur "published").
 * saasApi.ts bleibt unverändert; fetchOrganization wird von dort wiederverwendet,
 * weil OrganizationPublic (Name/Logo/Farbe) nicht schützenswert ist und über
 * denselben öffentlichen Endpunkt läuft, den die Eltern-Ansicht auch nutzt.
 */

import { cache } from 'react'
import { de } from './i18n/de'
import type { RegistrationQuestion } from './saasApi'
export type { RegistrationQuestion } from './saasApi'

function baseUrl(): string {
  return process.env.NEXT_PUBLIC_SAAS_API_URL ?? 'http://localhost:8000'
}

export class AdminAuthError extends Error {
  constructor() {
    super(de.adminApi.auth)
    this.name = 'AdminAuthError'
  }
}

export interface CampAdmin {
  id: string
  organization_id: string
  slug: string
  title: string
  start_date: string
  end_date: string
  registration_start: string | null
  registration_end: string | null
  age_min: number
  age_max: number
  capacity: number
  price_cents: number
  /** Mitgliederpreis (Mitgliederliste), null = ein Preis für alle. */
  price_member_cents?: number | null
  currency: string
  location: string | null
  care_info: string | null
  meals_info: string | null
  includes: string[] | null
  status: 'draft' | 'published' | 'closed' | 'archived'
}

/** Admin-Sicht einer Organisation, wie sie GET /admin/organizations und
 * POST /admin/organizations liefern — enthält `id`/`plan_status`, die
 * OrganizationPublic (Eltern-Ansicht) bewusst nie zeigt. `camp_count` nur
 * in der Listen-Antwort gesetzt (0 als sicherer Default für Create/Update-
 * Antworten, die es nicht mitliefern). */
export interface OrganizationAdmin {
  id: string
  slug: string
  name: string
  legal_name: string | null
  legal_address: string | null
  contact_email: string
  contact_phone: string | null
  contact_person_name: string | null
  logo_url: string | null
  primary_color: string | null
  plan_status: string
  /** Nur in der Einzelabfrage: gültiges Paket (starter | verein | individuell) und aktive Camps (Starter-Grenze). */
  plan?: string | null
  active_camps?: number | null
  theme: string
  iban: string | null
  intro_heading: string | null
  intro_text: string | null
  hero_image_url: string | null
  trainer_image_url: string | null
  trainer_text: string | null
  terms_text: string | null
  /** Present only for platform owners. */
  billing_notes?: string | null
  site_published: boolean
  camp_count?: number
  // KV1: Verein-konfigurierbare Zusatzfragen bei der Anmeldung. Default [] wenn nicht vorhanden.
  registration_questions?: RegistrationQuestion[]
  /** S1 Prüfstatus-Felder — 'draft' | 'submitted' | 'approved' | 'rejected' */
  review_status?: string
  submitted_at?: string | null
  avv_version?: string | null
  avv_accepted_at?: string | null
  review_note?: string | null
  approved_at?: string | null
  /** Freigeschaltete Module (camps immer); fehlt das Feld: nur camps. Siehe lib/orgModules.ts. */
  modules?: string[]
  /** Wer bucht: Eltern (guardian, Standard) oder Teilnehmende selbst (self). */
  participant_mode?: 'guardian' | 'self'
  /** Eigene Website des Anbieters (nur https://); null/fehlt = kein Link. */
  website_url?: string | null
}

export interface RegistrationAdmin {
  id: string
  registration_token: string
  payment_reference: string
  status: 'registered' | 'confirmed' | 'cancelled' | 'waitlist'
  payment_status: 'open' | 'paid' | 'partially_refunded' | 'refunded' | 'waived' | 'cancelled'
  parent_first_name: string
  parent_last_name: string
  parent_email: string
  parent_phone: string
  // Rechnungsanschrift (kostenpflichtige Buchungen seit 20261107130000; sonst null/fehlend).
  parent_street?: string | null
  parent_postal_code?: string | null
  parent_city?: string | null
  child_first_name: string
  child_last_name: string
  child_birth_date: string
  emergency_contact_name: string | null
  emergency_contact_phone: string | null
  medical_notes: string | null
  allergies: string | null
  jersey_size: string | null
  pickup_authorized: string | null
  photo_permission: boolean
  created_at: string
  // KV1: Antworten auf die Zusatzfragen des Vereins. Default {} wenn nicht vorhanden.
  extra_answers?: Record<string, string>
  // A2: Ergebnis der letzten Eltern-Mail (Bestätigung, Warteliste, Nachrücken, Storno).
  email_sent_at?: string | null
  email_error?: string | null
  // Trainingsbuchungen: tatsächlich vereinbarter Preis (Mitglied/Nichtmitglied).
  // null/fehlend = Camp-Preis (Altbestand). 0 ist ein gültiger Preis.
  applied_price_cents?: number | null
  member_match?: boolean | null
  payment_method?: string | null
  // Spielerakte: Verknüpfung zum Spieler und Doku-Einwilligung der Buchung.
  player_id?: string | null
  documentation_consent?: boolean | null
  // Spielerakte gelöscht: Kinddaten entfernt, Geburtsdatum ist nur Platzhalter.
  anonymized_at?: string | null
  // Eltern haben über "Meine Buchung" eine Stornierung angefragt; der Verein storniert selbst.
  /** Altbestand: frühere Stornoanfrage der Eltern (wird nicht mehr gesetzt). */
  cancellation_requested_at?: string | null
  /** Die Eltern haben selbst storniert (Erstattung und Storno in einem Schritt). */
  parent_cancelled_at?: string | null
  // Löschschutz (GoBD): Rechnung/Storno vorhanden bzw. Plattformgebühr erfasst.
  has_invoice?: boolean
  fee_recorded?: boolean
}

export class AdminActionError extends Error {
  constructor(message: string = de.adminApi.action) {
    super(message)
    this.name = 'AdminActionError'
  }
}

/** Eigene Fehlerklasse statt AdminActionError für 409 (Slug bereits
 * vergeben) — der aufrufenden Server Action erlaubt das, im Formular eine
 * spezifische statt einer generischen Fehlermeldung zu zeigen (siehe
 * platform/new/actions.ts). */
export class SlugConflictError extends Error {
  constructor(public readonly slug: string) {
    super(de.adminApi.slugConflict(slug))
    this.name = 'SlugConflictError'
  }
}

/** 409 `plan_camp_limit`: the plan (Starter) allows one active camp. The message
 * comes from the backend (Du-Form for admins) and is safe to show as is. */
export const PLAN_CAMP_LIMIT_MESSAGE = 'Im Paket Starter ist 1 aktives Camp enthalten. Für weitere Camps wechsle ins Paket Verein.'
export class PlanCampLimitError extends AdminActionError {
  constructor(message: string = PLAN_CAMP_LIMIT_MESSAGE) {
    super(message)
    this.name = 'PlanCampLimitError'
  }
}

/** Safe to expose through server actions; never includes response bodies or URLs. */
export class AdminConnectionError extends AdminActionError {}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

function isTimeout(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const { name, code, cause } = error as { name?: string; code?: string; cause?: unknown }
  return name === 'TimeoutError' || code === 'ETIMEDOUT' ||
    code === 'UND_ERR_CONNECT_TIMEOUT' || code === 'UND_ERR_HEADERS_TIMEOUT' ||
    code === 'UND_ERR_BODY_TIMEOUT' || (cause !== undefined && cause !== error && isTimeout(cause))
}

function retryDelay(value: string | null): number | null {
  if (value === null || value.trim() === '') return null
  const seconds = Number(value)
  const milliseconds = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now()
  return Number.isFinite(milliseconds) ? Math.min(5000, Math.max(0, milliseconds)) : null
}

/** Only reads may retry. All attempts share a single retry budget. */
async function adminRequest(path: string, token: string, method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', body?: unknown): Promise<Response> {
  const canRetry = method === 'GET'
  for (let attempt = 0; ; attempt++) {
    if (isOffline()) throw new AdminConnectionError(de.states.offline)
    const signal = AbortSignal.timeout(60_000)
    let res: Response
    try {
      res = await fetch(`${baseUrl()}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        cache: 'no-store',
        signal,
      })
      // Fetch resolves at the headers; body timeouts must use the same retry budget.
      if (res.ok && res.status !== 204 && res.status !== 205) {
        res = new Response(await res.arrayBuffer(), {
          status: res.status, statusText: res.statusText, headers: res.headers,
        })
      }
    } catch (error) {
      if (isOffline()) throw new AdminConnectionError(de.states.offline)
      const timedOut = isTimeout(error) || (signal.aborted && isTimeout(signal.reason))
      if (canRetry && attempt === 0 && timedOut) {
        await new Promise<void>(resolve => setTimeout(resolve, 1000))
        continue
      }
      throw new AdminConnectionError(timedOut ? de.states.serverRestarting : de.states.networkError)
    }
    const delay = res.status === 503 ? retryDelay(res.headers.get('Retry-After')) : null
    if (canRetry && attempt === 0 && delay !== null) {
      await res.body?.cancel().catch(() => undefined)
      await new Promise<void>(resolve => setTimeout(resolve, delay))
      continue
    }
    if (res.status === 401) throw new AdminAuthError()
    if ([502, 503, 504].includes(res.status)) throw new AdminConnectionError(de.states.serverRestarting)
    return res
  }
}

async function adminFetch(path: string, token: string): Promise<Response> {
  return adminRequest(path, token, 'GET')
}

/** Für alle mutierenden Admin-Aufrufe (POST/PATCH) — anders als adminFetch
 * (nur GET) sendet dies einen JSON-Body. Ein 422 (z. B. ungültiger
 * payment_status) wird wie jeder andere Fehlerstatus zu AdminActionError —
 * die aufrufende Server Action entscheidet, was der Nutzer davon sieht. */
async function adminMutate(path: string, token: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown): Promise<Response> {
  return adminRequest(path, token, method, body)
}

export async function fetchCampsAdmin(orgSlug: string, token: string): Promise<CampAdmin[]> {
  const res = await adminFetch(`/admin/organizations/${orgSlug}/camps`, token)
  if (!res.ok) throw new AdminActionError(de.adminApi.campsLoad)
  return res.json() as Promise<CampAdmin[]>
}

/** Einzelne Organisation, admin-authentifiziert — anders als die öffentliche
 * fetchOrganization (app/lib/saasApi.ts) funktioniert das auch für einen
 * Entwurf (site_published=false). Betreiber-Konsole: Vereinsdetailseite +
 * Vorschau eines unveröffentlichten Vereins. */
export async function fetchOrganizationAdmin(orgSlug: string, token: string): Promise<OrganizationAdmin | null> {
  const res = await adminFetch(`/admin/organizations/${orgSlug}`, token)
  if (res.status === 404) return null
  if (!res.ok) throw new AdminActionError(de.adminApi.organizationLoad)
  return res.json() as Promise<OrganizationAdmin>
}

export async function fetchRegistrationsAdmin(
  orgSlug: string,
  campSlug: string,
  token: string,
): Promise<RegistrationAdmin[]> {
  const res = await adminFetch(`/admin/organizations/${orgSlug}/camps/${campSlug}/registrations`, token)
  if (res.status === 404) return []
  if (!res.ok) throw new AdminActionError(de.adminApi.registrationsLoad)
  return res.json() as Promise<RegistrationAdmin[]>
}

/** Alle Felder optional — nur mitgeschickte Felder werden geändert
 * (PATCH /admin/organizations/{slug}, exclude_unset auf Backend-Seite).
 * `theme` bewusst kein Feld: kein Theme-Editor im Admin. */
export interface OrganizationConfigUpdate {
  name?: string
  legal_name?: string | null
  legal_address?: string | null
  contact_email?: string
  contact_phone?: string | null
  contact_person_name?: string | null
  logo_url?: string | null
  primary_color?: string | null
  iban?: string | null
  intro_heading?: string | null
  intro_text?: string | null
  hero_image_url?: string | null
  trainer_image_url?: string | null
  trainer_text?: string | null
  terms_text?: string | null
  /** Der "Veröffentlichen"/"Zurückziehen"-Schalter — siehe
   * backend_saas admin_schemas.OrganizationUpdate.site_published. */
  site_published?: boolean
  // KV1: Verein-konfigurierbare Zusatzfragen bei der Anmeldung (max. 5).
  registration_questions?: RegistrationQuestion[]
  /** Wer bucht: Eltern (guardian) oder Teilnehmende selbst (self). */
  participant_mode?: 'guardian' | 'self'
  /** Eigene Website (nur https://); null löscht den Link. */
  website_url?: string | null
}

/** Internal contract notes may only be changed by platform owners. */
export interface PlatformOrganizationUpdate extends OrganizationConfigUpdate {
  billing_notes?: string | null
}

/** Alle Felder optional — nur mitgeschickte Felder werden geändert
 * (PATCH .../camps/{campSlug}, exclude_unset auf Backend-Seite). `slug`
 * bewusst kein Feld: unveränderlich, siehe Backend CampUpdate-Docstring. */
export interface CampConfigUpdate {
  title?: string
  start_date?: string
  end_date?: string
  registration_start?: string | null
  registration_end?: string | null
  age_min?: number
  age_max?: number
  capacity?: number
  price_cents?: number
  price_member_cents?: number | null
  currency?: string
  location?: string | null
  care_info?: string | null
  meals_info?: string | null
  includes?: string[] | null
  status?: 'draft' | 'published' | 'closed' | 'archived'
}

/** What an admin may manually set via setPaymentStatusAdmin — deliberately
 * excludes 'cancelled' even though RegistrationAdmin.payment_status can
 * read that value; see backend_saas admin_schemas.PaymentStatusUpdate's
 * docstring for why (nothing currently sets it automatically, so manually
 * typing it in would only ever be a confusing fake). */
export type PaymentStatus = Exclude<RegistrationAdmin['payment_status'], 'cancelled'>

export interface RegistrationStatusResult {
  registration_token: string
  status: string
  payment_status: string
}

async function mutateOrThrow(path: string, token: string, method: 'POST' | 'PATCH', body?: unknown): Promise<Response> {
  const res = await adminMutate(path, token, method, body)
  if (!res.ok) throw new AdminActionError()
  return res
}

/** Plattform-Konsole (/platform) — jede Organisation, für den Betreiber
 * selbst, nie für einen Vereins-Admin. Siehe backend_saas
 * organizations_repo.list_organizations's Docstring für die
 * Sicherheitsbegründung (nur hinter require_platform_admin, nie öffentlich). */
export async function fetchOrganizationsAdmin(token: string): Promise<OrganizationAdmin[]> {
  const res = await adminFetch('/admin/organizations', token)
  if (!res.ok) throw new AdminActionError(de.adminApi.organizationsLoad)
  return res.json() as Promise<OrganizationAdmin[]>
}

export interface OrganizationCreateInput {
  slug: string
  name: string
  legal_name?: string | null
  legal_address?: string | null
  contact_email: string
  contact_phone?: string | null
  contact_person_name?: string | null
  primary_color?: string | null
  iban?: string | null
  /** Backend-Default ist bereits false (siehe admin_schemas.
   * OrganizationCreate.site_published) — hier trotzdem explizit, damit
   * jeder Aufrufer im Frontend bewusst entscheidet statt sich auf einen
   * unsichtbaren Server-Default zu verlassen. */
  site_published?: boolean
}

export async function createOrganizationAdmin(token: string, data: OrganizationCreateInput): Promise<OrganizationAdmin> {
  const res = await adminMutate('/admin/organizations', token, 'POST', data)
  if (res.status === 409) throw new SlugConflictError(data.slug)
  if (!res.ok) throw new AdminActionError(de.adminApi.organizationCreate)
  return res.json() as Promise<OrganizationAdmin>
}

export interface CampCreateInput {
  slug: string
  title: string
  start_date: string
  end_date: string
  age_min: number
  age_max: number
  capacity: number
  price_cents: number
  status?: 'draft' | 'published'
}

/** Reads a 409 body; throws PlanCampLimitError for `plan_camp_limit`, else returns. */
async function throwIfPlanCampLimit(res: Response): Promise<void> {
  let detail: { code?: unknown; message?: unknown } | undefined
  try {
    detail = (await res.clone().json() as { detail?: { code?: unknown; message?: unknown } })?.detail
  } catch {
    return
  }
  if (detail && typeof detail === 'object' && detail.code === 'plan_camp_limit') {
    throw new PlanCampLimitError(typeof detail.message === 'string' && detail.message ? detail.message : undefined)
  }
}

export async function createCampAdmin(orgSlug: string, token: string, data: CampCreateInput): Promise<CampAdmin> {
  const res = await adminMutate(`/admin/organizations/${orgSlug}/camps`, token, 'POST', data)
  if (res.status === 409) {
    await throwIfPlanCampLimit(res)
    throw new SlugConflictError(data.slug)
  }
  if (!res.ok) throw new AdminActionError(de.adminApi.campCreate)
  return res.json() as Promise<CampAdmin>
}

export async function updateOrganizationAdmin(
  orgSlug: string,
  token: string,
  data: PlatformOrganizationUpdate,
): Promise<void> {
  await mutateOrThrow(`/admin/organizations/${orgSlug}`, token, 'PATCH', data)
}

/** Platform owner only: the full set of enabled modules (camps is always kept by the
 * backend). PATCH /admin/platform/organizations/{slug}/modules, audit-logged there. */
export async function updateOrganizationModulesAdmin(orgSlug: string, token: string, modules: string[]): Promise<void> {
  await mutateOrThrow(`/admin/platform/organizations/${orgSlug}/modules`, token, 'PATCH', { modules })
}

export async function updateCampAdmin(
  orgSlug: string,
  campSlug: string,
  token: string,
  data: CampConfigUpdate,
): Promise<CampAdmin> {
  const res = await adminMutate(`/admin/organizations/${orgSlug}/camps/${campSlug}`, token, 'PATCH', data)
  if (res.status === 409) await throwIfPlanCampLimit(res)
  if (!res.ok) throw new AdminActionError()
  return res.json() as Promise<CampAdmin>
}

/** Rückt die eine älteste Warteliste-Anmeldung auf (FIFO) — nie eine vom
 * Aufrufer gewählte. `promoted: null` ist kein Fehler, nur "nichts zu tun"
 * (keine freie Kapazität oder niemand wartet). */
export async function promoteWaitlistAdmin(
  orgSlug: string,
  campSlug: string,
  token: string,
): Promise<{ promoted: RegistrationStatusResult | null }> {
  const res = await mutateOrThrow(`/admin/organizations/${orgSlug}/camps/${campSlug}/waitlist/promote`, token, 'POST')
  return res.json() as Promise<{ promoted: RegistrationStatusResult | null }>
}

/** `registrationToken` — never the internal `id` — see root CLAUDE.md
 * "registration_token vs. id: nie `id` in URLs ... exponieren". Also the
 * boundary the backend actually enforces camp-scoping on, see
 * backend_saas registrations_repo.cancel_registration_and_promote_next. */
export async function cancelRegistrationAdmin(
  orgSlug: string,
  campSlug: string,
  registrationToken: string,
  token: string,
): Promise<{ cancelled: RegistrationStatusResult; promoted: RegistrationStatusResult | null }> {
  const res = await mutateOrThrow(
    `/admin/organizations/${orgSlug}/camps/${campSlug}/registrations/${registrationToken}/cancel`,
    token,
    'POST',
  )
  return res.json() as Promise<{ cancelled: RegistrationStatusResult; promoted: RegistrationStatusResult | null }>
}

/** Löscht eine einzelne Anmeldung endgültig (Camp oder Trainingstermin).
 * 409 `paid_online` = online bezahlt: erst erstatten oder stornieren.
 * 409 `has_invoice` / `has_fee_record` = Rechnung bzw. Gebühr erfasst: stornieren statt löschen. */
export async function deleteRegistrationAdmin(
  orgSlug: string,
  campSlug: string,
  registrationToken: string,
  token: string,
): Promise<{ deleted: boolean; promoted: RegistrationStatusResult | null; player_kept: boolean }> {
  const res = await adminMutate(
    `/admin/organizations/${orgSlug}/camps/${campSlug}/registrations/${encodeURIComponent(registrationToken)}`,
    token,
    'DELETE',
  )
  if (res.status === 409) {
    const code = await errorCode(res)
    throw new AdminActionError(
      code === 'paid_online' ? de.adminActions.deletePaidOnline
        : code === 'has_invoice' ? de.adminActions.deleteHasInvoice
          : code === 'has_fee_record' ? de.adminActions.deleteHasFeeRecord
            : code === 'payment_pending' ? de.adminActions.deletePaymentPending
          : de.adminActions.deleteFailed,
    )
  }
  if (res.status === 404) throw new AdminActionError(de.adminActions.deleteGone)
  if (!res.ok) throw new AdminActionError(de.adminActions.deleteFailed)
  return res.json() as Promise<{ deleted: boolean; promoted: RegistrationStatusResult | null; player_kept: boolean }>
}

/** A2: Sendet die zum aktuellen Status passende Eltern-Mail erneut.
 * 422 = Mailversand abgelehnt (Grund steht danach in email_error). Bewusst
 * nicht 502: 502 deutet adminRequest als Server-Neustart. */
export async function resendRegistrationMailAdmin(
  orgSlug: string,
  campSlug: string,
  registrationToken: string,
  token: string,
): Promise<{ registration_token: string; email_sent_at: string | null }> {
  const res = await mutateOrThrow(
    `/admin/organizations/${orgSlug}/camps/${campSlug}/registrations/${registrationToken}/resend-mail`,
    token,
    'POST',
  )
  return res.json() as Promise<{ registration_token: string; email_sent_at: string | null }>
}

export async function setPaymentStatusAdmin(
  orgSlug: string,
  campSlug: string,
  registrationToken: string,
  token: string,
  paymentStatus: PaymentStatus,
): Promise<RegistrationAdmin> {
  const res = await mutateOrThrow(
    `/admin/organizations/${orgSlug}/camps/${campSlug}/registrations/${registrationToken}/payment-status`,
    token,
    'PATCH',
    { payment_status: paymentStatus },
  )
  return res.json() as Promise<RegistrationAdmin>
}

export interface RegistrationDetailsInput {
  child_first_name: string
  child_last_name: string
  jersey_size: string | null
  allergies: string | null
  pickup_authorized: string | null
  parent_email?: string
}

/** MVP-Auftrag "Teilnehmerdaten-Korrektur" — lässt einen org_admin/owner
 * Tippfehler oder veraltete Angaben in einer bereits eingegangenen
 * Anmeldung korrigieren (Name, Trikotgröße, Allergien, Abholberechtigte).
 * Immer alle Felder mitschicken, wie updateCampAdmin — kein Teil-PATCH. */
export async function updateRegistrationDetailsAdmin(
  orgSlug: string,
  campSlug: string,
  registrationToken: string,
  token: string,
  data: RegistrationDetailsInput,
): Promise<RegistrationAdmin> {
  const res = await mutateOrThrow(
    `/admin/organizations/${orgSlug}/camps/${campSlug}/registrations/${registrationToken}/details`,
    token,
    'PATCH',
    data,
  )
  return res.json() as Promise<RegistrationAdmin>
}

// --- feat/platform-foundation: CEO-console-only surface ------------------

/** Wer bin ich, was darf ich sehen — einmal nach dem Login abgefragt, um
 * zwischen CEO-Konsole (platform_owner) und Einzelvereins-Ansicht
 * (org_admin) zu entscheiden. Nie clientseitig als Sicherheitsgrenze
 * behandelt — jeder einzelne Admin-Aufruf wird serverseitig erneut
 * geprüft (app/auth_deps.py); dies steuert nur, was gerendert wird. */
export interface Me {
  user_id: string
  email: string | null
  is_platform_owner: boolean
  admin_organization_slugs: string[]
  /** Module je verwaltetem Verein (nur org_admin). */
  organization_modules?: Record<string, string[]>
  /** Aktive Vertriebsrolle (Login-Weiterleitung nach /vertrieb), sonst null. */
  sales_role?: 'sales_rep' | 'sales_lead' | null
}

/** Dedupliziert innerhalb eines Server-Requests: Layout und Seite teilen
 * sich denselben Aufruf wenn beide fetchMe mit demselben Token aufrufen. */
export const fetchMe = cache(async (token: string): Promise<Me> => {
  const res = await adminFetch('/admin/me', token)
  if (!res.ok) throw new AdminAuthError()
  return res.json() as Promise<Me>
})

export interface PlatformStats {
  organizations_published: number
  organizations_draft: number
  camps_total: number
  registrations_total: number
  registrations_last_30_days: number
  payments_open_cents: number
  payments_paid_cents: number
  waitlist_total: number
}

export async function fetchPlatformStats(token: string): Promise<PlatformStats> {
  const res = await adminFetch('/admin/stats', token)
  if (!res.ok) throw new AdminActionError(de.adminApi.statsLoad)
  return res.json() as Promise<PlatformStats>
}

export interface GlobalRegistration extends RegistrationAdmin {
  organization_slug: string
  organization_name: string
  camp_slug: string
  camp_title: string
}

export interface GlobalRegistrationFilter {
  organizationSlug?: string
  campSlug?: string
  status?: RegistrationAdmin['status']
}

export async function fetchGlobalRegistrationsAdmin(
  token: string,
  filter: GlobalRegistrationFilter = {},
): Promise<GlobalRegistration[]> {
  const params = new URLSearchParams()
  if (filter.organizationSlug) params.set('organization_slug', filter.organizationSlug)
  if (filter.campSlug) params.set('camp_slug', filter.campSlug)
  if (filter.status) params.set('registration_status', filter.status)
  const query = params.toString()
  const res = await adminFetch(`/admin/registrations${query ? `?${query}` : ''}`, token)
  if (!res.ok) throw new AdminActionError(de.adminApi.registrationsLoad)
  return res.json() as Promise<GlobalRegistration[]>
}

export interface AuditLogEntry {
  id: string
  actor_user_id: string | null
  actor_email: string | null
  action: string
  organization_id: string | null
  target_type: string | null
  target_id: string | null
  metadata: Record<string, unknown> | null
  created_at: string
}

export async function fetchAuditLogAdmin(token: string, organizationSlug?: string): Promise<AuditLogEntry[]> {
  const query = organizationSlug ? `?organization_slug=${encodeURIComponent(organizationSlug)}` : ''
  const res = await adminFetch(`/admin/audit-log${query}`, token)
  if (!res.ok) throw new AdminActionError(de.adminApi.auditLoad)
  return res.json() as Promise<AuditLogEntry[]>
}

export interface OrganizationMember {
  id: string
  organization_id: string
  user_id: string
  email: string | null
  role: string
  created_at: string
  invited?: boolean
  invite_mail_sent?: boolean | null
}

export async function fetchOrganizationMembersAdmin(orgSlug: string, token: string): Promise<OrganizationMember[]> {
  const res = await adminFetch(`/admin/organizations/${orgSlug}/members`, token)
  if (!res.ok) throw new AdminActionError(de.adminApi.membersLoad)
  return res.json() as Promise<OrganizationMember[]>
}

/** Weist ein bereits bestehendes Supabase-Auth-Konto (per E-Mail gesucht)
 * als org_admin zu — sendet keine Einladungs-E-Mail (siehe Backend-
 * Docstring). 404 heißt: noch kein Konto für diese E-Mail vorhanden. */
export async function addOrganizationMemberAdmin(orgSlug: string, token: string, email: string): Promise<OrganizationMember> {
  const res = await adminMutate(`/admin/organizations/${orgSlug}/members`, token, 'POST', { email })
  if (!res.ok) throw new AdminActionError(de.adminApi.memberAdd)
  return res.json() as Promise<OrganizationMember>
}

export async function removeOrganizationMemberAdmin(orgSlug: string, memberId: string, token: string): Promise<void> {
  const res = await adminMutate(`/admin/organizations/${orgSlug}/members/${memberId}`, token, 'DELETE')
  if (!res.ok) throw new AdminActionError(de.adminApi.memberRemove)
}

/** Plattform-Team (platform_owner) — nur für platform_owner, Prüfung im Backend. */
export interface PlatformOwner {
  user_id: string
  email: string | null
  role: 'platform_owner'
  created_at: string
  organizations: { slug: string; name: string }[]
  is_self: boolean
  already_owner?: boolean | null
}

export async function fetchPlatformOwnersAdmin(token: string): Promise<PlatformOwner[]> {
  const res = await adminFetch('/admin/platform/owners', token)
  if (!res.ok) throw new AdminActionError(de.adminApi.platformOwnersLoad)
  return res.json() as Promise<PlatformOwner[]>
}

/** Vergibt Plattform-Zugang an ein BESTEHENDES, bereits aktiviertes Konto.
 * Legt nie ein Konto an und sendet keine Mail. 200 = war schon Owner. */
export async function addPlatformOwnerAdmin(token: string, email: string): Promise<PlatformOwner> {
  const res = await adminMutate('/admin/platform/owners', token, 'POST', { email })
  if (res.status === 404) throw new AdminActionError(de.adminApi.platformOwnerNoAccount)
  if (res.status === 409) throw new AdminActionError(de.adminApi.platformOwnerNotActivated)
  if (!res.ok) throw new AdminActionError(de.adminApi.platformOwnerAdd)
  return res.json() as Promise<PlatformOwner>
}

export async function removePlatformOwnerAdmin(token: string, userId: string): Promise<void> {
  const res = await adminMutate(`/admin/platform/owners/${encodeURIComponent(userId)}`, token, 'DELETE')
  if (res.status === 409) throw new AdminActionError(de.adminApi.platformOwnerLast)
  if (!res.ok) throw new AdminActionError(de.adminApi.platformOwnerRemove)
}

/** Alle Vereine mit dem gegebenen Prüfstatus (z. B. 'submitted') — nur platform_owner.
 * Liefert dieselbe Datenform wie fetchOrganizationsAdmin, nur gefiltert. */
export async function listOrganizationsByReviewStatus(status: string, token: string): Promise<OrganizationAdmin[]> {
  const res = await adminFetch(`/admin/organizations?review_status=${encodeURIComponent(status)}`, token)
  if (!res.ok) throw new AdminActionError(de.adminApi.organizationsLoad)
  return res.json() as Promise<OrganizationAdmin[]>
}

/** Freigabe-Entscheidung (platform_owner only).
 * decision='approve' → Verein wird freigegeben und öffentlich.
 * decision='reject' → note ist Pflicht (min. 10 Zeichen). */
export async function reviewOrganization(
  slug: string,
  decision: 'approve' | 'reject',
  token: string,
  note?: string,
): Promise<OrganizationAdmin> {
  const body: { decision: string; note?: string } = { decision }
  if (note) body.note = note
  const res = await adminMutate(`/admin/organizations/${slug}/review`, token, 'POST', body)
  if (res.status === 409)
    throw new AdminActionError(de.adminApi.reviewConflict)
  if (!res.ok) throw new AdminActionError(de.adminApi.reviewSave)
  return res.json() as Promise<OrganizationAdmin>
}

export async function submitReviewAdmin(
  orgSlug: string,
  token: string,
  avvVersion: string,
): Promise<OrganizationAdmin> {
  const res = await adminMutate(
    `/admin/organizations/${orgSlug}/submit-review`,
    token,
    'POST',
    { accept_avv: true as const, avv_version: avvVersion },
  )
  if (!res.ok) throw new AdminActionError(de.adminApi.reviewSubmit)
  return res.json() as Promise<OrganizationAdmin>
}

export interface StripeConnectStatus {
  configured: boolean
  charges_enabled: boolean
  online_payment_enabled: boolean
}

/** Owner only: links a Stripe account that is already connected to the
 * CampsPilot platform. 422 = unknown or not connected account, 503 = Stripe
 * is not configured for this environment. */
export async function connectStripeAccount(orgSlug: string, token: string, stripeAccountId: string): Promise<StripeConnectStatus> {
  const res = await adminMutate(`/admin/organizations/${orgSlug}/stripe/connect-account`, token, 'POST', { stripe_account_id: stripeAccountId })
  if (res.status === 422) throw new AdminActionError('Stripe-Konto nicht gefunden oder nicht mit CampsPilot verbunden.')
  if (res.status === 503) throw new AdminActionError('Online-Zahlung ist in dieser Umgebung noch nicht eingerichtet.')
  if (!res.ok) throw new AdminActionError('Stripe-Konto konnte nicht verbunden werden.')
  return res.json() as Promise<StripeConnectStatus>
}

// --- Trainingsangebote, Termine und Vereinsmitglieder ---------------------

/** Fehler mit festem, nutzerverständlichem deutschem Text. Die Meldung darf an
 * den Browser durchgereicht werden; sie enthält nie Antwortinhalte. */
export class TrainingAdminError extends AdminActionError {
  constructor(message: string, public readonly code?: string) {
    super(message)
    this.name = 'TrainingAdminError'
  }
}

export interface ImportErrorItem {
  row: number
  field: string
  code: string
}

/** Import abgelehnt (422/413): nichts wurde gespeichert. Trägt bewusst nur
 * Zeile, Feld und Code — nie Zellinhalte (Kinderdaten). */
export class MemberImportError extends AdminActionError {
  constructor(public readonly errors: ImportErrorItem[]) {
    super('Import abgelehnt – es wurde nichts gespeichert.')
    this.name = 'MemberImportError'
  }
}

export type TrainingOfferCategory = 'fussball' | 'athletik' | 'mental' | 'videoanalyse' | 'premium'

export interface TrainingOffer {
  id: string
  slug: string
  title: string
  kind: 'einzel' | 'gruppe'
  description: string | null
  duration_minutes: number
  location: string | null
  price_member_cents: number
  price_nonmember_cents: number
  status: 'draft' | 'published' | 'archived'
  category?: TrainingOfferCategory | null
  created_at: string
  updated_at: string
}

export interface TrainingOfferCreateInput {
  slug: string
  title: string
  kind: 'einzel' | 'gruppe'
  description: string | null
  duration_minutes: number
  location: string | null
  price_member_cents: number
  price_nonmember_cents: number
  status: 'draft' | 'published' | 'archived'
  category?: TrainingOfferCategory | null
}

/** slug und kind sind unveränderlich. */
export type TrainingOfferUpdateInput = Partial<Omit<TrainingOfferCreateInput, 'slug' | 'kind'>>

/** Termin eines Angebots. `local_date`/`local_time` sind Berliner Ortszeit —
 * für die Anzeige verwenden, nie aus `starts_at` (UTC) im Browser rechnen. */
export interface TrainingSessionAdmin {
  id: string
  offer_id: string
  slug: string
  status: 'draft' | 'published' | 'closed' | 'archived'
  starts_at: string
  ends_at: string
  local_date: string
  local_time: string
  capacity: number
  booked_count: number
  free_spots: number
  price_member_cents: number
  price_nonmember_cents: number
  age_min: number
  age_max: number
  location: string | null
}

export interface TrainingSessionCreateInput {
  date: string
  start_time: string
  capacity?: number
  age_min?: number
  age_max?: number
  status: 'published' | 'draft'
}

export interface TrainingSessionSeriesInput {
  start_date: string
  start_time: string
  weeks: number
  capacity?: number
  age_min?: number
  age_max?: number
  status: 'published' | 'draft'
}

export interface TrainingSessionSeriesResult {
  created: number
  sessions: TrainingSessionAdmin[]
}

/** Buchung aus `GET …/training-payments`: nur die Felder, die die Zahlungsseite braucht
 * (keine Gesundheits-, Notfall- oder Telefonangaben). */
export type TrainingPaymentRegistration = Pick<RegistrationAdmin,
  | 'id' | 'registration_token' | 'status' | 'payment_status' | 'payment_reference'
  | 'parent_first_name' | 'parent_last_name' | 'parent_email'
  | 'child_first_name' | 'child_last_name' | 'created_at'
  | 'payment_method' | 'member_match' | 'applied_price_cents'>

/** Ein Termin mit mindestens einer Buchung (jeder Status), sortiert nach Angebot und Beginn. */
export interface TrainingPaymentSessionGroup {
  offer: Pick<TrainingOffer, 'id' | 'title' | 'kind' | 'status'>
  session: TrainingSessionAdmin
  registrations: TrainingPaymentRegistration[]
}

/** `GET …/training-offers/{id}/overview`: Angebot, Termine und je Termin die vollen Buchungen. */
export interface TrainingOfferOverview {
  offer: TrainingOffer
  sessions: (TrainingSessionAdmin & { registrations: RegistrationAdmin[] })[]
}

export interface ClubMember {
  id: string
  first_name: string
  last_name: string
  birth_date: string
  member_number: string | null
  active: boolean
  source: 'csv' | 'manual'
  /** Zusatzfelder aus dem CSV-Import ({Label: Wert}); ältere Antworten ohne Feld. */
  extra?: Record<string, string>
  created_at: string
}

/** Detailansicht eines Mitglieds: alle Daten, jedes Zusatzfeld und die verknüpfte Spielerakte (falls vorhanden). */
export interface ClubMemberDetail extends ClubMember {
  updated_at: string
  player: { id: string; first_name: string; last_name: string; birth_date: string } | null
}

/** Ziel einer CSV-Spalte im Import; null = nicht importieren. */
export type MemberMappingTarget = 'first_name' | 'last_name' | 'birth_date' | 'member_number' | { extra: string } | null

/** Spaltenindex (als String) -> Ziel. */
export type MemberImportMapping = Record<string, MemberMappingTarget>

export interface ClubMemberCreateInput {
  first_name: string
  last_name: string
  birth_date: string
  member_number?: string | null
}

export interface MemberImportResult {
  rows: number
  created: number
  updated: number
  merged_in_file: number
}

const TRAINING_BASE = (orgSlug: string) => `/admin/organizations/${encodeURIComponent(orgSlug)}/training-offers`
const MEMBERS_BASE = (orgSlug: string) => `/admin/organizations/${encodeURIComponent(orgSlug)}/club-members`

async function errorCode(res: Response): Promise<string | undefined> {
  try {
    const body = await res.json() as { detail?: { code?: unknown } }
    return typeof body?.detail?.code === 'string' ? body.detail.code : undefined
  } catch {
    return undefined
  }
}

const SESSION_BLOCKED: Record<string, string> = {
  session_has_active_registrations: 'Für diesen Termin gibt es noch aktive Buchungen. Bitte zuerst die Buchungen stornieren.',
  session_has_registration_history: 'Für diesen Termin gab es schon Buchungen. Du kannst ihn nur noch absagen, nicht löschen.',
}

export async function fetchTrainingOffersAdmin(orgSlug: string, token: string): Promise<TrainingOffer[]> {
  const res = await adminFetch(TRAINING_BASE(orgSlug), token)
  if (!res.ok) throw new TrainingAdminError('Angebote konnten nicht geladen werden.')
  return res.json() as Promise<TrainingOffer[]>
}

export async function fetchTrainingOfferAdmin(orgSlug: string, offerId: string, token: string): Promise<TrainingOffer | null> {
  const res = await adminFetch(`${TRAINING_BASE(orgSlug)}/${encodeURIComponent(offerId)}`, token)
  // 422: keine gültige ID in der URL, für den Nutzer ebenfalls "nicht gefunden".
  if (res.status === 404 || res.status === 422) return null
  if (!res.ok) throw new TrainingAdminError('Angebot konnte nicht geladen werden.')
  return res.json() as Promise<TrainingOffer>
}

export async function createTrainingOfferAdmin(orgSlug: string, token: string, data: TrainingOfferCreateInput): Promise<TrainingOffer> {
  const res = await adminMutate(TRAINING_BASE(orgSlug), token, 'POST', data)
  if (res.status === 409) throw new SlugConflictError(data.slug)
  if (!res.ok) throw new TrainingAdminError('Angebot konnte nicht angelegt werden – Angaben prüfen.')
  return res.json() as Promise<TrainingOffer>
}

export async function updateTrainingOfferAdmin(orgSlug: string, offerId: string, token: string, data: TrainingOfferUpdateInput): Promise<TrainingOffer> {
  const res = await adminMutate(`${TRAINING_BASE(orgSlug)}/${encodeURIComponent(offerId)}`, token, 'PATCH', data)
  if (!res.ok) throw new TrainingAdminError('Angebot konnte nicht gespeichert werden – Angaben prüfen.')
  return res.json() as Promise<TrainingOffer>
}

export async function fetchTrainingSessionsAdmin(orgSlug: string, offerId: string, token: string): Promise<TrainingSessionAdmin[]> {
  const res = await adminFetch(`${TRAINING_BASE(orgSlug)}/${encodeURIComponent(offerId)}/sessions`, token)
  if (!res.ok) throw new TrainingAdminError('Termine konnten nicht geladen werden.')
  return res.json() as Promise<TrainingSessionAdmin[]>
}

export async function createTrainingSessionAdmin(
  orgSlug: string,
  offerId: string,
  token: string,
  data: TrainingSessionCreateInput,
): Promise<TrainingSessionAdmin> {
  const res = await adminMutate(`${TRAINING_BASE(orgSlug)}/${encodeURIComponent(offerId)}/sessions`, token, 'POST', data)
  if (res.status === 409) throw new TrainingAdminError('Zu diesem Zeitpunkt existiert bereits ein Termin für dieses Angebot.', 'session_exists')
  if (res.status === 422) {
    throw new TrainingAdminError('Termin ungültig – bitte Datum, Uhrzeit und Plätze prüfen. Während der Zeitumstellung gibt es Uhrzeiten, die nicht oder doppelt vorkommen.', 'invalid')
  }
  if (!res.ok) throw new TrainingAdminError('Termin konnte nicht angelegt werden.')
  return res.json() as Promise<TrainingSessionAdmin>
}

/** Wöchentliche Serie: ganz oder gar nicht (409 `session_exists` = es wurde nichts angelegt). */
export async function createTrainingSessionSeriesAdmin(
  orgSlug: string,
  offerId: string,
  token: string,
  data: TrainingSessionSeriesInput,
): Promise<TrainingSessionSeriesResult> {
  const res = await adminMutate(`${TRAINING_BASE(orgSlug)}/${encodeURIComponent(offerId)}/sessions/series`, token, 'POST', data)
  if (res.status === 409) {
    throw new TrainingAdminError('Mindestens ein Termin der Serie existiert bereits – es wurde nichts angelegt.', 'session_exists')
  }
  if (res.status === 422) {
    throw new TrainingAdminError('Serie ungültig – bitte Datum, Uhrzeit, Wochen und Plätze prüfen. Fällt ein Termin in die Zeitumstellung (Uhrzeit nicht oder doppelt vorhanden), wird nichts angelegt.', 'invalid')
  }
  if (!res.ok) throw new TrainingAdminError('Serie konnte nicht angelegt werden.')
  return res.json() as Promise<TrainingSessionSeriesResult>
}

export async function deleteTrainingSessionAdmin(orgSlug: string, offerId: string, sessionId: string, token: string): Promise<void> {
  const res = await adminMutate(`${TRAINING_BASE(orgSlug)}/${encodeURIComponent(offerId)}/sessions/${encodeURIComponent(sessionId)}`, token, 'DELETE')
  if (res.status === 409) {
    const code = await errorCode(res)
    throw new TrainingAdminError((code && SESSION_BLOCKED[code]) || 'Der Termin kann nicht gelöscht werden.', code)
  }
  if (!res.ok) throw new TrainingAdminError('Termin konnte nicht gelöscht werden.')
}

export async function cancelTrainingSessionAdmin(orgSlug: string, offerId: string, sessionId: string, token: string): Promise<TrainingSessionAdmin> {
  const res = await adminMutate(`${TRAINING_BASE(orgSlug)}/${encodeURIComponent(offerId)}/sessions/${encodeURIComponent(sessionId)}/cancel`, token, 'POST')
  if (res.status === 409) {
    const code = await errorCode(res)
    throw new TrainingAdminError((code && SESSION_BLOCKED[code]) || 'Der Termin kann nicht abgesagt werden.', code)
  }
  if (!res.ok) throw new TrainingAdminError('Termin konnte nicht abgesagt werden.')
  return res.json() as Promise<TrainingSessionAdmin>
}

export async function fetchSessionRegistrationsAdmin(orgSlug: string, offerId: string, sessionId: string, token: string): Promise<RegistrationAdmin[]> {
  const res = await adminFetch(`${TRAINING_BASE(orgSlug)}/${encodeURIComponent(offerId)}/sessions/${encodeURIComponent(sessionId)}/registrations`, token)
  if (!res.ok) throw new TrainingAdminError('Buchungen konnten nicht geladen werden.')
  return res.json() as Promise<RegistrationAdmin[]>
}

/** Alle Trainingsbuchungen des Vereins für die Zahlungsseite, eine Anfrage statt Angebote → Termine → Buchungen. */
export async function fetchTrainingPaymentsAdmin(orgSlug: string, token: string): Promise<TrainingPaymentSessionGroup[]> {
  const res = await adminFetch(`/admin/organizations/${encodeURIComponent(orgSlug)}/training-payments`, token)
  if (!res.ok) throw new TrainingAdminError('Trainingszahlungen konnten nicht geladen werden.')
  return res.json() as Promise<TrainingPaymentSessionGroup[]>
}

/** Angebot samt Terminen und Buchungen in einer Anfrage; `null` bei unbekanntem Angebot. */
export async function fetchTrainingOfferOverviewAdmin(orgSlug: string, offerId: string, token: string): Promise<TrainingOfferOverview | null> {
  const res = await adminFetch(`${TRAINING_BASE(orgSlug)}/${encodeURIComponent(offerId)}/overview`, token)
  // 422: keine gültige ID in der URL, für den Nutzer ebenfalls "nicht gefunden".
  if (res.status === 404 || res.status === 422) return null
  if (!res.ok) throw new TrainingAdminError('Angebot konnte nicht geladen werden.')
  return res.json() as Promise<TrainingOfferOverview>
}

export async function fetchClubMembersAdmin(orgSlug: string, token: string, filter: { q?: string; active?: boolean } = {}): Promise<ClubMember[]> {
  const params = new URLSearchParams()
  if (filter.q?.trim()) params.set('q', filter.q.trim())
  if (filter.active !== undefined) params.set('active', String(filter.active))
  const query = params.toString()
  const res = await adminFetch(`${MEMBERS_BASE(orgSlug)}${query ? `?${query}` : ''}`, token)
  if (!res.ok) throw new TrainingAdminError('Mitglieder konnten nicht geladen werden.')
  return res.json() as Promise<ClubMember[]>
}

export async function fetchClubMemberAdmin(orgSlug: string, memberId: string, token: string): Promise<ClubMemberDetail | null> {
  const res = await adminFetch(`${MEMBERS_BASE(orgSlug)}/${encodeURIComponent(memberId)}`, token)
  if (res.status === 404 || res.status === 422) return null
  if (!res.ok) throw new TrainingAdminError('Mitglied konnte nicht geladen werden.')
  return res.json() as Promise<ClubMemberDetail>
}

export async function createClubMemberAdmin(orgSlug: string, token: string, data: ClubMemberCreateInput): Promise<ClubMember> {
  const res = await adminMutate(MEMBERS_BASE(orgSlug), token, 'POST', data)
  if (res.status === 409) throw new TrainingAdminError('Dieses Mitglied ist bereits eingetragen.', 'member_exists')
  if (!res.ok) throw new TrainingAdminError('Mitglied konnte nicht gespeichert werden – Angaben prüfen.')
  return res.json() as Promise<ClubMember>
}

export async function setClubMemberActiveAdmin(orgSlug: string, memberId: string, token: string, active: boolean): Promise<ClubMember> {
  const res = await adminMutate(`${MEMBERS_BASE(orgSlug)}/${encodeURIComponent(memberId)}`, token, 'PATCH', { active })
  if (!res.ok) throw new TrainingAdminError('Status konnte nicht geändert werden.')
  return res.json() as Promise<ClubMember>
}

/** Sendet den bereits dekodierten CSV-Text. Bei Ablehnung (422/413) wird nur
 * Zeile/Feld/Code übernommen, sonst nichts aus der Antwort. */
export async function importClubMembersAdmin(orgSlug: string, token: string, csv: string, mapping?: MemberImportMapping): Promise<MemberImportResult> {
  const res = await adminMutate(`${MEMBERS_BASE(orgSlug)}/import`, token, 'POST', mapping ? { csv, mapping } : { csv })
  if (res.status === 422 || res.status === 413) {
    let errors: ImportErrorItem[] = []
    try {
      const body = await res.json() as { detail?: { errors?: unknown } }
      const raw = body?.detail?.errors
      if (Array.isArray(raw)) {
        errors = raw.flatMap(item => {
          const e = item as Partial<ImportErrorItem>
          return typeof e?.row === 'number' && typeof e.field === 'string' && typeof e.code === 'string'
            ? [{ row: e.row, field: e.field, code: e.code }]
            : []
        })
      }
    } catch {
      errors = []
    }
    throw new MemberImportError(errors)
  }
  if (!res.ok) throw new TrainingAdminError('Import fehlgeschlagen – es wurde nichts gespeichert.')
  return res.json() as Promise<MemberImportResult>
}

/** Entfernt ein Zusatzfeld (exaktes Label) bei allen Mitgliedern des Vereins. */
export async function removeClubMemberExtraFieldAdmin(orgSlug: string, token: string, label: string): Promise<{ members: number }> {
  const res = await adminMutate(`${MEMBERS_BASE(orgSlug)}/extra-fields?label=${encodeURIComponent(label)}`, token, 'DELETE')
  if (!res.ok) throw new TrainingAdminError('Zusatzfeld konnte nicht entfernt werden.')
  return res.json() as Promise<{ members: number }>
}

// --- Spielerakte (nur Admin, Kinderdaten) ---------------------------------

/** Fehler mit festem deutschem Text; enthält nie Antwortinhalte (Notiztexte, Namen). */
export class PlayerRecordError extends AdminActionError {
  constructor(message: string, public readonly field?: string) {
    super(message)
    this.name = 'PlayerRecordError'
  }
}

export type PlayerFocus = 'technik' | 'athletik' | 'taktik' | 'mental' | 'video' | 'sonstiges'
export type PlayerGoalStatus = 'offen' | 'erreicht' | 'verworfen'

export interface PlayerSummary {
  id: string
  first_name: string
  last_name: string
  birth_date: string
  age: number
  last_booking_at: string | null
  booking_count: number
  note_count: number
  open_goal_count: number
  /** Aktives Vereinsmitglied (gleicher Name + Geburtsdatum). */
  is_member?: boolean | null  // null when the members module is off
}

export interface PlayerBooking {
  registration_id: string
  camp_id: string
  kind: 'training' | 'camp'
  camp_title: string
  offer_title: string | null
  local_date: string
  local_time: string | null
  status: 'registered' | 'confirmed' | 'cancelled' | 'waitlist'
  payment_status: 'open' | 'paid' | 'partially_refunded' | 'refunded' | 'waived' | 'cancelled'
  documentation_consent: boolean | null
}

export interface PlayerNote {
  id: string
  player_id: string
  camp_id: string | null
  note_date: string
  focus: PlayerFocus[]
  body: string
  rating: number | null
  next_steps: string | null
  video_url: string | null
  created_at: string
  updated_at: string
}

export interface PlayerGoal {
  id: string
  player_id: string
  title: string
  area: PlayerFocus
  status: PlayerGoalStatus
  target_date: string | null
  created_at: string
  updated_at: string
}

export interface PlayerMeasurement {
  id: string
  player_id: string
  measured_on: string
  metric: string
  value: number
  unit: string
  note: string | null
  created_at: string
  updated_at: string
}

export interface PlayerMetric {
  metric: string
  unit: string
  /** Optional, ausdrücklich: niedriger ist besser (sonst: Zeiteinheit oder "sprint" im Namen). */
  lower_is_better?: boolean
}

export interface PlayerTrainingExercise {
  name: string
  /** 1–20 oder leer. */
  sets: number | null
  reps: string | null
  load: string | null
  rest: string | null
  note: string | null
}

export interface PlayerTrainingDay {
  name: string
  exercises: PlayerTrainingExercise[]
}

/** Trainingsplan der Akte (PlanOut): Tage mit Übungen, neueste Pläne zuerst. */
export interface PlayerTrainingPlan {
  id: string
  player_id: string
  title: string
  starts_on: string | null
  notes: string | null
  days: PlayerTrainingDay[]
  created_at: string
  updated_at: string
}

export interface PlayerTrainingPlanInput {
  title: string
  starts_on: string | null
  notes: string | null
  days: PlayerTrainingDay[]
}

export interface PlayerDetail {
  player: { id: string; first_name: string; last_name: string; birth_date: string; age: number; is_member?: boolean | null }
  bookings: PlayerBooking[]
  notes: PlayerNote[]
  goals: PlayerGoal[]
  measurements: PlayerMeasurement[]
  metrics: PlayerMetric[]
  /** Neueste zuerst. Fehlt bei älteren Backends: dann keine Pläne. */
  training_plans?: PlayerTrainingPlan[]
}

/** Notiz-Eingabe; Felder wie im Backend (`video_url` nur https). */
export interface PlayerNoteInput {
  note_date: string
  body: string
  focus: PlayerFocus[]
  rating: number | null
  next_steps: string | null
  video_url: string | null
  camp_id: string | null
}

export interface PlayerGoalInput {
  title: string
  area: PlayerFocus
  target_date: string | null
}

export interface PlayerMeasurementInput {
  measured_on: string
  metric: string
  value: number
  unit: string
  note: string | null
}

const PLAYERS_BASE = (orgSlug: string) => `/admin/organizations/${encodeURIComponent(orgSlug)}/players`
const playerPath = (orgSlug: string, playerId: string) => `${PLAYERS_BASE(orgSlug)}/${encodeURIComponent(playerId)}`

/** Backend-422 nennt nur Feld und festen Grund; hier wird daraus ein Feldname ohne Werte. */
async function validationField(res: Response): Promise<string | undefined> {
  try {
    const body = await res.json() as { detail?: { field?: unknown } }
    return typeof body?.detail?.field === 'string' ? body.detail.field : undefined
  } catch {
    return undefined
  }
}

async function playerWrite<T>(path: string, token: string, method: 'POST' | 'PATCH', body: unknown, failure: string): Promise<T> {
  const res = await adminMutate(path, token, method, body)
  if (res.status === 422) throw new PlayerRecordError(`${failure} Bitte die Eingaben prüfen.`, await validationField(res))
  if (res.status === 404) throw new PlayerRecordError('Eintrag nicht gefunden – bitte die Seite neu laden.')
  if (!res.ok) throw new PlayerRecordError(failure)
  return res.json() as Promise<T>
}

async function playerDelete(path: string, token: string, failure: string): Promise<void> {
  const res = await adminMutate(path, token, 'DELETE')
  if (res.status === 404) throw new PlayerRecordError('Eintrag nicht gefunden – bitte die Seite neu laden.')
  if (!res.ok) throw new PlayerRecordError(failure)
}

export async function fetchPlayersAdmin(orgSlug: string, token: string): Promise<PlayerSummary[]> {
  const res = await adminFetch(PLAYERS_BASE(orgSlug), token)
  if (!res.ok) throw new PlayerRecordError('Spieler konnten nicht geladen werden.')
  return res.json() as Promise<PlayerSummary[]>
}

export async function fetchPlayerAdmin(orgSlug: string, playerId: string, token: string): Promise<PlayerDetail | null> {
  const res = await adminFetch(playerPath(orgSlug, playerId), token)
  if (res.status === 404 || res.status === 422) return null
  if (!res.ok) throw new PlayerRecordError('Spielerakte konnte nicht geladen werden.')
  return res.json() as Promise<PlayerDetail>
}

export async function createPlayerNoteAdmin(orgSlug: string, playerId: string, token: string, data: PlayerNoteInput): Promise<PlayerNote> {
  return playerWrite(`${playerPath(orgSlug, playerId)}/notes`, token, 'POST', data, 'Notiz konnte nicht gespeichert werden.')
}

export async function updatePlayerNoteAdmin(orgSlug: string, playerId: string, noteId: string, token: string, data: Partial<PlayerNoteInput>): Promise<PlayerNote> {
  return playerWrite(`${playerPath(orgSlug, playerId)}/notes/${encodeURIComponent(noteId)}`, token, 'PATCH', data, 'Notiz konnte nicht gespeichert werden.')
}

export async function deletePlayerNoteAdmin(orgSlug: string, playerId: string, noteId: string, token: string): Promise<void> {
  return playerDelete(`${playerPath(orgSlug, playerId)}/notes/${encodeURIComponent(noteId)}`, token, 'Notiz konnte nicht gelöscht werden.')
}

export async function createPlayerGoalAdmin(orgSlug: string, playerId: string, token: string, data: PlayerGoalInput): Promise<PlayerGoal> {
  return playerWrite(`${playerPath(orgSlug, playerId)}/goals`, token, 'POST', data, 'Ziel konnte nicht gespeichert werden.')
}

export async function updatePlayerGoalAdmin(orgSlug: string, playerId: string, goalId: string, token: string, data: Partial<PlayerGoalInput> & { status?: PlayerGoalStatus }): Promise<PlayerGoal> {
  return playerWrite(`${playerPath(orgSlug, playerId)}/goals/${encodeURIComponent(goalId)}`, token, 'PATCH', data, 'Ziel konnte nicht geändert werden.')
}

export async function createPlayerMeasurementAdmin(orgSlug: string, playerId: string, token: string, data: PlayerMeasurementInput): Promise<PlayerMeasurement> {
  return playerWrite(`${playerPath(orgSlug, playerId)}/measurements`, token, 'POST', data, 'Messwert konnte nicht gespeichert werden.')
}

/** Deletes the whole player record (notes, goals, measurements). 409 while a booking is active. */
export async function deletePlayerRecordAdmin(orgSlug: string, playerId: string, token: string): Promise<void> {
  const res = await adminMutate(playerPath(orgSlug, playerId), token, 'DELETE')
  if (res.status === 409) throw new PlayerRecordError('Es gibt noch aktive Buchungen. Storniere oder lösche sie zuerst.')
  if (res.status === 404) throw new PlayerRecordError('Die Spielerakte gibt es nicht mehr – lade die Seite neu.')
  if (!res.ok) throw new PlayerRecordError('Spielerakte konnte nicht gelöscht werden.')
}

export async function createPlayerTrainingPlanAdmin(orgSlug: string, playerId: string, token: string, data: PlayerTrainingPlanInput): Promise<PlayerTrainingPlan> {
  return playerWrite(`${playerPath(orgSlug, playerId)}/training-plans`, token, 'POST', data, 'Trainingsplan konnte nicht gespeichert werden.')
}

export async function updatePlayerTrainingPlanAdmin(orgSlug: string, playerId: string, planId: string, token: string, data: Partial<PlayerTrainingPlanInput>): Promise<PlayerTrainingPlan> {
  return playerWrite(`${playerPath(orgSlug, playerId)}/training-plans/${encodeURIComponent(planId)}`, token, 'PATCH', data, 'Trainingsplan konnte nicht gespeichert werden.')
}

export async function deletePlayerTrainingPlanAdmin(orgSlug: string, playerId: string, planId: string, token: string): Promise<void> {
  return playerDelete(`${playerPath(orgSlug, playerId)}/training-plans/${encodeURIComponent(planId)}`, token, 'Trainingsplan konnte nicht gelöscht werden.')
}

export async function deletePlayerMeasurementAdmin(orgSlug: string, playerId: string, measurementId: string, token: string): Promise<void> {
  return playerDelete(`${playerPath(orgSlug, playerId)}/measurements/${encodeURIComponent(measurementId)}`, token, 'Messwert konnte nicht gelöscht werden.')
}

// --- Abrechnung: Rechnungsdaten, Gebühren, Stripe Express (B1/B2) ---------

export type TaxStatus = 'ust_pflichtig' | 'kleinunternehmer' | 'steuerbefreit'

export interface BillingProfile {
  legal_name: string
  street: string
  postal_code: string
  city: string
  tax_number: string | null
  vat_id: string | null
  tax_status: TaxStatus
  default_vat_rate: 7 | 19 | null
  tax_exemption_text: string | null
  invoice_number_prefix: string
  invoice_email: string
  updated_at: string
}

export type BillingProfileInput = Omit<BillingProfile, 'updated_at'>

/** 422 from the backend, reduced to the field name (never the value). */
export class BillingValidationError extends AdminActionError {
  constructor(message: string, public readonly field?: string) {
    super(message)
    this.name = 'BillingValidationError'
  }
}

/** FastAPI 422: field from `loc`, or from the "field: reason" prefix of a model rule. */
async function invalidField(res: Response): Promise<string | undefined> {
  try {
    const body = await res.json() as { detail?: Array<{ loc?: unknown[]; msg?: unknown }> }
    const first = Array.isArray(body?.detail) ? body.detail[0] : undefined
    const loc = Array.isArray(first?.loc) ? first.loc : []
    const last = loc[loc.length - 1]
    if (typeof last === 'string' && last !== 'body') return last
    const match = typeof first?.msg === 'string' ? /(?:Value error, )?([a-z_]+):/.exec(first.msg) : null
    return match?.[1]
  } catch {
    return undefined
  }
}

const billingPath = (orgSlug: string) => `/admin/organizations/${encodeURIComponent(orgSlug)}/billing-profile`
const stripePath = (orgSlug: string) => `/admin/organizations/${encodeURIComponent(orgSlug)}/payments/stripe`
const feeRulesPath = (orgSlug: string) => `/admin/platform/organizations/${encodeURIComponent(orgSlug)}/fee-rules`

export async function fetchBillingProfileAdmin(orgSlug: string, token: string): Promise<BillingProfile | null> {
  const res = await adminFetch(billingPath(orgSlug), token)
  if (!res.ok) throw new AdminActionError('Rechnungsdaten konnten nicht geladen werden.')
  return res.json() as Promise<BillingProfile | null>
}

export async function saveBillingProfileAdmin(orgSlug: string, token: string, data: BillingProfileInput): Promise<BillingProfile> {
  const res = await adminRequest(billingPath(orgSlug), token, 'PUT', data)
  if (res.status === 422) throw new BillingValidationError('Bitte prüfe die markierten Angaben.', await invalidField(res))
  if (!res.ok) throw new AdminActionError('Rechnungsdaten konnten nicht gespeichert werden.')
  return res.json() as Promise<BillingProfile>
}

export interface StripePaymentStatus {
  state: 'not_set_up' | 'incomplete' | 'awaiting_approval' | 'active'
  /** Platform owner's per-club switch (online_payment_enabled). */
  platform_enabled: boolean
  charges_enabled: boolean
  payouts_enabled: boolean
  details_submitted: boolean
  requirements_due: number
  synced_at: string | null
  legacy_account_linked: boolean
  legacy_active: boolean
  /** platform: CampsPilot collects on its own Stripe account (no club account). direct_fee: Managed Risk direct charge with platform fee; destination: B2 Express (staging); direct: legacy Standard account. */
  online_payment_mode: 'direct_fee' | 'destination' | 'direct' | 'platform' | null
  account_kind?: 'direct_fee' | 'destination' | null
  service_ready: boolean
  /** platform (default): CampsPilot collects; connect: the club's own Stripe account. */
  payment_route?: 'platform' | 'connect'
}

export async function fetchStripePaymentStatusAdmin(orgSlug: string, token: string): Promise<StripePaymentStatus> {
  const res = await adminFetch(stripePath(orgSlug), token)
  if (!res.ok) throw new AdminActionError('Zahlungsstatus konnte nicht geladen werden.')
  return res.json() as Promise<StripePaymentStatus>
}

/** 409 from the Stripe setup endpoints carries Stripe's own reason (config problem in the dashboard). */
async function stripeSetupError(res: Response, fallback: string): Promise<AdminActionError> {
  if (res.status === 409) {
    const body = await res.json().catch(() => null) as { detail?: unknown } | null
    if (body && typeof body.detail === 'string' && body.detail.trim()) return new AdminActionError(body.detail)
  }
  return new AdminActionError(fallback)
}

export async function syncStripePaymentStatusAdmin(orgSlug: string, token: string): Promise<StripePaymentStatus> {
  const res = await adminMutate(`${stripePath(orgSlug)}/sync`, token, 'POST')
  if (!res.ok) throw await stripeSetupError(res, 'Status konnte gerade nicht bei Stripe abgefragt werden.')
  return res.json() as Promise<StripePaymentStatus>
}

const STRIPE_ONBOARDING_PREFIXES = ['https://connect.stripe.com/', 'https://accounts.stripe.com/']

/** Returns the single-use Stripe onboarding URL. */
/** Platform owner: switch online payment for one club on or off. */
export async function setOnlinePaymentEnabledAdmin(orgSlug: string, token: string, enabled: boolean): Promise<StripePaymentStatus> {
  const res = await adminMutate(`/admin/platform/organizations/${encodeURIComponent(orgSlug)}/online-payment`, token, 'PATCH', { enabled })
  if (!res.ok) throw new AdminActionError('Online-Zahlung konnte nicht umgeschaltet werden.')
  return res.json() as Promise<StripePaymentStatus>
}

/** Platform owner: choose how this club's online payments run. */
export async function setPaymentRouteAdmin(orgSlug: string, token: string, route: 'platform' | 'connect'): Promise<StripePaymentStatus> {
  const res = await adminMutate(`/admin/platform/organizations/${encodeURIComponent(orgSlug)}/payment-route`, token, 'PATCH', { route })
  if (!res.ok) throw new AdminActionError('Zahlungsweg konnte nicht geändert werden.')
  return res.json() as Promise<StripePaymentStatus>
}

export async function startStripeOnboardingAdmin(
  orgSlug: string, token: string, businessType: 'company' | 'non_profit',
): Promise<string> {
  const res = await adminMutate(`${stripePath(orgSlug)}/onboarding`, token, 'POST', { business_type: businessType })
  if (!res.ok) throw await stripeSetupError(res, 'Stripe-Einrichtung konnte nicht gestartet werden. Bitte versuch es gleich noch einmal.')
  const body = await res.json() as { url?: unknown }
  // v1 account links use connect.stripe.com, v2 account links accounts.stripe.com.
  if (typeof body.url !== 'string' || !STRIPE_ONBOARDING_PREFIXES.some(prefix => (body.url as string).startsWith(prefix))) {
    throw new AdminActionError('Stripe hat keinen gültigen Link geliefert.')
  }
  return body.url
}

export type FeePlan = 'starter' | 'verein' | 'individuell'

export interface FeeRule {
  id: string | null
  plan: FeePlan
  percent: string
  fixed_cents: number | null
  min_fee_cents: number | null
  /** Resolved monthly base fee in cents (own value or plan default). */
  monthly_fee_cents?: number
  valid_from: string | null
  note: string | null
  created_at: string | null
  created_by_email: string | null
}

export interface FeeRules {
  current: FeeRule
  history: FeeRule[]
}

export interface FeeRuleInput {
  plan: FeePlan
  percent: string | null
  fixed_cents: number | null
  min_fee_cents: number | null
  /** null = plan default (Starter 0 €, Verein 24,90 €, Individuell 0 €). */
  monthly_fee_cents: number | null
  valid_from: string
  note: string | null
}

export interface FeeTotals {
  bookings: number
  fee_cents: number
  fee_refunded_cents: number
  fee_net_cents: number
}

export interface FeeMonth {
  month: string
  /** Base fee of the rule valid on the last day of the month (today in the running month). */
  monthly_fee_cents: number
  /** Booking fees net of refunds + base fee. */
  total_cents: number
  collected: FeeTotals
  not_collected: FeeTotals
  bookings: Array<{ registration_id: string; camp_title: string; fee_cents: number; fee_net_cents: number }>
  refunds_in_month: { collected_fee_refunded_cents: number; not_collected_fee_refunded_cents: number; refunded_cents: number; events: number }
}

export async function fetchFeeMonthAdmin(orgSlug: string, token: string, month: string): Promise<FeeMonth> {
  const res = await adminFetch(`/admin/platform/organizations/${encodeURIComponent(orgSlug)}/fees?month=${encodeURIComponent(month)}`, token)
  if (!res.ok) throw new AdminActionError('Monatsübersicht konnte nicht geladen werden.')
  return res.json() as Promise<FeeMonth>
}

export interface PayoutBooking {
  date: string
  camp_title: string
  amount_cents: number
  fee_cents: number
}

/** A refund booked in this month, whatever month the payment was made in. */
export interface PayoutRefund {
  date: string
  camp_title: string
  refund_cents: number
  fee_returned_cents: number
}

/** Money that arrived but was not booked as paid: needs a human decision. */
export interface PayoutReview {
  date: string
  camp_title: string | null
  amount_cents: number | null
  reason: string
}

export interface PayoutMonth {
  month: string
  paid_cents: number
  refunded_cents: number
  fee_cents: number
  payout_cents: number
  iban: string | null
  bookings: PayoutBooking[]
  refunds: PayoutRefund[]
  review: PayoutReview[]
  /** payout_cents < 0: settled with the next month. */
  carry_over: boolean
  payout: { payout_cents: number; paid_at: string; reference: string } | null
  changed_since_paid: boolean
}

/** Owner only: platform payments of one club and month (what the platform owes the club). */
export async function fetchPayoutsAdmin(orgSlug: string, token: string, month: string): Promise<PayoutMonth> {
  const res = await adminFetch(`/admin/platform/organizations/${encodeURIComponent(orgSlug)}/payouts?month=${encodeURIComponent(month)}`, token)
  if (!res.ok) throw new AdminActionError('Auszahlungen konnten nicht geladen werden.')
  return res.json() as Promise<PayoutMonth>
}

export async function markPayoutPaidAdmin(
  orgSlug: string, token: string, month: string, data: { paid_at: string; reference: string },
): Promise<PayoutMonth> {
  const res = await adminMutate(`/admin/platform/organizations/${encodeURIComponent(orgSlug)}/payouts/${encodeURIComponent(month)}/mark-paid`, token, 'POST', data)
  if (res.status === 409) {
    const body = await res.json().catch(() => null) as { detail?: unknown } | null
    throw new AdminActionError(typeof body?.detail === 'string' ? body.detail : 'Auszahlung kann nicht markiert werden.')
  }
  if (!res.ok) throw new AdminActionError('Auszahlung konnte nicht gespeichert werden.')
  return res.json() as Promise<PayoutMonth>
}

export async function fetchFeeRulesAdmin(orgSlug: string, token: string): Promise<FeeRules> {
  const res = await adminFetch(feeRulesPath(orgSlug), token)
  if (!res.ok) throw new AdminActionError('Gebühren konnten nicht geladen werden.')
  return res.json() as Promise<FeeRules>
}

export async function createFeeRuleAdmin(orgSlug: string, token: string, data: FeeRuleInput): Promise<FeeRules> {
  const res = await adminMutate(feeRulesPath(orgSlug), token, 'POST', data)
  if (res.status === 422) throw new BillingValidationError('Bitte die Gebührenangaben prüfen.', await invalidField(res))
  if (!res.ok) throw new AdminActionError('Gebühr konnte nicht gespeichert werden.')
  return res.json() as Promise<FeeRules>
}

// --- Elternrechnungen (B3) -------------------------------------------------

export interface Invoice {
  id: string
  number: string
  kind: 'invoice' | 'storno'
  issue_date: string
  gross_cents: number
  net_cents: number
  vat_cents: number
  recipient_name: string
  description: string
  cancels_number: string | null
  registration_token: string | null
  sent_at: string | null
  send_error: string | null
}

export interface InvoiceOpenWork {
  /** Paid bookings without invoice (of which: master data missing / failed run). */
  invoices: number
  missing_profile: number
  failed: number
  stornos: number
  unsent_mails: number
  total: number
}

export interface InvoiceList {
  billing_profile_complete: boolean
  invoices: Invoice[]
  /** reason: missing_billing_profile | error | not_created */
  pending: { registration_token: string; camp_title: string; reason: string }[]
  open: InvoiceOpenWork
}

export interface RegistrationInvoices {
  invoices: Invoice[]
  pending_reason: string | null
  can_create: boolean
  refund: { possible: boolean; remaining_cents: number }
}

const orgPath = (orgSlug: string) => `/admin/organizations/${encodeURIComponent(orgSlug)}`

export async function fetchInvoicesAdmin(orgSlug: string, token: string): Promise<InvoiceList> {
  const res = await adminFetch(`${orgPath(orgSlug)}/invoices`, token)
  if (!res.ok) throw new AdminActionError('Rechnungen konnten nicht geladen werden.')
  return res.json() as Promise<InvoiceList>
}

export async function fetchRegistrationInvoicesAdmin(orgSlug: string, registrationToken: string, token: string): Promise<RegistrationInvoices> {
  const res = await adminFetch(`${orgPath(orgSlug)}/registrations/${encodeURIComponent(registrationToken)}/invoices`, token)
  if (!res.ok) throw new AdminActionError('Rechnungen konnten nicht geladen werden.')
  return res.json() as Promise<RegistrationInvoices>
}

export async function resendInvoiceAdmin(orgSlug: string, invoiceId: string, token: string): Promise<Invoice> {
  const res = await adminMutate(`${orgPath(orgSlug)}/invoices/${encodeURIComponent(invoiceId)}/resend`, token, 'POST')
  if (!res.ok) throw new AdminActionError('Die E-Mail konnte nicht versendet werden. Bitte versuch es später noch einmal.')
  return res.json() as Promise<Invoice>
}

export async function createRegistrationInvoiceAdmin(orgSlug: string, registrationToken: string, token: string): Promise<Invoice> {
  const res = await adminMutate(`${orgPath(orgSlug)}/registrations/${encodeURIComponent(registrationToken)}/invoice`, token, 'POST')
  if (res.status === 409) {
    const body = await res.json().catch(() => null) as { detail?: { code?: string } } | null
    throw new AdminActionError(body?.detail?.code === 'missing_billing_profile'
      ? 'Rechnung ausstehend – Rechnungsdaten fehlen. Trag sie unter Einstellungen ein.'
      : 'Für diese Buchung kann keine Rechnung erstellt werden.')
  }
  if (!res.ok) throw new AdminActionError('Rechnung konnte nicht erstellt werden.')
  return res.json() as Promise<Invoice>
}

export interface GenerateInvoicesResult {
  created: number
  stornos: number
  blocked: number
  failed: number
  remaining: number
}

export async function generatePendingInvoicesAdmin(orgSlug: string, token: string): Promise<GenerateInvoicesResult> {
  const res = await adminMutate(`${orgPath(orgSlug)}/invoices/generate-pending`, token, 'POST')
  if (!res.ok) throw new AdminActionError('Rechnungen konnten nicht erzeugt werden.')
  return res.json() as Promise<GenerateInvoicesResult>
}

/** Online refund through the platform. requestId makes a double submit one refund. */
export async function refundRegistrationAdmin(
  orgSlug: string, registrationToken: string, token: string, requestId: string, amountCents: number | null,
): Promise<{ status: string; amount_cents: number }> {
  const res = await adminMutate(`${orgPath(orgSlug)}/registrations/${encodeURIComponent(registrationToken)}/refund`, token, 'POST', {
    request_id: requestId, ...(amountCents === null ? {} : { amount_cents: amountCents }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { detail?: unknown } | null
    throw new AdminActionError(typeof body?.detail === 'string' ? body.detail : 'Erstattung fehlgeschlagen.')
  }
  return res.json() as Promise<{ status: string; amount_cents: number }>
}


// --- Vertrieb (CRM) -------------------------------------------------------
// Rechte prüft ausschließlich das Backend (/sales, app/routers/sales.py):
// Vertriebler sehen nur eigene Leads, Vertriebsleiter alle, Owner zusätzlich
// Konten und Import. Das Frontend blendet nur aus.

export type LeadStatus = 'neu' | 'kontaktiert' | 'gespraech' | 'demo' | 'angebot' | 'gewonnen' | 'verloren'
export type LeadKind = 'verein' | 'fussballschule' | 'sonstige'
export type SalesRole = 'sales_rep' | 'sales_lead'

export interface SalesMe {
  user_id: string
  email: string | null
  role: 'owner' | SalesRole
  can_manage: boolean
}

export interface SalesLead {
  id: string
  name: string
  kind: LeadKind
  city: string | null
  website: string | null
  contact_name: string | null
  phone: string | null
  email: string | null
  fit: 'A' | 'B' | 'C' | null
  source_url: string | null
  status: LeadStatus
  owner_user_id: string | null
  owner_name: string | null
  next_action_at: string | null
  created_at: string
  updated_at: string
}

export interface SalesActivity {
  id: string
  kind: 'angelegt' | 'notiz' | 'status' | 'zuweisung'
  body: string | null
  actor_name: string | null
  created_at: string
}

export interface SalesLeadDetail extends SalesLead {
  activities: SalesActivity[]
}

export interface SalesMember {
  user_id: string
  email: string | null
  role: SalesRole
  display_name: string
  active: boolean
  created_at: string
  invited?: boolean | null
  invite_mail_sent?: boolean | null
}

export interface SalesTeamOverview {
  members: {
    user_id: string
    display_name: string
    role: SalesRole
    active: boolean
    total: number
    open: number
    won: number
    overdue: number
    by_status: Partial<Record<LeadStatus, number>>
    last_activity_at: string | null
  }[]
  funnel: Partial<Record<LeadStatus, number>>
  unassigned_open: number
}

export interface LeadImportResult {
  created: number
  duplicates: number
  invalid: number
  unknown_columns: string[]
  dry_run: boolean
}

/** null = Konto hat keinen Vertriebszugang (403). */
export async function fetchSalesMe(token: string): Promise<SalesMe | null> {
  const res = await adminFetch('/sales/me', token)
  if (res.status === 403) return null
  if (!res.ok) throw new AdminActionError('Vertrieb konnte nicht geladen werden')
  return res.json() as Promise<SalesMe>
}

export async function fetchSalesLeads(
  token: string,
  opts: { view?: 'mine' | 'all' | 'unassigned'; status?: LeadStatus; ownerUserId?: string; openOnly?: boolean } = {},
): Promise<SalesLead[]> {
  const q = new URLSearchParams()
  if (opts.view) q.set('view', opts.view)
  if (opts.status) q.set('status_filter', opts.status)
  if (opts.ownerUserId) q.set('owner_user_id', opts.ownerUserId)
  if (opts.openOnly) q.set('open_only', 'true')
  const res = await adminFetch(`/sales/leads${q.size ? `?${q}` : ''}`, token)
  if (!res.ok) throw new AdminActionError('Leads konnten nicht geladen werden')
  return res.json() as Promise<SalesLead[]>
}

export async function fetchSalesLead(token: string, id: string): Promise<SalesLeadDetail | null> {
  const res = await adminFetch(`/sales/leads/${encodeURIComponent(id)}`, token)
  if (res.status === 404 || res.status === 422) return null
  if (!res.ok) throw new AdminActionError('Lead konnte nicht geladen werden')
  return res.json() as Promise<SalesLeadDetail>
}

export async function createSalesLead(token: string, body: Record<string, unknown>): Promise<SalesLead> {
  const res = await adminMutate('/sales/leads', token, 'POST', body)
  if (res.status === 422) throw new AdminActionError('Bitte Eingaben prüfen (z. B. E-Mail oder Web-Adresse).')
  if (!res.ok) throw new AdminActionError('Lead konnte nicht angelegt werden')
  return res.json() as Promise<SalesLead>
}

export async function updateSalesLead(token: string, id: string, body: Record<string, unknown>): Promise<SalesLead> {
  const res = await adminMutate(`/sales/leads/${encodeURIComponent(id)}`, token, 'PATCH', body)
  if (res.status === 404) throw new AdminActionError('Lead nicht gefunden oder nicht mehr dir zugeordnet.')
  if (res.status === 422) throw new AdminActionError('Bitte Eingaben prüfen (z. B. E-Mail oder Web-Adresse).')
  if (!res.ok) throw new AdminActionError('Änderung konnte nicht gespeichert werden')
  return res.json() as Promise<SalesLead>
}

export async function assignSalesLead(token: string, id: string, ownerUserId: string | null): Promise<SalesLead> {
  const res = await adminMutate(`/sales/leads/${encodeURIComponent(id)}/assign`, token, 'POST', { owner_user_id: ownerUserId })
  if (res.status === 422) throw new AdminActionError('Diese Person ist kein aktives Vertriebskonto.')
  if (!res.ok) throw new AdminActionError('Zuweisung konnte nicht gespeichert werden')
  return res.json() as Promise<SalesLead>
}

export async function fetchSalesTeam(token: string): Promise<SalesTeamOverview> {
  const res = await adminFetch('/sales/team', token)
  if (!res.ok) throw new AdminActionError('Team-Übersicht konnte nicht geladen werden')
  return res.json() as Promise<SalesTeamOverview>
}

export async function fetchSalesAssignees(token: string): Promise<SalesMember[]> {
  const res = await adminFetch('/sales/assignees', token)
  if (!res.ok) throw new AdminActionError('Vertriebsteam konnte nicht geladen werden')
  return res.json() as Promise<SalesMember[]>
}

export async function fetchSalesMembers(token: string): Promise<SalesMember[]> {
  const res = await adminFetch('/sales/members', token)
  if (!res.ok) throw new AdminActionError('Vertriebskonten konnten nicht geladen werden')
  return res.json() as Promise<SalesMember[]>
}

export async function addSalesMember(token: string, body: { email: string; display_name: string; role: SalesRole }): Promise<SalesMember> {
  const res = await adminMutate('/sales/members', token, 'POST', body)
  if (res.status === 422) throw new AdminActionError('Bitte E-Mail-Adresse und Namen prüfen.')
  if (!res.ok) throw new AdminActionError('Vertriebskonto konnte nicht angelegt werden')
  return res.json() as Promise<SalesMember>
}

export async function updateSalesMember(token: string, userId: string, body: { role?: SalesRole; active?: boolean }): Promise<SalesMember> {
  const res = await adminMutate(`/sales/members/${encodeURIComponent(userId)}`, token, 'PATCH', body)
  if (!res.ok) throw new AdminActionError('Vertriebskonto konnte nicht geändert werden')
  return res.json() as Promise<SalesMember>
}

export async function importSalesLeads(token: string, csv: string, dryRun: boolean): Promise<LeadImportResult> {
  const res = await adminMutate('/sales/leads/import', token, 'POST', { csv, dry_run: dryRun })
  if (res.status === 422) {
    let detail = 'Datei konnte nicht gelesen werden.'
    try {
      const body = (await res.json()) as { detail?: unknown }
      if (typeof body.detail === 'string') detail = body.detail
    } catch { /* keep default */ }
    throw new AdminActionError(detail)
  }
  if (!res.ok) throw new AdminActionError('Import fehlgeschlagen')
  return res.json() as Promise<LeadImportResult>
}
