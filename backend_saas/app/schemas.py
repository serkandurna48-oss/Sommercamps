"""
Public API response models.

Every field returned to a client is explicitly declared here. A new column
added to `organizations` or `camps` in a future migration does NOT become
publicly visible automatically — someone has to deliberately add it to one
of these models first. See README.md "Public API" for the current field
allowlist and why (e.g.) `id` and `plan_status` are excluded.
"""

from __future__ import annotations

import re as _re
from datetime import date, datetime
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StrictBool, computed_field, field_validator, model_validator

from .name_validation import validate_name_text, validate_people_list
from .utils import is_camp_over, is_registration_open
from .payment_reference import payment_reference as build_payment_reference

# L1 Selbstbucher: who books. Mirrors chk_organizations_participant_mode
# (migration 20261201100000_participant_mode.sql).
ParticipantMode = Literal["guardian", "self"]
PARTICIPANT_MODES = ("guardian", "self")

_QUESTION_KEY_RE = _re.compile(r'^[a-z][a-z0-9_]{0,29}$')

# Billing address limits (same bounds as chk_camp_registrations_parent_address).
BILLING_STREET_MAX = 120
BILLING_POSTAL_CODE_MAX = 10
BILLING_CITY_MAX = 80
_CONTROL_CHARS_RE = _re.compile(r'[\x00-\x1f\x7f-\x9f\u2028\u2029]')
_POSTAL_CODE_RE = _re.compile(r'^[0-9A-Za-z][0-9A-Za-z -]{2,8}[0-9A-Za-z]$')


class RegistrationQuestion(BaseModel):
    """One additional question shown on the registration form."""
    model_config = ConfigDict(str_strip_whitespace=True, extra='forbid')

    key: str = Field(min_length=1, max_length=30)
    label: str = Field(min_length=1, max_length=100)
    type: Literal['choice', 'text']
    options: Optional[list[str]] = None  # required for 'choice'
    other_label: Optional[str] = None   # if set, adds "Sonstiges" option with freetext
    required: bool = True

    @field_validator('key')
    @classmethod
    def _key_slug(cls, value: str) -> str:
        if not _QUESTION_KEY_RE.match(value):
            raise ValueError('key must be lowercase, start with a letter, alphanumeric+underscore, max 30 chars')
        return value

    @model_validator(mode='after')
    def _check_choice_has_options(self) -> 'RegistrationQuestion':
        if self.type == 'choice':
            if not self.options:
                raise ValueError("choice questions must have at least one option")
            if len(self.options) > 20:
                raise ValueError("choice questions may have at most 20 options")
        return self


class OrganizationPublic(BaseModel):
    slug: str
    name: str
    legal_name: Optional[str] = None
    # MVP-Oberflächenauftrag, Blocker "Impressum/Datenschutz pro Verein":
    # öffentlich absichtlich (wie iban unten) — beide neuen Rechtsseiten
    # (/pilot/{slug}/impressum, /datenschutz) brauchen genau diese zwei
    # Felder ohne Admin-Login lesen zu können, sonst könnten Eltern die
    # Seite nie aufrufen. NULL = "noch nicht angegeben" auf der Seite,
    # nie ein Fallback auf einen anderen Verein.
    legal_address: Optional[str] = None
    contact_person_name: Optional[str] = None
    contact_email: str
    contact_phone: Optional[str] = None
    logo_url: Optional[str] = None
    primary_color: Optional[str] = None
    # Eltern-Flow-Auftrag Abschnitt 3.1/3.2: bestimmt, welches der drei
    # Themes die öffentliche Strecke serverseitig rendert.
    theme: str = "tradition"
    # Public editorial content; billing_notes remains admin-only.
    intro_heading: Optional[str] = None
    intro_text: Optional[str] = None
    hero_image_url: Optional[str] = None
    # Trainer-Sektion (L1e): Porträt-URL und Kurztext für die Trainer-Sektion
    # im Eltern-Flow. NULL = Sektion nicht anzeigen — kein Platzhaltertext
    # (Abschnitt 9.1-Prinzip).
    trainer_image_url: Optional[str] = None
    trainer_text: Optional[str] = None
    # Teilnahmebedingungen (F1): eigene Bedingungen des Anbieters. Öffentlich,
    # da die Teilnahmebedingungen-Seite ohne Admin-Login lesbar sein muss.
    # NULL = Verweis-Platzhalter ("Es gelten die Bedingungen von …") statt
    # eigenem Text — kein Fallback auf einen anderen Verein.
    terms_text: Optional[str] = None
    # Für die Überweisungs-Zahlungsart auf der Bestätigungsseite (Abschnitt
    # 6.4). Öffentlich absichtlich, nicht schützenswert — eine IBAN, die
    # explizit zum Bezahlen herausgegeben wird, ist kein Geheimnis. NULL =
    # kein Zahlungshinweis, nichts erfinden (siehe Abschnitt 9.1-Prinzip).
    iban: Optional[str] = None
    # KV1: Verein-konfigurierbare Zusatzfragen. Öffentlich, damit der
    # Eltern-Flow die Fragen rendern kann, ohne Admin-Login zu erfordern.
    registration_questions: list[RegistrationQuestion] = Field(default_factory=list)
    # Enabled modules (camps always). Public so the club page can hide the
    # training section; the API gates the module routes server-side anyway.
    modules: list[str] = Field(default_factory=lambda: ["camps"])
    # L1 Selbstbucher: public so the booking form knows whether to ask for a
    # parent ('guardian') or address the participant directly ('self').
    participant_mode: ParticipantMode = "guardian"
    # Eigene Website des Anbieters: public, the club page links to it.
    # NULL = no link (unchanged page).
    website_url: Optional[str] = None

    @field_validator("modules", mode="before")
    @classmethod
    def _modules(cls, value):
        from .modules import normalize_modules

        return normalize_modules(value)


class CampPublic(BaseModel):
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
    # Member price (members module); None = one price for everyone.
    price_member_cents: Optional[int] = None
    currency: str
    # §6.2: Faktentabelle + Leistungsliste. Alle drei optional — NULL/leer
    # heißt "Abschnitt nicht anzeigen", nicht "Platzhaltertext anzeigen".
    location: Optional[str] = None
    care_info: Optional[str] = None
    meals_info: Optional[str] = None
    includes: Optional[list[str]] = None
    # Eltern-Flow-Auftrag §6.1/§6.2: Belegungsbalken + Wartelistenzahl sind
    # öffentlich. registered_count zählt dieselben Status wie die
    # Kapazitätsprüfung beim Schreiben (CAPACITY_COUNTING_STATUSES) — kann
    # nie von der tatsächlichen Kapazitätslogik abweichen.
    registered_count: int
    waitlist_count: int

    @computed_field  # type: ignore[prop-decorator]
    @property
    def spots_remaining(self) -> int:
        return max(0, self.capacity - self.registered_count)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def is_full(self) -> bool:
        return self.registered_count >= self.capacity

    @computed_field  # type: ignore[prop-decorator]
    @property
    def registration_open(self) -> bool:
        """
        True unless the current moment falls outside an explicit
        registration window — see utils.is_registration_open for the
        shared logic (also used by the registration write-flow, so both
        never drift apart).

        A CampPublic instance is only ever built from an already
        status='published' row (see repositories/camps.py) — so "camp must
        be published" is satisfied by construction, not re-checked here.
        Capacity is deliberately NOT considered yet (out of CP-S404 scope;
        CP-S405 checks capacity only at registration write time).
        A camp whose last day has passed is closed too (archive, 10.11.2026).
        """
        return is_registration_open(self.registration_start, self.registration_end) and not is_camp_over(self.end_date)


_CLIENT_PRICE_FIELDS = frozenset({
    "price", "price_cents", "price_member_cents", "applied_price_cents",
    "member_match", "is_member", "member",
})


class RegistrationCreate(BaseModel):
    """
    Public registration request body. Deliberately has NO organization_id
    or camp_id field — those are resolved server-side (see
    app/deps.py::get_tenant_context and
    app/repositories/registrations.py::get_registration_target), never
    accepted from the client. `extra="forbid"` makes an attempt to smuggle
    either in a visible 422 rather than a silently-ignored no-op — a
    slightly stronger guarantee than the default "ignore unknown fields".
    """

    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    parent_first_name: str = Field(min_length=1)
    parent_last_name: str = Field(min_length=1)
    parent_email: EmailStr
    parent_phone: str = Field(min_length=1)

    child_first_name: str = Field(min_length=1)
    child_last_name: str = Field(min_length=1)
    child_birth_date: date

    emergency_contact_name: Optional[str] = None
    emergency_contact_phone: str = Field(min_length=1)

    medical_notes: Optional[str] = None
    allergies: Optional[str] = None
    health_data_consent: StrictBool = False

    # Eltern-Flow-Auftrag Abschnitt 6.3. Beides Freitext, kein Sonderfeld —
    # siehe Migration 20260922143506 für die Begründung.
    jersey_size: Optional[str] = None
    pickup_authorized: Optional[str] = None

    photo_permission: bool = False
    terms_accepted: bool
    privacy_accepted: bool

    # Only meaningful for training sessions ('ueberweisung' | 'bar', validated
    # in the router); ignored for classic camps.
    payment_method: Optional[str] = None

    # Nur Trainingsbuchungen: freiwillige Einwilligung zur internen Trainingsdoku.
    # Bei Camps ignoriert (bleibt NULL).
    documentation_consent: StrictBool = False

    # KV1: Antworten auf die Zusatzfragen des Vereins. Keys müssen den
    # keys der registration_questions entsprechen (serverseitig validiert
    # in repositories/registrations.py::validate_extra_answers).
    extra_answers: dict[str, str] = Field(default_factory=dict)

    # Billing address of the parent (migration 20261107130000). Optional in
    # the schema so old clients still validate; required for paid bookings,
    # which only the repository knows (price decided under the camp lock),
    # see repositories/registrations.py::billing_address_for.
    parent_street: Optional[str] = Field(default=None, max_length=BILLING_STREET_MAX)
    parent_postal_code: Optional[str] = Field(default=None, max_length=BILLING_POSTAL_CODE_MAX)
    parent_city: Optional[str] = Field(default=None, max_length=BILLING_CITY_MAX)

    @model_validator(mode="before")
    @classmethod
    def _drop_client_price_fields(cls, data):
        """Prices are decided server-side only. A browser that sends any price
        or membership field gets it silently discarded (never stored)."""
        if isinstance(data, dict):
            return {k: v for k, v in data.items() if k not in _CLIENT_PRICE_FIELDS}
        return data

    @field_validator(
        "child_first_name", "child_last_name", "parent_first_name", "parent_last_name", "emergency_contact_name",
        mode="after",
    )
    @classmethod
    def _name_characters(cls, value: Optional[str]) -> Optional[str]:
        return validate_name_text(value) if value else value

    @field_validator("pickup_authorized", mode="after")
    @classmethod
    def _pickup_list_characters(cls, value: Optional[str]) -> Optional[str]:
        return validate_people_list(value) if value else value

    @field_validator('extra_answers', mode='after')
    @classmethod
    def _trim_and_limit_answers(cls, value: dict[str, str]) -> dict[str, str]:
        return {k: v.strip()[:80] for k, v in value.items()}

    @field_validator("parent_street", "parent_postal_code", "parent_city", mode="after")
    @classmethod
    def _no_control_characters(cls, value: Optional[str]) -> Optional[str]:
        # Newlines would add own lines to the (immutable) invoice; NUL breaks psycopg2.
        if value and _CONTROL_CHARS_RE.search(value):
            raise ValueError("Bitte verwenden Sie keine Zeilenumbrüche oder Steuerzeichen.")
        return value

    @field_validator("parent_postal_code", mode="after")
    @classmethod
    def _postal_code_format(cls, value: Optional[str]) -> Optional[str]:
        if value and not _POSTAL_CODE_RE.match(value):
            raise ValueError("Bitte geben Sie eine gültige Postleitzahl an (4 bis 10 Zeichen).")
        return value or None

    @field_validator(
        "emergency_contact_name", "medical_notes", "allergies",
        "jersey_size", "pickup_authorized", "parent_street", "parent_city",
        mode="after",
    )
    @classmethod
    def _blank_optional_to_none(cls, value: Optional[str]) -> Optional[str]:
        """After str_strip_whitespace, a whitespace-only optional field is
        already trimmed to "" here — normalize that to None rather than
        persisting an empty string. Non-empty values pass through
        unchanged; this is whitespace hygiene, not "correcting" input the
        user didn't actually give."""
        return value or None

    @field_validator("terms_accepted")
    @classmethod
    def _terms_must_be_accepted(cls, value: bool) -> bool:
        if not value:
            raise ValueError("terms_accepted must be true")
        return value

    @field_validator("privacy_accepted")
    @classmethod
    def _privacy_must_be_accepted(cls, value: bool) -> bool:
        if not value:
            raise ValueError("privacy_accepted must be true")
        return value

    @model_validator(mode="after")
    def _health_requires_explicit_consent(self):
        if (self.allergies or self.medical_notes) and self.health_data_consent is not True:
            raise ValueError("health_data_consent must be true for health data")
        return self


class RegistrationCreated(BaseModel):
    """
    Response for a successful registration. Deliberately excludes the
    internal `id`, `organization_id`, and `camp_id` — `registration_token`
    is the only identifier a client ever needs (confirmation page, future
    payment flow), exactly mirroring the legacy system's
    id-vs-registration_token split (see backend/schema.sql).
    """

    registration_token: UUID
    status: str
    payment_status: str
    # Price actually charged (server-side). Only set for training sessions;
    # None for classic camps (their price is the camp price). Never carries a
    # membership hint beyond the amount itself.
    applied_price_cents: Optional[int] = None

    # Legacy response fields stay excluded; the bank reference uses no name.
    child_first_name: str = Field(default='', exclude=True)
    child_last_name: str = Field(default='', exclude=True)
    camp_title: str = Field(exclude=True)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def payment_reference(self) -> str:
        """
        Camp title plus stable CP reference, shared with the mail path.
        """
        return build_payment_reference(self.camp_title, self.registration_token)
