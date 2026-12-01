'use server'

import { readRegistrationQuestions } from '../config/registrationQuestions'
import { revalidatePath } from 'next/cache'
import { getValidAccessToken } from '../../../lib/supabaseServer'
import { CAMP_STATUSES } from '../../../lib/i18n/de'
import { isValidWebsiteUrl } from '../../../lib/websiteUrl'
import { parseZonedDateTime } from '../../../lib/dateTimeInput'
import { createCampAdmin, PlanCampLimitError, SlugConflictError, updateCampAdmin, updateOrganizationAdmin, type CampAdmin, type CampConfigUpdate } from '../../../lib/saasAdminApi'

export interface ConfigActionState {
  error: string | null
  saved: boolean
  /** Nur von updateCampConfigAction gesetzt: der Status, der bei Erfolg
   * tatsächlich persistiert wurde. Wird von CampConfigForm statt der
   * `camp`-Prop als Erfolgs-Quelle genutzt (Bug, gefunden im Review):
   * `camp` kommt aus einer separaten, späteren Revalidierung — im Render,
   * in dem `state.saved` erstmals true wird, ist `camp.status` noch der
   * ALTE Wert von vor dem Save. Nur der Server-Roundtrip selbst kennt in
   * diesem Moment zuverlässig den neuen Stand. */
  status?: 'draft' | 'published' | 'closed' | 'archived'
  camp?: CampAdmin
}

function str(formData: FormData, key: string): string | undefined {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim() : undefined
}

/** Leerer String -> null (Feld bewusst gelöscht), nicht "nicht mitgeschickt"
 * — ein Konfigurationsformular schickt immer alle seine Felder mit, auch
 * leere (anders als ein PATCH-Client, der nur geänderte Felder sendet). */
function optionalStr(formData: FormData, key: string): string | null {
  const value = str(formData, key)
  return value ? value : null
}

export async function updateOrganizationConfigAction(
  orgSlug: string,
  _prev: ConfigActionState,
  formData: FormData,
): Promise<ConfigActionState> {
  const token = await getValidAccessToken()
  if (!token) return { error: 'Sitzung abgelaufen – bitte neu anmelden.', saved: false }

  const name = str(formData, 'name')
  const contactEmail = str(formData, 'contact_email')
  if (!name || !contactEmail) {
    return { error: 'Vereinsname und Kontakt-E-Mail dürfen nicht leer sein.', saved: false }
  }

  // Keep PATCH omission distinct from explicitly clearing the list.
  const questionsRaw = str(formData, 'registration_questions')
  const parsed = questionsRaw === undefined ? undefined : readRegistrationQuestions(questionsRaw)
  if (parsed?.error) return { error: parsed.error, saved: false }
  const registrationQuestions = parsed?.questions
  // Only the two known values; anything else leaves the stored mode untouched.
  const modeRaw = str(formData, 'participant_mode')
  const participantMode = modeRaw === 'guardian' || modeRaw === 'self' ? modeRaw : undefined
  // Eigene Website: only sent when the form has the field (empty -> null clears it).
  const websiteUrl = formData.has('website_url') ? optionalStr(formData, 'website_url') : undefined
  if (websiteUrl && !isValidWebsiteUrl(websiteUrl)) {
    return { error: 'Eigene Website: bitte die vollständige Adresse mit https:// eintragen.', saved: false }
  }

  try {
    await updateOrganizationAdmin(orgSlug, token, {
      name,
      contact_email: contactEmail,
      legal_name: optionalStr(formData, 'legal_name'),
      legal_address: optionalStr(formData, 'legal_address'),
      contact_phone: optionalStr(formData, 'contact_phone'),
      contact_person_name: optionalStr(formData, 'contact_person_name'),
      logo_url: optionalStr(formData, 'logo_url'),
      primary_color: optionalStr(formData, 'primary_color'),
      iban: optionalStr(formData, 'iban'),
      intro_heading: optionalStr(formData, 'intro_heading'),
      intro_text: optionalStr(formData, 'intro_text'),
      hero_image_url: optionalStr(formData, 'hero_image_url'),
      trainer_image_url: optionalStr(formData, 'trainer_image_url'),
      trainer_text: optionalStr(formData, 'trainer_text'),
      terms_text: optionalStr(formData, 'terms_text'),
      ...(registrationQuestions != null && { registration_questions: registrationQuestions }),
      ...(participantMode && { participant_mode: participantMode }),
      ...(websiteUrl !== undefined && { website_url: websiteUrl }),
    })
  } catch {
    return { error: 'Konnte nicht gespeichert werden – Angaben prüfen und erneut versuchen.', saved: false }
  }

  revalidatePath(`/pilot/${orgSlug}`, 'layout')
  revalidatePath(`/platform/${orgSlug}`)
  return { error: null, saved: true }
}

export interface PublishActionState {
  error: string | null
}

/** Eigene, kleine Aktion statt Wiederverwendung von
 * updateOrganizationConfigAction — Veröffentlichen/Zurückziehen ist ein
 * bewusster Ein-Klick-Schalter (siehe Auftrag "bewusste Veröffentlichung"),
 * kein Nebeneffekt eines vollen Formular-Speicherns mit allen anderen
 * Stammdaten-Feldern im selben Request. */
export async function setOrganizationPublishedAction(
  orgSlug: string,
  published: boolean,
  _prev: PublishActionState,
  _formData: FormData,
): Promise<PublishActionState> {
  const token = await getValidAccessToken()
  if (!token) return { error: 'Sitzung abgelaufen – bitte neu anmelden.' }

  try {
    await updateOrganizationAdmin(orgSlug, token, { site_published: published })
  } catch {
    return { error: 'Konnte nicht gespeichert werden – erneut versuchen.' }
  }

  revalidatePath(`/pilot/${orgSlug}`, 'layout')
  revalidatePath(`/platform/${orgSlug}`)
  revalidatePath('/platform')
  return { error: null }
}

const CAMP_STATUS_SET: ReadonlySet<string> = new Set(CAMP_STATUSES)

export async function updateCampConfigAction(
  orgSlug: string,
  campSlug: string,
  _prev: ConfigActionState,
  formData: FormData,
): Promise<ConfigActionState> {
  const token = await getValidAccessToken()
  if (!token) return { error: 'Sitzung abgelaufen – bitte neu anmelden.', saved: false }

  const title = str(formData, 'title')
  const startDate = str(formData, 'start_date')
  const endDate = str(formData, 'end_date')
  const ageMinRaw = str(formData, 'age_min')
  const ageMaxRaw = str(formData, 'age_max')
  const capacityRaw = str(formData, 'capacity')
  const priceEurosRaw = str(formData, 'price_euros')
  const status = str(formData, 'status')

  if (!title || !startDate || !endDate || !ageMinRaw || !ageMaxRaw || !capacityRaw || !priceEurosRaw || !status) {
    return { error: 'Bitte alle Pflichtfelder ausfüllen.', saved: false }
  }
  if (!CAMP_STATUS_SET.has(status)) {
    return { error: 'Ungültiger Status.', saved: false }
  }

  const ageMin = Number(ageMinRaw)
  const ageMax = Number(ageMaxRaw)
  const capacity = Number(capacityRaw)
  const priceEuros = Number(priceEurosRaw.replace(',', '.'))
  if (![ageMin, ageMax, capacity, priceEuros].every(Number.isFinite)) {
    return { error: 'Zahlenfelder bitte ohne Sonderzeichen eingeben.', saved: false }
  }
  // Optional member price: empty field = one price for everyone.
  const memberEurosRaw = formData.has('price_member_euros') ? str(formData, 'price_member_euros') : undefined
  const memberEuros = memberEurosRaw ? Number(memberEurosRaw.replace(',', '.')) : null
  if (memberEuros !== null && !Number.isFinite(memberEuros)) {
    return { error: 'Zahlenfelder bitte ohne Sonderzeichen eingeben.', saved: false }
  }
  if (memberEuros !== null && memberEuros > priceEuros) {
    return { error: 'Der Mitgliederpreis darf nicht höher sein als der normale Preis.', saved: false }
  }

  const includesRaw = str(formData, 'includes')
  const includes = includesRaw
    ? includesRaw
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean)
    : null

  let updatedCamp: CampAdmin
  try {
    updatedCamp = await updateCampAdmin(orgSlug, campSlug, token, {
      title,
      start_date: startDate,
      end_date: endDate,
      registration_start: parseZonedDateTime(formData.get('registration_start')),
      registration_end: parseZonedDateTime(formData.get('registration_end')),
      age_min: ageMin,
      age_max: ageMax,
      capacity,
      price_cents: Math.round(priceEuros * 100),
      ...(memberEurosRaw !== undefined ? { price_member_cents: memberEuros === null ? null : Math.round(memberEuros * 100) } : {}),
      ...(str(formData, 'currency') ? { currency: str(formData, 'currency') } : {}),
      location: optionalStr(formData, 'location'),
      care_info: optionalStr(formData, 'care_info'),
      meals_info: optionalStr(formData, 'meals_info'),
      includes,
      status: status as 'draft' | 'published' | 'closed' | 'archived',
    })
  } catch (err) {
    // Plan limit: the backend message tells the admin what to do (Paket wechseln).
    if (err instanceof PlanCampLimitError) return { error: err.message, saved: false }
    return { error: 'Konnte nicht gespeichert werden – Angaben prüfen und erneut versuchen.', saved: false }
  }

  revalidatePath(`/pilot/${orgSlug}`, 'layout')
  return { error: null, saved: true, status: updatedCamp.status, camp: updatedCamp }
}

export interface CampCreateActionState {
  error: string | null
  /** Set on success: the new camp's configuration page, opened with a full page load. */
  redirectTo?: string
}

/** Anders als updateCampConfigAction: braucht `slug` (Pflichtfeld bei
 * POST, bei PATCH bewusst kein Feld — siehe CampConfigUpdate) und leitet
 * bei Erfolg direkt in die frische Camp-Konfiguration weiter, statt nur
 * ein saved:true zurückzugeben — es gibt noch keine Seite, auf der man
 * "geblieben" sein könnte. */
export async function createCampAction(
  orgSlug: string,
  _prev: CampCreateActionState,
  formData: FormData,
): Promise<CampCreateActionState> {
  const token = await getValidAccessToken()
  if (!token) return { error: 'Sitzung abgelaufen – bitte neu anmelden.' }

  const slug = str(formData, 'slug')
  const title = str(formData, 'title')
  const startDate = str(formData, 'start_date')
  const endDate = str(formData, 'end_date')
  const ageMinRaw = str(formData, 'age_min')
  const ageMaxRaw = str(formData, 'age_max')
  const capacityRaw = str(formData, 'capacity')
  const priceEurosRaw = str(formData, 'price_euros')

  if (!slug || !title || !startDate || !endDate || !ageMinRaw || !ageMaxRaw || !capacityRaw || !priceEurosRaw) {
    return { error: 'Bitte alle Pflichtfelder ausfüllen.' }
  }

  const ageMin = Number(ageMinRaw)
  const ageMax = Number(ageMaxRaw)
  const capacity = Number(capacityRaw)
  const priceEuros = Number(priceEurosRaw.replace(',', '.'))
  if (![ageMin, ageMax, capacity, priceEuros].every(Number.isFinite)) {
    return { error: 'Zahlenfelder bitte ohne Sonderzeichen eingeben.' }
  }

  const duplicate = str(formData, 'duplicate') === '1'
  let details: CampConfigUpdate | undefined
  if (duplicate) {
    try {
      const currency = str(formData, 'currency')
      if (!currency || !/^[A-Z]{3}$/.test(currency)) return { error: 'Bitte eine gültige Währung eingeben.' }
      const includes = (str(formData, 'includes') ?? '').split('\n').map(line => line.trim()).filter(Boolean)
      const memberRaw = str(formData, 'price_member_euros')
      const memberEuros = memberRaw ? Number(memberRaw.replace(',', '.')) : null
      if (memberEuros !== null && (!Number.isFinite(memberEuros) || memberEuros > priceEuros)) {
        return { error: 'Der Mitgliederpreis darf nicht höher sein als der normale Preis.' }
      }
      details = {
        currency,
        price_member_cents: memberEuros === null ? null : Math.round(memberEuros * 100),
        registration_start: parseZonedDateTime(formData.get('registration_start')),
        registration_end: parseZonedDateTime(formData.get('registration_end')),
        location: optionalStr(formData, 'location'),
        care_info: optionalStr(formData, 'care_info'),
        meals_info: optionalStr(formData, 'meals_info'),
        includes: includes.length || str(formData, 'includes_null') !== '1' ? includes : null,
        status: 'draft',
      }
    } catch {
      return { error: 'Bitte prüf die Anmeldezeiten.' }
    }
  }

  let createdCamp: CampAdmin
  try {
    createdCamp = await createCampAdmin(orgSlug, token, {
      slug,
      title,
      start_date: startDate,
      end_date: endDate,
      age_min: ageMin,
      age_max: ageMax,
      capacity,
      price_cents: Math.round(priceEuros * 100),
      status: 'draft',
    })
  } catch (err) {
    if (err instanceof PlanCampLimitError) return { error: err.message }
    if (err instanceof SlugConflictError) {
      return { error: `Die Web-Adresse „${slug}“ ist bereits vergeben – wähle eine andere.` }
    }
    return { error: 'Camp konnte nicht angelegt werden – Angaben prüfen und erneut versuchen.' }
  }

  let copyIncomplete = false
  if (details) {
    try {
      await updateCampAdmin(orgSlug, createdCamp.slug, token, details)
    } catch {
      // The draft already exists. Open it instead of inviting another POST.
      copyIncomplete = true
    }
  }
  revalidatePath(`/pilot/${orgSlug}`, 'layout')
  const result = duplicate ? `duplicate=${copyIncomplete ? 'incomplete' : '1'}` : 'created=1'
  // The form opens this with a full page load instead of a server-action redirect:
  // after the soft redirect the next action on the new page ("Camp veröffentlichen")
  // could stay pending forever although it was saved (about 1 in 8 under CPU load).
  return { error: null, redirectTo: `/pilot/${orgSlug}/camps/${createdCamp.slug}/konfiguration?${result}` }
}
