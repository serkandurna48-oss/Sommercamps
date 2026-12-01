"""
Platform-admin request/response models.

Kept separate from app/schemas.py on purpose: that file's docstring frames
it as "every field returned to a client" (the public allowlist) — mixing
admin-only fields (id, plan_status, status) into it would blur that
guarantee. Nothing here is ever reachable without app/auth_deps.py's
require_platform_owner or require_org_access dependency.
"""

from __future__ import annotations

import re
import unicodedata
from datetime import date, datetime
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from .name_validation import validate_name_text, validate_people_list

from app.schemas import ParticipantMode, RegistrationCreated, RegistrationQuestion

# Mirrors chk_organizations_slug_format / chk_camps_slug_format in
# supabase/migrations/20260917133748_create_saas_schema_v1.sql — validated
# here too so a bad slug fails fast with a readable 422 instead of a raw
# psycopg2 CheckViolation surfacing as a 500.
_SLUG_RE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
# Mirrors chk_organizations_primary_color_format.
_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
# Mirrors chk_camps_currency_format.
_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")
# Mirrors chk_organizations_iban_format (migration 20260922143506).
_IBAN_RE = re.compile(r"^[A-Z]{2}[0-9A-Z]{13,32}$")


def _check_image_url(value: Optional[str]) -> Optional[str]:
    """Allow empty, https://, or an absolute path starting with / (not //).
    Rejects javascript:, data:, http://, protocol-relative //, and paths with .."""
    if not value:
        return None
    if " " in value or "\t" in value or "\n" in value:
        raise ValueError("image URL must not contain whitespace")
    if value.startswith("https://"):
        return value
    if value.startswith("/") and not value.startswith("//") and ".." not in value:
        return value
    raise ValueError(
        "image URL must be an https:// URL or an absolute path like /clubs/example/logo.png "
        "(not //, not containing ..)"
    )

# Eigene Website: mirrors chk_organizations_website_url
# (migration 20261201120000_organization_website_url.sql).
_WEBSITE_URL_RE = re.compile(r"^https://\S+$")
MAX_WEBSITE_URL_LENGTH = 500


def _check_website_url(value):
    """Empty/blank → None (clears the link). Otherwise https:// only, no
    whitespace, at most 500 characters — same rule as the DB constraint."""
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError("website_url must be a string")
    value = value.strip()
    if not value:
        return None
    # Control characters (NUL, U+2028 …) would pass \S but break the DB write or the link.
    if any(ch.isspace() or unicodedata.category(ch).startswith("C") for ch in value):
        raise ValueError("website_url must be a full https:// address without spaces (max 500 characters)")
    if len(value) > MAX_WEBSITE_URL_LENGTH or not _WEBSITE_URL_RE.fullmatch(value):
        raise ValueError("website_url must be a full https:// address without spaces (max 500 characters)")
    return value

PlanStatus = Literal["pilot", "active", "suspended", "cancelled"]
CampStatus = Literal["draft", "published", "closed", "archived"]


def _validate_slug(value: str) -> str:
    if not _SLUG_RE.match(value):
        raise ValueError(
            "slug must be lowercase, hyphen-separated (e.g. 'ksv-baunatal'), matching "
            r"^[a-z0-9]+(-[a-z0-9]+)*$"
        )
    return value


# Raised from 5 to 8 (JK needs 7, 18.11.2026). Keep in sync with
# frontend/app/components/saas/config/registrationQuestions.ts MAX_QUESTIONS.
MAX_REGISTRATION_QUESTIONS = 8

class OrganizationCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    slug: str = Field(min_length=1)
    name: str = Field(min_length=1)
    legal_name: Optional[str] = None
    # Impressum/Datenschutz-Auftrag (MVP-Oberflächenauftrag): mehrzeilige
    # Anschrift, die auf /pilot/{slug}/impressum + /datenschutz erscheint.
    # NULL = ehrlicher "noch nicht angegeben"-Hinweis dort, nie ein
    # Fallback auf einen anderen Verein.
    legal_address: Optional[str] = None
    contact_email: EmailStr
    contact_phone: Optional[str] = None
    contact_person_name: Optional[str] = None
    logo_url: Optional[str] = None
    primary_color: Optional[str] = None
    plan_status: PlanStatus = "pilot"
    # Für die Überweisungs-Zahlungsart im Eltern-Flow — settable hier (anders
    # als `theme`, das ausdrücklich keinen Admin-Editor bekommt), damit das
    # Onboarding-Skript sie ohne rohes SQL setzen kann.
    iban: Optional[str] = None
    intro_heading: Optional[str] = None
    intro_text: Optional[str] = None
    hero_image_url: Optional[str] = None
    trainer_image_url: Optional[str] = None
    trainer_text: Optional[str] = None
    # Teilnahmebedingungen (F1): eigene Bedingungen des Anbieters, optional,
    # max. 20 000 Zeichen; leer/None → NULL in der DB.
    terms_text: Optional[str] = None
    billing_notes: Optional[str] = None
    # Default false, für JEDEN Aufrufer dieses Endpunkts (auch bestehende
    # Skripte wie onboard_tenant.py/scripts/seed_demo.py, die dieses Feld
    # nicht mitschicken) — "sicher, bis ausdrücklich veröffentlicht" ist der
    # richtige Default unabhängig vom Erstellungsweg, nicht nur im neuen
    # Betreiber-Builder. Ein neu angelegter Verein muss immer erst explizit
    # veröffentlicht werden (PATCH .../organizations/{slug} mit
    # site_published=true), bevor Eltern ihn sehen. Die DB-Spalte selbst hat
    # DEFAULT true (siehe Migration) — das schützt nur bereits bestehende
    # Altbestand-Zeilen vor dieser Änderung, nicht neue Inserts über diese
    # API, die immer explizit false mitschicken.
    site_published: bool = False
    # KV1: Verein-konfigurierbare Zusatzfragen bei der Anmeldung (max. 5).
    registration_questions: list[RegistrationQuestion] = Field(default_factory=list)
    # L1 Selbstbucher: 'guardian' = Eltern buchen für ihr Kind (Default),
    # 'self' = Teilnehmende buchen selbst (Erwachsene).
    participant_mode: ParticipantMode = "guardian"
    # Eigene Website des Anbieters (optional, nur https://). None = kein Link.
    website_url: Optional[str] = None

    @field_validator("website_url", mode="before")
    @classmethod
    def _website_url_format(cls, value):
        return _check_website_url(value)

    @field_validator("slug")
    @classmethod
    def _slug_format(cls, value: str) -> str:
        return _validate_slug(value)

    @field_validator("primary_color")
    @classmethod
    def _primary_color_format(cls, value: Optional[str]) -> Optional[str]:
        if value is not None and not _HEX_COLOR_RE.match(value):
            raise ValueError("primary_color must be a hex color like '#1a2b3c'")
        return value

    @field_validator("iban")
    @classmethod
    def _iban_format(cls, value: Optional[str]) -> Optional[str]:
        if value is not None and not _IBAN_RE.match(value):
            raise ValueError("iban must look like a real IBAN, e.g. 'DE89370400440532013000'")
        return value

    @field_validator("terms_text")
    @classmethod
    def _terms_text_validate(cls, value: Optional[str]) -> Optional[str]:
        if not value:
            return None
        if len(value) > 20_000:
            raise ValueError("terms_text must not exceed 20 000 characters")
        return value

    @field_validator("registration_questions")
    @classmethod
    def _max_questions(cls, value: list) -> list:
        if value is not None and len(value) > MAX_REGISTRATION_QUESTIONS:
            raise ValueError(f'At most {MAX_REGISTRATION_QUESTIONS} registration questions are allowed per organization')
        return value

    @field_validator("logo_url", "hero_image_url", "trainer_image_url")
    @classmethod
    def _image_url_format(cls, value: Optional[str]) -> Optional[str]:
        return _check_image_url(value)


class OrganizationUpdate(BaseModel):
    """Same fields as OrganizationCreate minus `slug` (immutable — a slug
    rename would break every existing camp URL under it) and minus
    `contact_email`'s required-ness (all fields optional; only provided
    fields are changed)."""

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    name: Optional[str] = Field(default=None, min_length=1)
    legal_name: Optional[str] = None
    legal_address: Optional[str] = None
    contact_email: Optional[EmailStr] = None
    contact_phone: Optional[str] = None
    contact_person_name: Optional[str] = None
    logo_url: Optional[str] = None
    primary_color: Optional[str] = None
    plan_status: Optional[PlanStatus] = None
    iban: Optional[str] = None
    intro_heading: Optional[str] = None
    intro_text: Optional[str] = None
    hero_image_url: Optional[str] = None
    trainer_image_url: Optional[str] = None
    trainer_text: Optional[str] = None
    terms_text: Optional[str] = None
    billing_notes: Optional[str] = None
    # Der "Veröffentlichen"/"Zurückziehen"-Schalter läuft über denselben
    # PATCH wie jedes andere Feld — kein eigener /publish-Endpunkt nötig,
    # exclude_unset (siehe update_organization) unterscheidet ohnehin schon
    # zwischen "nicht mitgeschickt" und "bewusst gesetzt".
    site_published: Optional[bool] = None
    # KV1: Verein-konfigurierbare Zusatzfragen bei der Anmeldung (max. 5).
    # None = nicht mitgeschickt (Feld bleibt unverändert, dank exclude_unset).
    registration_questions: Optional[list[RegistrationQuestion]] = None
    # L1 Selbstbucher. Explizites null ist ungültig (Spalte NOT NULL), siehe Validator.
    participant_mode: Optional[ParticipantMode] = None
    # Eigene Website: leer oder null löscht den Link (Spalte ist nullable).
    website_url: Optional[str] = None

    @field_validator("website_url", mode="before")
    @classmethod
    def _website_url_format(cls, value):
        return _check_website_url(value)

    @field_validator("participant_mode", mode="before")
    @classmethod
    def _participant_mode_not_null(cls, value):
        if value is None:
            raise ValueError("participant_mode must be 'guardian' or 'self'")
        return value

    @field_validator("primary_color")
    @classmethod
    def _primary_color_format(cls, value: Optional[str]) -> Optional[str]:
        if value is not None and not _HEX_COLOR_RE.match(value):
            raise ValueError("primary_color must be a hex color like '#1a2b3c'")
        return value

    @field_validator("iban")
    @classmethod
    def _iban_format(cls, value: Optional[str]) -> Optional[str]:
        if value is not None and not _IBAN_RE.match(value):
            raise ValueError("iban must look like a real IBAN, e.g. 'DE89370400440532013000'")
        return value

    @field_validator("terms_text")
    @classmethod
    def _terms_text_validate(cls, value: Optional[str]) -> Optional[str]:
        if not value:
            return None
        if len(value) > 20_000:
            raise ValueError("terms_text must not exceed 20 000 characters")
        return value

    @field_validator("registration_questions")
    @classmethod
    def _max_questions(cls, value: Optional[list]) -> Optional[list]:
        if value is not None and len(value) > MAX_REGISTRATION_QUESTIONS:
            raise ValueError(f'At most {MAX_REGISTRATION_QUESTIONS} registration questions are allowed per organization')
        return value

    @field_validator("logo_url", "hero_image_url", "trainer_image_url")
    @classmethod
    def _image_url_format(cls, value: Optional[str]) -> Optional[str]:
        return _check_image_url(value)


class CampCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    slug: str = Field(min_length=1)
    title: str = Field(min_length=1)
    start_date: date
    end_date: date
    registration_start: Optional[datetime] = None
    registration_end: Optional[datetime] = None
    age_min: int = Field(ge=0)
    age_max: int = Field(ge=0)
    capacity: int = Field(gt=0)
    price_cents: int = Field(ge=0)
    # Optional member price: applies when the child is on the club's member list
    # (members module). Never higher than price_cents.
    price_member_cents: Optional[int] = Field(default=None, ge=0)
    currency: str = "EUR"
    # Eltern-Flow-Auftrag §6.2: Faktentabelle + Leistungsliste. Optional —
    # NULL heißt "Abschnitt wird nicht angezeigt", kein Platzhaltertext.
    location: Optional[str] = None
    care_info: Optional[str] = None
    meals_info: Optional[str] = None
    includes: Optional[list[str]] = None
    # Defaults to draft, not published — an admin must explicitly publish a
    # camp before parents can see or register for it.
    status: CampStatus = "draft"

    @field_validator("slug")
    @classmethod
    def _slug_format(cls, value: str) -> str:
        return _validate_slug(value)

    @field_validator("currency")
    @classmethod
    def _currency_format(cls, value: str) -> str:
        if not _CURRENCY_RE.match(value):
            raise ValueError("currency must be a 3-letter uppercase ISO-4217-shaped code")
        return value

    @model_validator(mode="after")
    def _member_price_not_higher(self):
        if self.price_member_cents is not None and self.price_member_cents > self.price_cents:
            raise ValueError("price_member_cents must not be higher than price_cents")
        return self


class CampUpdate(BaseModel):
    """Same fields as CampCreate minus `slug` (immutable — a slug rename
    would break every existing registration/parent-facing URL under it).
    All fields optional; only provided fields are changed (see
    repositories/camps.py::update_camp's exclude_unset handling, mirrors
    organizations.update_organization)."""

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    title: Optional[str] = Field(default=None, min_length=1)
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    registration_start: Optional[datetime] = None
    registration_end: Optional[datetime] = None
    age_min: Optional[int] = Field(default=None, ge=0)
    age_max: Optional[int] = Field(default=None, ge=0)
    capacity: Optional[int] = Field(default=None, gt=0)
    price_cents: Optional[int] = Field(default=None, ge=0)
    # Explicit null removes the member price (exclude_unset keeps it as a real update).
    price_member_cents: Optional[int] = Field(default=None, ge=0)
    currency: Optional[str] = None
    location: Optional[str] = None
    care_info: Optional[str] = None
    meals_info: Optional[str] = None
    includes: Optional[list[str]] = None
    status: Optional[CampStatus] = None

    @field_validator("currency")
    @classmethod
    def _currency_format(cls, value: Optional[str]) -> Optional[str]:
        if value is not None and not _CURRENCY_RE.match(value):
            raise ValueError("currency must be a 3-letter uppercase ISO-4217-shaped code")
        return value


class RegistrationStatusOut(BaseModel):
    """Minimal registration identity + lifecycle fields, returned by the
    waitlist-promote and cancel admin actions — deliberately not the full
    RegistrationAdminOut (an action confirmation doesn't need PII back;
    the caller already has it from the list it acted on)."""

    registration_token: UUID
    status: str
    payment_status: str


class WaitlistPromoteResponse(BaseModel):
    """`promoted` is null when there was no free capacity or no one
    waitlisted — a no-op, not an error (mirrors
    repositories.registrations.promote_next_waitlisted_registration's own
    Optional[dict] return)."""

    promoted: Optional[RegistrationStatusOut] = None


class ResendMailResponse(BaseModel):
    registration_token: UUID
    email_sent_at: Optional[datetime] = None


class CancelRegistrationResponse(BaseModel):
    """`promoted` is null when the cancelled registration was itself
    waitlisted (nothing freed) or no one else was waiting."""

    cancelled: RegistrationStatusOut
    promoted: Optional[RegistrationStatusOut] = None


class DeleteRegistrationResponse(BaseModel):
    """Result of a hard delete. `promoted` is the waitlisted registration
    that took over the freed place, if any. No personal data."""

    deleted: bool = True
    promoted: Optional[RegistrationStatusOut] = None
    # True when the child's player record (notes, other bookings) stays.
    player_kept: bool = False


class PaymentStatusUpdate(BaseModel):
    """Manual payment bookkeeping — no Stripe/payment-provider integration
    exists in backend_saas yet, so an organizer marks a registration's
    payment_status by hand (e.g. cash/bank transfer received). The DB enum
    (chk_camp_registrations_payment_status) has a fifth value, 'cancelled',
    deliberately NOT offered here: cancel_registration_and_promote_next
    does not currently touch payment_status at all (no DB trigger does
    either — a cancelled registration keeps whatever payment_status it had
    before), so 'cancelled' here would only ever be a confusing, purely
    manual fake of "this payment is moot," never a real reflection of
    cancellation. Reserved, not wired to anything — exclude it from what an
    admin can type into this field until/unless cancellation is actually
    made to set it."""

    model_config = ConfigDict(extra="forbid")

    payment_status: Literal["open", "paid", "refunded", "waived"]


class RegistrationDetailsUpdate(BaseModel):
    """Lets an org_admin/owner correct a participant's own submitted data
    after the fact (typo in the child's name, jersey size added later,
    allergy info updated, pickup list changed) — MVP-Auftrag "Teilnehmer-
    daten-Korrektur". Deliberately NOT a partial PATCH: like
    CampConfigUpdate, the admin UI is a full edit form that always
    resends every field it shows, so there is no "field omitted vs.
    explicitly cleared" ambiguity to model here. Restricted to exactly the
    fields the Auftrag names, plus parent_email (a typo there means the
    family never gets a mail; the club fixes it and then resends). No other
    parent contact/medical/consent fields. parent_email=None keeps the
    stored address, so older clients that do not send it stay valid."""

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    child_first_name: str = Field(min_length=1)
    child_last_name: str = Field(min_length=1)
    jersey_size: Optional[str] = None
    allergies: Optional[str] = None
    pickup_authorized: Optional[str] = None
    parent_email: Optional[EmailStr] = None

    @field_validator("child_first_name", "child_last_name", mode="after")
    @classmethod
    def _name_characters(cls, value: str) -> str:
        return validate_name_text(value)

    @field_validator("pickup_authorized", mode="after")
    @classmethod
    def _pickup_list_characters(cls, value: Optional[str]) -> Optional[str]:
        return validate_people_list(value) if value else value

    @field_validator("jersey_size", "allergies", "pickup_authorized", mode="after")
    @classmethod
    def _blank_optional_to_none(cls, value: Optional[str]) -> Optional[str]:
        return value or None


class OrganizationOrgAdminOut(BaseModel):
    """Organization admin view, excluding platform-owner contract notes."""

    id: UUID
    slug: str
    name: str
    legal_name: Optional[str] = None
    legal_address: Optional[str] = None
    contact_email: str
    contact_phone: Optional[str] = None
    contact_person_name: Optional[str] = None
    logo_url: Optional[str] = None
    primary_color: Optional[str] = None
    plan_status: str
    # Read-only, only filled by GET /admin/organizations/{slug}: the plan valid today
    # (starter | verein | individuell) and the camps counting against the Starter limit.
    plan: Optional[str] = None
    active_camps: Optional[int] = None
    # Nur lesend — "Kein Theme-Editor im Admin" (Eltern-Flow-Auftrag
    # Abschnitt 1). Wird bewusst NICHT auf OrganizationCreate/Update
    # geführt, damit es über diese API nicht setzbar ist. Default spiegelt
    # den DB-Default, damit bestehende Test-Fixtures ohne 'theme'-Schlüssel
    # nicht künstlich brechen.
    theme: str = "tradition"
    iban: Optional[str] = None
    intro_heading: Optional[str] = None
    intro_text: Optional[str] = None
    hero_image_url: Optional[str] = None
    trainer_image_url: Optional[str] = None
    trainer_text: Optional[str] = None
    terms_text: Optional[str] = None
    site_published: bool = False
    # KV1: Zusatzfragen, lesbar für org_admin (Anmeldeformular-Konfiguration).
    registration_questions: list[RegistrationQuestion] = Field(default_factory=list)
    # L1 Selbstbucher: wer bucht (über OrganizationUpdate vom org_admin setzbar).
    participant_mode: ParticipantMode = "guardian"
    # Eigene Website (über OrganizationUpdate setzbar); None = kein Link.
    website_url: Optional[str] = None
    # S1 Prüfstatus-Felder — nur lesend für org_admin; review_status ist
    # nicht über OrganizationUpdate setzbar (extra="forbid" verhindert das).
    review_status: str = "approved"
    avv_accepted_at: Optional[datetime] = None
    avv_version: Optional[str] = None
    submitted_at: Optional[datetime] = None
    approved_at: Optional[datetime] = None
    review_note: Optional[str] = None
    # Enabled modules (camps always); set only by the platform owner via
    # PATCH /admin/platform/organizations/{slug}/modules, never via OrganizationUpdate.
    modules: list[str] = Field(default_factory=lambda: ["camps"])

    @field_validator("modules", mode="before")
    @classmethod
    def _modules(cls, value):
        from .modules import normalize_modules

        return normalize_modules(value)


class OrganizationAdminOut(OrganizationOrgAdminOut):
    """Platform-owner view including internal contract notes and approval metadata."""

    billing_notes: Optional[str] = None
    # approved_by ist die Supabase-User-ID des genehmigenden Betreibers —
    # nur für den Platform-Owner relevant, nicht für den Verein selbst.
    approved_by: Optional[UUID] = None


class OrganizationAdminListItem(OrganizationAdminOut):
    """OrganizationAdminOut plus `camp_count` — only the platform console's
    tenant-list view needs the count; the create/update responses (plain
    OrganizationAdminOut) don't compute it, so they stay a separate model
    instead of a shared-but-sometimes-0 field."""

    camp_count: int = 0


class CampAdminOut(BaseModel):
    """Admin view of a camp — unlike CampPublic, includes id, organization_id,
    and status (draft camps are real rows to an admin, not 404s)."""

    id: UUID
    organization_id: UUID
    slug: str
    title: str
    start_date: date
    end_date: date
    registration_start: Optional[datetime] = None
    registration_end: Optional[datetime] = None
    age_min: int
    age_max: int
    capacity: int
    price_cents: int
    price_member_cents: Optional[int] = None
    currency: str
    location: Optional[str] = None
    care_info: Optional[str] = None
    meals_info: Optional[str] = None
    includes: Optional[list[str]] = None
    status: str


class RegistrationAdminOut(RegistrationCreated):
    """
    Admin view of a registration — contains real personal/medical data about
    a child and their parents (Auftrag Abschnitt 9.1, DSGVO Art. 9 für
    allergies/medical_notes). Only ever reachable behind
    require_platform_owner/require_org_access. Deliberately excludes organization_id/camp_id
    (already implied by the URL the client called) and terms_accepted/
    privacy_accepted (write-time consent flags, not operationally useful to
    display — every stored row satisfies them by DB constraint already).
    """

    id: UUID
    registration_token: UUID
    status: str
    payment_status: str
    parent_first_name: str
    parent_last_name: str
    parent_email: str
    parent_phone: str
    # Billing address (paid bookings since 20261107130000; null for free/older rows).
    parent_street: Optional[str] = None
    parent_postal_code: Optional[str] = None
    parent_city: Optional[str] = None
    child_first_name: str
    child_last_name: str
    child_birth_date: date
    emergency_contact_name: Optional[str] = None
    emergency_contact_phone: Optional[str] = None
    medical_notes: Optional[str] = None
    allergies: Optional[str] = None
    jersey_size: Optional[str] = None
    pickup_authorized: Optional[str] = None
    photo_permission: bool
    created_at: datetime
    # KV1: Antworten auf die Zusatzfragen des Vereins.
    extra_answers: dict[str, str] = Field(default_factory=dict)
    # A2: last parent-mail outcome, so the club sees failed mails and can resend.
    email_sent_at: Optional[datetime] = None
    email_error: Optional[str] = None
    # Training bookings (admin only): how the price was decided and how it is paid.
    member_match: Optional[bool] = None
    payment_method: Optional[str] = None
    # Spielerakte: link to the player record ("Doku schreiben"); null for unlinked legacy rows.
    player_id: Optional[UUID] = None
    documentation_consent: Optional[bool] = None
    # Player record deleted: child data removed ("Gelöscht"), no age to show.
    anonymized_at: Optional[datetime] = None
    # Legacy: parents asked for a cancellation (old request flow). Not set any more.
    cancellation_requested_at: Optional[datetime] = None
    # Set when the parents cancelled themselves (refund and cancel in one step).
    parent_cancelled_at: Optional[datetime] = None
    # Delete guard (GoBD): an invoice/storno exists, or the platform fee is recorded.
    has_invoice: bool = False
    fee_recorded: bool = False


class GlobalRegistrationOut(RegistrationAdminOut):
    """RegistrationAdminOut plus which organization/camp it belongs to —
    only the CEO console's global "Anmeldungen" view needs this; the
    per-camp admin list (RegistrationAdminOut) doesn't, since the URL
    already scopes it to one camp."""

    organization_slug: str
    organization_name: str
    camp_slug: str
    camp_title: str


class MeOut(BaseModel):
    """Who the caller is and what they can see — the frontend uses this
    once after login to decide whether to render the CEO console (owner)
    or a single-organization admin view (org_admin), never by trusting
    anything client-side beyond this."""

    user_id: str
    email: Optional[str] = None
    is_platform_owner: bool
    admin_organization_slugs: list[str] = Field(default_factory=list)
    # Enabled modules per administered organization slug (org_admin only;
    # the platform owner reads them from the organization detail).
    organization_modules: dict[str, list[str]] = Field(default_factory=dict)
    # Active sales role (sales_rep / sales_lead) for login routing to /vertrieb;
    # None for everyone else. Grants nothing outside the /sales API.
    sales_role: Optional[str] = None


class OrganizationModulesUpdate(BaseModel):
    """Platform owner: the full set of enabled modules. Must contain camps
    (422 camps_required); unknown names are a 422; duplicates are dropped."""

    model_config = ConfigDict(extra="forbid")

    modules: list[Literal["camps", "trainings", "members", "players"]] = Field(max_length=8)


class AddOrganizationMemberRequest(BaseModel):
    """Adds an org_admin by email. An existing account is assigned and told
    by mail; for an unknown address an account is created and an invite
    with a set-password link is sent."""

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    email: EmailStr


class OrganizationMemberOut(BaseModel):
    id: UUID
    organization_id: UUID
    user_id: str
    email: Optional[str] = None
    role: str
    created_at: datetime
    invited: bool = False
    invite_mail_sent: Optional[bool] = None


class AddPlatformOwnerRequest(BaseModel):
    """Grants platform_owner to an EXISTING account, identified only by its
    e-mail. No user id, no role field: the server resolves the account and
    there is exactly one platform role, so a manipulated body cannot pick a
    different target or a different privilege (extra fields are a 422)."""

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    email: EmailStr


class PlatformOwnerOrganization(BaseModel):
    slug: str
    name: str


class PlatformOwnerOut(BaseModel):
    """One platform admin in the team view: platform role plus the clubs
    the same account additionally administers (org_admin)."""

    user_id: str
    email: Optional[str] = None
    role: Literal["platform_owner"] = "platform_owner"
    created_at: datetime
    organizations: list[PlatformOwnerOrganization] = Field(default_factory=list)
    is_self: bool = False
    already_owner: Optional[bool] = None


class PlatformStatsOut(BaseModel):
    """CEO-console overview counters — every field a single, cheap
    aggregate query (see repositories/platform_stats.py), not a
    client-side reduction of the full registrations list (which the
    console's global-registrations endpoint separately exposes,
    paginated/filterable, for the cases that do need row-level detail)."""

    organizations_published: int
    organizations_draft: int
    camps_total: int
    registrations_total: int
    registrations_last_30_days: int
    payments_open_cents: int
    payments_paid_cents: int
    waitlist_total: int


class AuditLogEntryOut(BaseModel):
    id: UUID
    actor_user_id: Optional[str] = None
    actor_email: Optional[str] = None
    action: str
    organization_id: Optional[UUID] = None
    target_type: Optional[str] = None
    target_id: Optional[str] = None
    metadata: Optional[dict] = None
    created_at: datetime


class SubmitReviewRequest(BaseModel):
    """Body für POST /admin/organizations/{slug}/submit-review.
    accept_avv muss true sein; avv_version benennt die akzeptierte AVV-Version.
    Darf nur aus draft oder rejected aufgerufen werden."""

    model_config = ConfigDict(extra="forbid")

    accept_avv: Literal[True]
    avv_version: str = Field(min_length=1)


class ReviewDecisionRequest(BaseModel):
    """Body für POST /admin/organizations/{slug}/review (platform_owner only).
    note ist Pflicht bei decision='reject'."""

    model_config = ConfigDict(extra="forbid")

    decision: Literal["approve", "reject"]
    note: Optional[str] = None

    def model_post_init(self, __context: object) -> None:
        if self.decision == "reject" and not self.note:
            raise ValueError("note ist Pflicht bei Ablehnung (decision='reject')")
