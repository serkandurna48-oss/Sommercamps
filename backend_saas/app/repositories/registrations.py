"""
Registration write-flow — internal camp lookup, eligibility checks, the
capacity-safe create (with waitlist fallback), and the internal (not yet
publicly exposed) lifecycle operations: FIFO waitlist promotion and
cancel-and-promote.

Separate from app/repositories/camps.py on purpose: the public camps
repository deliberately never returns an internal `id` (see its docstring),
but the write-flow needs one to insert/update `camp_registrations` rows.
This module is that one narrowly-scoped exception, not a general-purpose
"camps with more fields" repository — see get_registration_target's
docstring.

Concurrency invariant (read this before touching any function below): every
function that mutates camp_registrations in a way that affects capacity
(create_registration, promote_next_waitlisted_registration,
cancel_registration_and_promote_next) acquires
`SELECT ... FOR UPDATE` on the camp's row, via _LOCK_CAMP_CAPACITY, before
doing anything capacity-sensitive. That single lock is the one
synchronization point all of them share — bypassing it anywhere would
reopen the overselling/double-promotion race window. See
create_registration's organization lock for the additional public-visibility
guard acquired before the camp lock. See
cancel_registration_and_promote_next's docstring for why it *additionally*
locks the registration row first, and why that ordering (registration, then
camp — never the reverse) can't deadlock against the other functions here.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from html import escape
from typing import Optional
from uuid import UUID

import logging

import psycopg2.extras

from .. import db
from . import players
from ..registration_lifecycle import CAPACITY_COUNTING_STATUSES, validate_transition
from ..schemas import RegistrationCreate
from ..tenancy import ACTIVE_PLAN_STATUSES, TenantContext
from ..utils import age_on_date, is_camp_over, is_registration_open


logger = logging.getLogger(__name__)

# Stripe Checkout refuses charges below 0.50 EUR (same bound as routers/payments.py).
MIN_ONLINE_PAYMENT_CENTS = 50


class RegistrationRejectedError(Exception):
    """Base class for registration-lifecycle failures — mapped to an HTTP
    error by whichever endpoint (public write-flow today; an internal/admin
    one later) surfaces them."""


class OrganizationNotAvailableError(RegistrationRejectedError):
    """The organization was withdrawn or deactivated after tenant resolution."""


class CampNotAvailableError(RegistrationRejectedError):
    """
    The camp doesn't exist, isn't published, or belongs to a different
    organization than the resolved tenant — maps to 404, identical to an
    unknown camp_slug on the public read API. Practically only raised by
    the locked re-check in create_registration()/promotion; the initial
    get_registration_target() call returns None for the same conditions
    rather than raising, since "not found yet" and "vanished mid-request"
    are different call sites.
    """


class TrainingSessionFullError(RegistrationRejectedError):
    """A training session has no free place. Trainings have no waitlist —
    maps to 409."""


class TrainingSessionPastError(RegistrationRejectedError):
    """The training session has already started — maps to 409."""


class TrainingOnlinePaymentNotPossibleError(RegistrationRejectedError):
    """Online payment chosen for a training whose applied price cannot go
    through Stripe Checkout (below the 0.50 EUR minimum, e.g. 0 EUR) — maps to 422."""


class BillingAddressRequiredError(RegistrationRejectedError):
    """A paid booking (price > 0 after member price) without a complete
    billing address (street, postal code, city) — maps to 422. The invoice
    must name the recipient's address (§ 14 UStG / § 34a UStDV)."""


BILLING_ADDRESS_KEYS = ("parent_street", "parent_postal_code", "parent_city")


def billing_address_legacy_until() -> Optional[date]:
    """End of the rollout tolerance (BILLING_ADDRESS_LEGACY_UNTIL), None = strict."""
    from ..config import get_settings

    return get_settings().billing_address_legacy_until


def _legacy_tolerance_active(today: Optional[date] = None) -> bool:
    until = billing_address_legacy_until()
    if until is None:
        return False
    if today is None:
        from zoneinfo import ZoneInfo

        today = datetime.now(ZoneInfo("Europe/Berlin")).date()
    return today <= until


def billing_address_for(
    data: RegistrationCreate, price_cents: Optional[int], organization_slug: str = "", camp_slug: str = ""
) -> tuple[Optional[str], ...]:
    """(street, postal_code, city) to store.

    - Free booking: none, even when sent (data minimisation: no invoice, no purpose).
    - Paid booking with all three: stored.
    - Paid booking from an old client (none of the three keys sent, explicit
      null counts as sent) while the rollout tolerance is active: accepted
      without address, logged without personal data.
    - Anything else (empty or partial address, tolerance off/expired):
      BillingAddressRequiredError.
    """
    if not price_cents or price_cents <= 0:
        return (None, None, None)
    address = (data.parent_street, data.parent_postal_code, data.parent_city)
    if all(address):
        return address
    if not (set(BILLING_ADDRESS_KEYS) & data.model_fields_set) and _legacy_tolerance_active():
        logger.info(
            "Billing address skipped for legacy client (organization_slug=%s, camp_slug=%s, reason=legacy_client)",
            organization_slug,
            camp_slug,
        )
        return (None, None, None)
    raise BillingAddressRequiredError("Billing address required for a paid booking")


class RegistrationWindowClosedError(RegistrationRejectedError):
    """Registration isn't currently open for this camp — maps to 422."""


class ChildAgeNotEligibleError(RegistrationRejectedError):
    """Child's age at the camp's start_date is outside [age_min, age_max] — maps to 422."""

    def __init__(self, age_at_start: int, age_min: int, age_max: int):
        self.age_at_start = age_at_start
        self.age_min = age_min
        self.age_max = age_max
        super().__init__(
            f"Child age at camp start ({age_at_start}) is outside "
            f"the allowed range [{age_min}, {age_max}]"
        )


class RegistrationNotFoundError(RegistrationRejectedError):
    """No registration with this token exists for this tenant+camp — a
    tenant-and-camp-scoped lookup miss. Deliberately indistinguishable from
    "exists but belongs to a different tenant/camp"; see this module's
    docstring re: tenant scoping."""

    def __init__(self, registration_token: UUID):
        self.registration_token = registration_token
        super().__init__(f"No registration found for token '{registration_token}' in this organization/camp")


class RegistrationPaidOnlineError(RegistrationRejectedError):
    """A registration paid online (Stripe) must not be hard-deleted: the
    payment trail would vanish. The admin refunds or cancels it instead —
    maps to 409."""

    def __init__(self, registration_token: UUID):
        self.registration_token = registration_token
        super().__init__("Registration was paid online and cannot be deleted")


class RegistrationHasInvoiceError(RegistrationRejectedError):
    """An invoice (or storno) exists for this registration. Invoices must be
    kept unchanged (GoBD); the booking they refer to stays too. The admin
    cancels instead of deleting — maps to 409 `has_invoice`."""

    def __init__(self, registration_token: UUID):
        self.registration_token = registration_token
        super().__init__("Registration has an invoice and cannot be deleted")


class RegistrationFeeRecordedError(RegistrationRejectedError):
    """The platform fee of this registration is recorded (fee snapshot or
    refund events). Deleting it would silently change a past month's fee
    report and leave a pending invoice unissued — maps to 409 `has_fee_record`."""

    def __init__(self, registration_token: UUID):
        self.registration_token = registration_token
        super().__init__("Registration has a recorded platform fee and cannot be deleted")


class DuplicateRegistrationError(RegistrationRejectedError):
    """
    A registration for this exact child (first name + last name + birth
    date, case-insensitive on the names) already exists for this camp and
    isn't cancelled — maps to 409 (Eltern-Flow-Auftrag Abschnitt 11, "Doppelte
    Anmeldung ... wird erkannt"). Deliberately application-level, not a DB
    constraint (Auftrag Abschnitt 13 erlaubt außer der `theme`-Spalte keine
    Schema-Änderung) — checked inside the same locked transaction as the
    capacity count, so two near-simultaneous duplicate submissions can't
    both slip through.
    """

    def __init__(self, camp_slug: str):
        self.camp_slug = camp_slug
        super().__init__(f"A non-cancelled registration for this child already exists for camp '{camp_slug}'")


class ExtraAnswersInvalidError(RegistrationRejectedError):
    """Answers to registration_questions are invalid (missing required,
    unknown key, invalid choice, etc.) — maps to 422."""

    def __init__(self, message: str):
        super().__init__(message)


def validate_extra_answers(
    questions: list[dict],  # from DB, plain dicts
    answers: dict[str, str],
) -> None:
    """Validates extra_answers against the org's registration_questions.
    Raises ExtraAnswersInvalidError on any violation.

    Called inside the locked create_registration transaction so two
    concurrent requests can never both slip through a validation that
    depends on the org's current questions.
    """
    question_keys = {q['key'] for q in questions}
    # Reject unknown keys
    for key in answers:
        if key not in question_keys:
            raise ExtraAnswersInvalidError(f"Unknown answer key: {key!r}")

    for q in questions:
        key = q['key']
        answer = answers.get(key, '').strip()
        q_type = q['type']
        required = q.get('required', True)

        if not answer:
            if required:
                raise ExtraAnswersInvalidError(f"Required question not answered: {key!r}")
            continue

        if q_type == 'text':
            if len(answer) > 80:
                raise ExtraAnswersInvalidError(f"Text answer too long for key {key!r} (max 80 chars)")
        elif q_type == 'choice':
            options = q.get('options') or []
            other_label = q.get('other_label')
            if answer not in options:
                if not other_label:
                    raise ExtraAnswersInvalidError(
                        f"Invalid choice for key {key!r}: {escape(answer)!r} is not one of {options}"
                    )
                # Sonstiges: any non-empty string is OK; length already bounded
                # by RegistrationCreate._trim_and_limit_answers (max 80 chars).
                if len(answer) > 80:
                    raise ExtraAnswersInvalidError(
                        f"Custom answer too long for key {key!r} (max 80 chars)"
                    )


@dataclass(frozen=True)
class RegistrationTarget:
    """
    Internal camp representation for the write-flow — a superset of what
    CampPublic exposes, including the `id` the public API deliberately
    omits. Never serialized directly to a client; only fields
    RegistrationCreated declares ever reach the response.
    """

    id: UUID
    organization_id: UUID
    slug: str
    title: str
    start_date: date
    end_date: date
    registration_start: Optional[datetime]
    registration_end: Optional[datetime]
    age_min: int
    age_max: int
    capacity: int
    status: str
    # Training sessions (offer_id set) follow different booking rules.
    offer_id: Optional[UUID] = None
    starts_at: Optional[datetime] = None


_TARGET_FIELDS = """
    c.id, c.organization_id, c.slug, c.title, c.start_date, c.end_date,
    c.registration_start, c.registration_end, c.age_min, c.age_max, c.capacity, c.status,
    c.offer_id, c.starts_at
"""

# A training session is only bookable while its offer is published as well
# (archived/draft offer -> same None as an unknown slug).
_GET_TARGET = f"""
    select {_TARGET_FIELDS}
    from camps c
    left join training_offers o on o.id = c.offer_id and o.organization_id = c.organization_id
    where c.organization_id = %s
      and c.slug = %s
      and c.status = 'published'
      and (c.offer_id is null or o.status = 'published')
"""

_LOCK_CAMP_CAPACITY = "select capacity, status, price_cents, price_member_cents from camps where id = %s for update"

# SHARE allows registrations in different camps to proceed together, but
# conflicts with publication/plan UPDATEs. KEY SHARE does not protect these
# non-key columns. Public registration always locks organization before camp.
# KV1: registration_questions fetched here to validate extra_answers inside
# the same locked transaction (no extra round-trip to the DB).
_LOCK_PUBLIC_ORGANIZATION = """
    select site_published, plan_status, registration_questions, review_status, modules
    from organizations
    where id = %s
    for share
"""

# Capacity is defined as "how many registered/confirmed rows exist for this
# camp" — CAPACITY_COUNTING_STATUSES (app/registration_lifecycle.py) is the
# only place those two status values are decided; passed in as a parameter
# (`= any(%s)`) rather than hardcoded here, so this query can never drift
# from that definition. Pre-CP-S406 this was `status <> 'cancelled'`, which
# would have wrongly counted waitlist rows against capacity — see
# docs/saas/database-schema.md / README.md for why that changed.
_COUNT_ACTIVE_REGISTRATIONS = """
    select count(*) as active_count
    from camp_registrations
    where camp_id = %s
      and organization_id = %s
      and status = any(%s)
"""

_INSERT_REGISTRATION = """
    insert into camp_registrations (
        organization_id, camp_id, status,
        parent_first_name, parent_last_name, parent_email, parent_phone,
        child_first_name, child_last_name, child_birth_date,
        emergency_contact_name, emergency_contact_phone,
        medical_notes, allergies, health_data_consent, jersey_size, pickup_authorized,
        photo_permission, terms_accepted, privacy_accepted,
        extra_answers, player_id,
        parent_street, parent_postal_code, parent_city,
        applied_price_cents, member_match
    ) values (
        %s, %s, %s,
        %s, %s, %s, %s,
        %s, %s, %s,
        %s, %s,
        %s, %s, %s, %s, %s,
        %s, %s, %s,
        %s, %s,
        %s, %s, %s,
        %s, %s
    )
    returning registration_token, status, payment_status, child_first_name, child_last_name,
        applied_price_cents
"""

# Case-insensitive auf Vor-/Nachname, exaktes Geburtsdatum, gleicher Camp,
# nicht storniert — siehe DuplicateRegistrationError. `for update` sperrt
# keine Zeilen hier (kein Capacity-Bezug), dient nur der konsistenten
# Sicht innerhalb derselben Transaktion wie die Kapazitätsprüfung.
_FIND_DUPLICATE_CHILD = """
    select id
    from camp_registrations
    where camp_id = %s
      and organization_id = %s
      and lower(child_first_name) = lower(%s)
      and lower(child_last_name) = lower(%s)
      and child_birth_date = %s
      and status <> 'cancelled'
    limit 1
"""

_SELECT_OLDEST_WAITLISTED = """
    select id
    from camp_registrations
    where camp_id = %s
      and organization_id = %s
      and status = 'waitlist'
    order by created_at asc, id asc
    limit 1
"""

_PROMOTE_TO_REGISTERED = """
    update camp_registrations
    set status = 'registered'
    where id = %s
      and organization_id = %s
    returning registration_token, status, payment_status
"""

_LOAD_AND_LOCK_REGISTRATION = """
    select id, camp_id, status
    from camp_registrations
    where registration_token = %s
      and organization_id = %s
      and camp_id = %s
    for update
"""

_UPDATE_STATUS = """
    update camp_registrations
    set status = %s
    where id = %s
      and organization_id = %s
    returning id, registration_token, status, payment_status
"""


def get_registration_target(tenant: TenantContext, camp_slug: str) -> Optional[RegistrationTarget]:
    """
    The internal counterpart to camps.get_published_camp_by_slug — same
    WHERE clause (organization_id + slug + status='published'), so an
    unknown slug, a draft/closed/archived camp, and a camp belonging to a
    different tenant are all indistinguishable None results here too (see
    app/repositories/camps.py for why that's deliberate). Only the field
    list differs: this includes `id`, needed to write a registration.
    """
    with db.get_cursor() as cur:
        cur.execute(_GET_TARGET, (tenant.organization_id, camp_slug))
        row = cur.fetchone()
    if row is None:
        return None
    return RegistrationTarget(**row)


def _billing_flags(alias: str) -> str:
    """has_invoice / fee_recorded of a camp_registrations row (alias), for
    the delete guard and the admin UI. invoices and registration_refund_events
    have no FK to camp_registrations on purpose (they must outlive the row),
    so nothing in the database stops a delete: this check does."""
    return f"""exists (select 1 from invoices i
                    where i.organization_id = {alias}.organization_id and i.registration_id = {alias}.id) as has_invoice,
        ({alias}.fee_snapshot_at is not null
         or exists (select 1 from registration_refund_events e
                    where e.organization_id = {alias}.organization_id and e.registration_id = {alias}.id)) as fee_recorded"""


_ADMIN_REGISTRATION_FIELDS = """
    id, registration_token, status, payment_status,
    parent_first_name, parent_last_name, parent_email, parent_phone,
    parent_street, parent_postal_code, parent_city,
    child_first_name, child_last_name, child_birth_date,
    emergency_contact_name, emergency_contact_phone,
    medical_notes, allergies, jersey_size, pickup_authorized,
    photo_permission, created_at, extra_answers,
    email_sent_at, email_error,
    applied_price_cents, member_match, payment_method,
    player_id, documentation_consent, anonymized_at, cancellation_requested_at, parent_cancelled_at
"""

_LIST_REGISTRATIONS_FOR_CAMP = f"""
    select c.title as camp_title,
        {', '.join('r.' + f.strip() for f in _ADMIN_REGISTRATION_FIELDS.strip().split(',') if f.strip())},
        {_billing_flags("r")}
    from camp_registrations r
    join camps c on c.id = r.camp_id and c.organization_id = r.organization_id
    where r.organization_id = %s
      and r.camp_id = %s
    order by r.created_at asc, r.id asc
"""


def list_registrations_for_camp(organization_id: UUID, camp_id: UUID) -> list[dict]:
    """
    Platform-admin only — every registration for this camp regardless of
    status (registered/confirmed/cancelled/waitlist), unlike the public
    write-flow which never reads registrations back at all. Both ids must
    already be resolved server-side (organization via
    organizations.get_organization_by_slug, camp via
    camps.get_camp_by_slug — never a client-supplied id directly), same
    rule as camps.create_camp. Occupancy, open-payment totals, and waitlist
    counts are computed from this raw list in the frontend (Auftrag
    Abschnitt 9.1) — this function returns rows, not aggregates.

    Contains real personal/medical data about children (parent contact
    info, allergies, medical_notes) — callers must apply the same no-PII-
    in-logs discipline as app/routers/registrations.py.
    """
    with db.get_read_cursor() as cur:
        cur.execute(_LIST_REGISTRATIONS_FOR_CAMP, (organization_id, camp_id))
        return cur.fetchall()


_LIST_REGISTRATIONS_FOR_OFFER = f"""
    select r.camp_id, c.title as camp_title,
        {', '.join('r.' + f.strip() for f in _ADMIN_REGISTRATION_FIELDS.strip().split(',') if f.strip())},
        {_billing_flags("r")}
    from camp_registrations r
    join camps c on c.id = r.camp_id and c.organization_id = r.organization_id
    where r.organization_id = %s
      and c.offer_id = %s
    order by r.created_at asc, r.id asc
"""


def list_registrations_for_offer(organization_id: UUID, offer_id: UUID) -> list[dict]:
    """
    Every registration of every session of one training offer, in one query
    (each row carries `camp_id` = session id for grouping). Same rows and
    PII rules as list_registrations_for_camp; both ids must already be
    resolved within this organization.
    """
    with db.get_read_cursor() as cur:
        cur.execute(_LIST_REGISTRATIONS_FOR_OFFER, (organization_id, offer_id))
        return cur.fetchall()


_LIST_REGISTRATIONS_FOR_ORGANIZATION = f"""
    select camp_id, {_ADMIN_REGISTRATION_FIELDS}
    from camp_registrations
    where organization_id = %s
    order by camp_id asc, created_at asc, id asc
"""


def list_registrations_for_organization(organization_id: UUID) -> list[dict]:
    """
    Same rows as list_registrations_for_camp, but across every camp in the
    organization in a single query (each row additionally carries `camp_id`
    so callers can group them) — powers
    app/routers/exports.py::export_organization_xlsx, which previously ran
    one list_registrations_for_camp query per camp (N+1 on organizations
    with many camps).
    """
    with db.get_cursor() as cur:
        cur.execute(_LIST_REGISTRATIONS_FOR_ORGANIZATION, (organization_id,))
        return cur.fetchall()


_LIST_REGISTRATIONS_GLOBAL_BASE = f"""
    select
        o.slug as organization_slug, o.name as organization_name,
        c.slug as camp_slug, c.title as camp_title,
        {', '.join('r.' + f.strip() for f in _ADMIN_REGISTRATION_FIELDS.strip().split(',') if f.strip())},
        {_billing_flags("r")}
    from camp_registrations r
    join organizations o on o.id = r.organization_id
    join camps c on c.id = r.camp_id
"""


def list_registrations_global(
    *, organization_slug: Optional[str] = None, camp_slug: Optional[str] = None, status: Optional[str] = None
) -> list[dict]:
    """Platform-owner only (enforced by app/auth_deps.py::require_platform_owner
    at the router, not here — this function itself applies no access
    control, same convention as every other repository function in this
    service). Powers the CEO console's cross-organization "Anmeldungen"
    view. Filters are optional and combine with AND; each is still a
    parametrized value, never string-interpolated, even though this
    function is already owner-gated — defense in depth, same reasoning as
    every tenant-scoped query elsewhere in this module."""
    clauses = []
    params: list[object] = []
    if organization_slug:
        clauses.append("o.slug = %s")
        params.append(organization_slug)
    if camp_slug:
        clauses.append("c.slug = %s")
        params.append(camp_slug)
    if status:
        clauses.append("r.status = %s")
        params.append(status)

    query = _LIST_REGISTRATIONS_GLOBAL_BASE
    if clauses:
        query += " where " + " and ".join(clauses)
    query += " order by r.created_at desc limit 500"

    with db.get_cursor() as cur:
        cur.execute(query, tuple(params))
        return cur.fetchall()


class PaidOnlineError(Exception):
    """The booking was paid through Stripe; its payment status is not edited by hand."""


_UPDATE_PAYMENT_STATUS = f"""
    update camp_registrations
    set payment_status = %s
    where registration_token = %s
      and organization_id = %s
      and camp_id = %s
    returning {_ADMIN_REGISTRATION_FIELDS}, {_billing_flags("camp_registrations")}
"""


_UPDATE_REGISTRATION_DETAILS = f"""
    update camp_registrations
    set child_first_name = %s,
        child_last_name = %s,
        jersey_size = %s,
        allergies = %s,
        pickup_authorized = %s,
        parent_email = coalesce(%s, parent_email)
    where registration_token = %s
      and organization_id = %s
      and camp_id = %s
    returning {_ADMIN_REGISTRATION_FIELDS}, {_billing_flags("camp_registrations")}
"""


def update_registration_details(
    organization_id: UUID,
    camp_id: UUID,
    registration_token: UUID,
    child_first_name: str,
    child_last_name: str,
    jersey_size: Optional[str],
    allergies: Optional[str],
    pickup_authorized: Optional[str],
    parent_email: Optional[str] = None,
) -> Optional[dict]:
    """Corrects a participant's own submitted data after the fact — MVP-
    Auftrag "Teilnehmerdaten-Korrektur". Same tenant-scoping rule as
    update_payment_status (organization_id AND camp_id, never
    registration_token alone) and the same reason: closes the cross-camp-
    in-the-same-org mutation gap. Returns None if no matching registration
    exists for this organization+camp."""
    with db.get_cursor() as cur:
        cur.execute(
            _UPDATE_REGISTRATION_DETAILS,
            (
                child_first_name,
                child_last_name,
                jersey_size,
                allergies,
                pickup_authorized,
                parent_email,
                registration_token,
                organization_id,
                camp_id,
            ),
        )
        row = cur.fetchone()
        if row is not None:
            # A corrected spelling must follow the player record (same transaction),
            # otherwise the next booking with the right name creates a second player.
            cur.execute(
                "select child_birth_date, anonymized_at from camp_registrations"
                " where registration_token = %s and organization_id = %s",
                (registration_token, organization_id),
            )
            current = cur.fetchone()
            if current["anonymized_at"] is not None:
                return row  # anonymized (player record deleted): never linked to a player again
            birth_date = current["child_birth_date"]
            player_id = players.find_or_create_player(
                cur, organization_id, child_first_name, child_last_name, birth_date)
            cur.execute(
                "update camp_registrations set player_id = %s"
                " where registration_token = %s and organization_id = %s",
                (player_id, registration_token, organization_id),
            )
        return row


def update_payment_status(
    organization_id: UUID, camp_id: UUID, registration_token: UUID, payment_status: str
) -> Optional[dict]:
    """
    Platform-admin-only manual payment bookkeeping — no Stripe or other
    payment-provider integration exists in backend_saas yet (see
    README.md), so an organizer records a payment (cash, bank transfer)
    by hand. Tenant-scoped by `organization_id` AND `camp_id` (both must
    already be resolved server-side, same rule as
    list_registrations_for_camp — never a bare `registration_token`-only
    lookup, see this module's docstring) — the `camp_id` scoping closes a
    gap the original single-camp-slug HTTP endpoint's own docstring
    *claimed* but didn't actually enforce: without it, a registration
    belonging to a different camp in the same organization could be
    mutated through a URL naming the wrong camp. Looked up by
    `registration_token` (the public identifier — see README.md "Tenant
    isolation" / root CLAUDE.md "registration_token vs. id"), not the
    internal `id`, so the internal primary key never has to appear in an
    admin URL either. Returns None if no matching registration exists for
    this organization+camp.

    Deliberately independent of `status`'s ALLOWED_TRANSITIONS state
    machine (app/registration_lifecycle.py) — `payment_status` is its own,
    simpler five-value enum (chk_camp_registrations_payment_status) with no
    transition rules of its own, since there is no payment provider yet
    whose event order would need enforcing. `cancelled` is deliberately
    excluded from what an admin can set here (see admin_schemas.
    PaymentStatusUpdate) — it's a side effect of registration cancellation,
    never a manual bookkeeping action.
    """
    with db.get_cursor() as cur:
        cur.execute(
            "select stripe_payment_intent_id from camp_registrations "
            "where registration_token = %s and organization_id = %s and camp_id = %s",
            (registration_token, organization_id, camp_id),
        )
        current = cur.fetchone()
        if current is not None and current["stripe_payment_intent_id"]:
            # Paid through Stripe: webhook and refund own the state (fee snapshot, payout).
            raise PaidOnlineError()
        cur.execute(_UPDATE_PAYMENT_STATUS, (payment_status, registration_token, organization_id, camp_id))
        row = cur.fetchone()
        if row is not None and payment_status == "paid":
            # Billing B1: freeze the platform fee owed for this booking (not
            # withheld: paid by transfer/cash). Same transaction as the status.
            from .. import fees

            fees.snapshot_paid_registration(cur, row["id"], organization_id)
            # Undoing a manual refund: the fee is owed again (logged as a
            # negative refund event so the refund month stays traceable).
            cur.execute(
                """with old as (
                       select id, refunded_cents, fee_refunded_cents from camp_registrations
                       where id = %s and organization_id = %s and fee_collection = 'not_collected'
                         and (refunded_cents is not null or fee_refunded_cents is not null)
                   )
                   update camp_registrations r
                   set refunded_cents = null, fee_refunded_cents = null, refunded_at = null
                   from old where r.id = old.id
                   returning old.refunded_cents as refunded, old.fee_refunded_cents as fee""",
                (row["id"], organization_id),
            )
            undone = cur.fetchone()
            if undone:
                cur.execute(
                    """insert into registration_refund_events
                           (organization_id, registration_id, refunded_delta_cents, fee_delta_cents, source)
                       values (%s, %s, %s, %s, 'manual_undo')""",
                    (organization_id, row["id"], -(undone["refunded"] or 0), -(undone["fee"] or 0)),
                )
        elif row is not None and payment_status == "refunded":
            # Manual refund of a transfer/cash payment: the fee was never
            # withheld and is no longer owed. Online refunds (application
            # fee) are booked from Stripe's numbers by the webhook instead.
            cur.execute(
                """update camp_registrations
                   set refunded_cents = fee_base_cents, fee_refunded_cents = fee_cents,
                       refunded_at = coalesce(refunded_at, now())
                   where id = %s and organization_id = %s
                     and fee_collection = 'not_collected' and fee_refunded_cents is null
                   returning refunded_cents, fee_refunded_cents""",
                (row["id"], organization_id),
            )
            refunded = cur.fetchone()
            if refunded:
                cur.execute(
                    """insert into registration_refund_events
                           (organization_id, registration_id, refunded_delta_cents, fee_delta_cents, source)
                       values (%s, %s, %s, %s, 'manual')""",
                    (organization_id, row["id"], refunded["refunded_cents"] or 0, refunded["fee_refunded_cents"] or 0),
                )
        return row


def validate_registration_window(camp: RegistrationTarget) -> None:
    if not is_registration_open(camp.registration_start, camp.registration_end) or is_camp_over(camp.end_date):
        raise RegistrationWindowClosedError(f"Registration window closed for camp '{camp.slug}'")


def validate_child_age(camp: RegistrationTarget, child_birth_date: date) -> None:
    age_at_start = age_on_date(child_birth_date, camp.start_date)
    if not (camp.age_min <= age_at_start <= camp.age_max):
        raise ChildAgeNotEligibleError(age_at_start, camp.age_min, camp.age_max)


def _camp_member_price(cur, tenant: TenantContext, organization: dict, locked: dict, data: RegistrationCreate):
    """Member price for a classic camp, decided server-side like for trainings.

    Only camps with a member price and organizations with the members module do a
    lookup. Everything else keeps the old behavior: (None, None), so the row has no
    applied price and the camp price applies (KSV and every one-price camp).
    """
    member_price = locked.get("price_member_cents")
    if member_price is None or "members" not in set(organization.get("modules") or ()):
        return None, None
    from .memberships import normalize_match_key

    cur.execute(
        _FIND_ACTIVE_MEMBER,
        (
            tenant.organization_id,
            normalize_match_key(data.child_first_name, data.child_last_name),
            data.child_birth_date,
        ),
    )
    member_match = cur.fetchone() is not None
    return (member_price if member_match else locked["price_cents"]), member_match


def create_registration(
    tenant: TenantContext,
    camp: RegistrationTarget,
    data: RegistrationCreate,
) -> dict:
    """
    Since CP-S406, a full camp no longer rejects the request — it inserts
    the registration as `status='waitlist'` instead (still HTTP 201; see
    app/routers/registrations.py). Capacity itself is still fully enforced:
    a `registered` row is only ever created while capacity remains.

    Runs entirely inside a single transaction (one borrowed connection via
    db.get_cursor):

    1. Lock the organization FOR SHARE and recheck publication/plan status.
       Concurrent public registrations can share this lock; withdrawal
       waits until this transaction finishes (or is seen before any write).
    2. `SELECT capacity, status FROM camps WHERE id = %s FOR UPDATE` — locks this
       camp's row. A concurrent request for the *same* camp blocks here
       until this transaction commits or rolls back; requests for
       *different* camps are unaffected (no cross-camp contention).
    3. Count active (registered/confirmed — CAPACITY_COUNTING_STATUSES)
       registrations for this camp, inside the same transaction/lock.
    4. INSERT with status='registered' if capacity remains, else
       status='waitlist'. Full camps are accepted onto the waitlist;
       withdrawn organizations or camps are rejected before any insert.

    This prevents two concurrent requests from both reading "1 spot left"
    and both inserting as 'registered': the second transaction's FOR UPDATE
    blocks until the first commits, then re-counts and correctly falls
    back to 'waitlist'.

    `organization_id` comes from `tenant` (server-resolved), `camp_id`
    from `camp.id` (server-resolved via get_registration_target) — never
    from `data`, which has no such fields (see RegistrationCreate).
    """
    with db.get_cursor() as cur:
        cur.execute(_LOCK_PUBLIC_ORGANIZATION, (tenant.organization_id,))
        organization = cur.fetchone()
        if (
            organization is None
            or not organization["site_published"]
            or organization["plan_status"] not in ACTIVE_PLAN_STATUSES
            or organization.get("review_status", "approved") != "approved"
        ):
            raise OrganizationNotAvailableError("Organization no longer available")

        # KV1: validate extra_answers against the org's registration_questions
        # inside the same locked transaction — no extra round-trip needed.
        registration_questions = organization.get('registration_questions') or []
        validate_extra_answers(registration_questions, dict(data.extra_answers))

        cur.execute(_LOCK_CAMP_CAPACITY, (camp.id,))
        locked = cur.fetchone()
        if locked is None:
            raise CampNotAvailableError(f"Camp '{camp.slug}' no longer available")
        # Bug (Security-Review, gefunden vor Kundeneinladung): "isn't
        # published" stand schon in CampNotAvailableError's Docstring als
        # abgedeckter Fall, wurde hier aber nie tatsächlich geprüft — nur
        # "Zeile existiert noch" (locked is None), nie der Status selbst.
        # TOCTOU-Fenster: get_registration_target() im Router liest
        # status='published' VOR dieser Lock-Anfrage; zieht ein Admin das
        # Camp exakt in diesem Fenster zurück (PATCH .../camps/{slug} mit
        # status='draft'), lief die Anmeldung bisher trotzdem als
        # 'registered'/'waitlist' durch. Jetzt erneut geprüft, innerhalb
        # derselben gesperrten Transaktion wie die Kapazität.
        if locked["status"] != "published":
            raise CampNotAvailableError(f"Camp '{camp.slug}' no longer available")

        cur.execute(
            _FIND_DUPLICATE_CHILD,
            (camp.id, tenant.organization_id, data.child_first_name, data.child_last_name, data.child_birth_date),
        )
        if cur.fetchone() is not None:
            raise DuplicateRegistrationError(camp.slug)

        cur.execute(
            _COUNT_ACTIVE_REGISTRATIONS,
            (camp.id, tenant.organization_id, list(CAPACITY_COUNTING_STATUSES)),
        )
        active_count = cur.fetchone()["active_count"]

        new_status = "registered" if active_count < locked["capacity"] else "waitlist"
        applied_price, member_match = _camp_member_price(cur, tenant, organization, locked, data)
        # Waitlisted bookings too: they become payable once promoted.
        address = billing_address_for(
            data, applied_price if applied_price is not None else locked.get("price_cents"), tenant.slug, camp.slug)

        player_id = players.find_or_create_player(
            cur, tenant.organization_id, data.child_first_name, data.child_last_name, data.child_birth_date)
        cur.execute(
            _INSERT_REGISTRATION,
            (
                tenant.organization_id,
                camp.id,
                new_status,
                data.parent_first_name,
                data.parent_last_name,
                str(data.parent_email),
                data.parent_phone,
                data.child_first_name,
                data.child_last_name,
                data.child_birth_date,
                data.emergency_contact_name,
                data.emergency_contact_phone,
                data.medical_notes,
                data.allergies,
                data.health_data_consent,
                data.jersey_size,
                data.pickup_authorized,
                data.photo_permission,
                data.terms_accepted,
                data.privacy_accepted,
                psycopg2.extras.Json(dict(data.extra_answers)),
                player_id,
                *address,
                applied_price,
                member_match,
            ),
        )
        return cur.fetchone()


_LOCK_TRAINING_SESSION = """
    select c.capacity, c.status, c.price_cents, c.price_member_cents,
           c.starts_at > now() as in_future, o.status as offer_status
    from camps c
    join training_offers o on o.id = c.offer_id and o.organization_id = c.organization_id
    where c.id = %s and c.organization_id = %s and c.offer_id is not null
    for update of c for share of o
"""

_FIND_ACTIVE_MEMBER = """
    select 1 from organization_memberships
    where organization_id = %s and match_key = %s and birth_date = %s and active
    limit 1
"""

_INSERT_TRAINING_REGISTRATION = """
    insert into camp_registrations (
        organization_id, camp_id, status,
        parent_first_name, parent_last_name, parent_email, parent_phone,
        child_first_name, child_last_name, child_birth_date,
        emergency_contact_name, emergency_contact_phone,
        medical_notes, allergies, health_data_consent, jersey_size, pickup_authorized,
        photo_permission, terms_accepted, privacy_accepted,
        extra_answers,
        applied_price_cents, member_match, payment_method, player_id, documentation_consent,
        parent_street, parent_postal_code, parent_city
    ) values (
        %s, %s, %s,
        %s, %s, %s, %s,
        %s, %s, %s,
        %s, %s,
        %s, %s, %s, %s, %s,
        %s, %s, %s,
        %s,
        %s, %s, %s, %s, %s,
        %s, %s, %s
    )
    returning registration_token, status, payment_status, child_first_name, child_last_name,
        applied_price_cents
"""


def create_training_registration(
    tenant: TenantContext,
    camp: RegistrationTarget,
    data: RegistrationCreate,
) -> dict:
    """
    Books one training session (a camps row with offer_id). Same single
    transaction and same lock order as create_registration (organization FOR
    SHARE, then the session row FOR UPDATE), but with training rules:

    - no waitlist: a full session raises TrainingSessionFullError (409);
    - the offer must still be published and the session still in the future
      (rechecked under the lock; TrainingSessionPastError -> 409);
    - the price is decided here, never by the client: member (active row in
      organization_memberships with the same normalised name + birth date)
      -> price_member_cents (fallback price_cents), else price_cents; the
      member lookup only runs when the organization has the members module;
    - the trainings module must be on (rechecked under the organization lock);
    - applied_price_cents / member_match / payment_method are stored on the row.

    `data.payment_method` must already be validated by the caller.
    """
    from .memberships import normalize_match_key

    with db.get_cursor() as cur:
        cur.execute(_LOCK_PUBLIC_ORGANIZATION, (tenant.organization_id,))
        organization = cur.fetchone()
        if (
            organization is None
            or not organization["site_published"]
            or organization["plan_status"] not in ACTIVE_PLAN_STATUSES
            or organization.get("review_status", "approved") != "approved"
        ):
            raise OrganizationNotAvailableError("Organization no longer available")
        modules = set(organization.get("modules") or ())
        if "trainings" not in modules:
            # Module switched off between the lookup and this lock: same as a withdrawn session.
            raise CampNotAvailableError(f"Training '{camp.slug}' no longer available")

        validate_extra_answers(organization.get("registration_questions") or [], dict(data.extra_answers))

        cur.execute(_LOCK_TRAINING_SESSION, (camp.id, tenant.organization_id))
        locked = cur.fetchone()
        if locked is None or locked["status"] != "published" or locked["offer_status"] != "published":
            raise CampNotAvailableError(f"Training '{camp.slug}' no longer available")
        if not locked["in_future"]:
            raise TrainingSessionPastError(f"Training '{camp.slug}' has already started")

        cur.execute(
            _FIND_DUPLICATE_CHILD,
            (camp.id, tenant.organization_id, data.child_first_name, data.child_last_name, data.child_birth_date),
        )
        if cur.fetchone() is not None:
            raise DuplicateRegistrationError(camp.slug)

        cur.execute(
            _COUNT_ACTIVE_REGISTRATIONS,
            (camp.id, tenant.organization_id, list(CAPACITY_COUNTING_STATUSES)),
        )
        if cur.fetchone()["active_count"] >= locked["capacity"]:
            raise TrainingSessionFullError(f"Training '{camp.slug}' is full")

        # Member price only with the members module; otherwise no lookup,
        # member_match stays NULL ("not checked") and the non-member price applies.
        member_match = None
        if "members" in modules:
            cur.execute(
                _FIND_ACTIVE_MEMBER,
                (
                    tenant.organization_id,
                    normalize_match_key(data.child_first_name, data.child_last_name),
                    data.child_birth_date,
                ),
            )
            member_match = cur.fetchone() is not None
        applied_price = locked["price_cents"]
        if member_match and locked["price_member_cents"] is not None:
            applied_price = locked["price_member_cents"]
        if data.payment_method == "online" and (applied_price is None or applied_price < MIN_ONLINE_PAYMENT_CENTS):
            # Free (or sub-minimum) bookings never go to checkout: choose
            # bar/ueberweisung instead (simplest correct rule, no auto-paid state).
            raise TrainingOnlinePaymentNotPossibleError(camp.slug)
        address = billing_address_for(data, applied_price, tenant.slug, camp.slug)

        player_id = players.find_or_create_player(
            cur, tenant.organization_id, data.child_first_name, data.child_last_name, data.child_birth_date)
        cur.execute(
            _INSERT_TRAINING_REGISTRATION,
            (
                tenant.organization_id, camp.id, "registered",
                data.parent_first_name, data.parent_last_name, str(data.parent_email), data.parent_phone,
                data.child_first_name, data.child_last_name, data.child_birth_date,
                data.emergency_contact_name, data.emergency_contact_phone,
                data.medical_notes, data.allergies, data.health_data_consent,
                data.jersey_size, data.pickup_authorized,
                data.photo_permission, data.terms_accepted, data.privacy_accepted,
                psycopg2.extras.Json(dict(data.extra_answers)),
                applied_price, member_match, data.payment_method, player_id,
                data.documentation_consent,
                *address,
            ),
        )
        return cur.fetchone()


def _lock_and_promote_next_waitlisted(
    cur,
    tenant: TenantContext,
    camp_id: UUID,
) -> Optional[dict]:
    """
    Must be called with a cursor that is inside an already-open
    transaction. Locks the camp row (idempotent/reentrant if the caller
    already holds it earlier in the same transaction), and — only if
    capacity actually remains — promotes the single oldest ('created_at
    asc, id asc': FIFO) waitlisted registration for this exact
    (camp_id, organization_id) to 'registered'.

    Returns the promoted registration's public fields, or None if there
    was no free capacity or no one on the waitlist. Never touches a
    registration outside this camp_id/organization_id pair — see this
    module's docstring for the shared camp-lock invariant that makes this
    safe under concurrent promotion attempts.
    """
    cur.execute(_LOCK_CAMP_CAPACITY, (camp_id,))
    locked = cur.fetchone()
    if locked is None:
        return None

    cur.execute(
        _COUNT_ACTIVE_REGISTRATIONS,
        (camp_id, tenant.organization_id, list(CAPACITY_COUNTING_STATUSES)),
    )
    active_count = cur.fetchone()["active_count"]
    if active_count >= locked["capacity"]:
        return None

    cur.execute(_SELECT_OLDEST_WAITLISTED, (camp_id, tenant.organization_id))
    next_in_line = cur.fetchone()
    if next_in_line is None:
        return None

    cur.execute(_PROMOTE_TO_REGISTERED, (next_in_line["id"], tenant.organization_id))
    return cur.fetchone()


def promote_next_waitlisted_registration(tenant: TenantContext, camp_id: UUID) -> Optional[dict]:
    """
    Standalone entry point for future internal/admin use — not exposed via
    any HTTP endpoint in CP-S406. See _lock_and_promote_next_waitlisted for
    the actual algorithm; this just wraps it in its own transaction for
    callers that aren't already inside one (unlike
    cancel_registration_and_promote_next, which calls the same helper
    within its own transaction to keep cancel+promote atomic).
    """
    with db.get_cursor() as cur:
        return _lock_and_promote_next_waitlisted(cur, tenant, camp_id)


def cancel_registration_and_promote_next(
    tenant: TenantContext, camp_id: UUID, registration_token: UUID, *, mark_parent_cancelled: bool = False
) -> dict:
    """
    Cancels one registration — strictly scoped by `WHERE registration_token
    = %s AND organization_id = %s AND camp_id = %s`, looked up by the
    public `registration_token` (never the internal `id` — see root
    CLAUDE.md "registration_token vs. id: nie `id` in URLs ... exponieren")
    and additionally by `camp_id` so a URL naming the wrong camp can never
    reach a registration that belongs to a different camp in the same
    organization, even though a UUID alone is "an identifier, not an
    authorization" — camp_id is the authorization boundary this function
    actually enforces. (Earlier version of this function/its HTTP endpoint
    claimed this camp-scoping in the endpoint's docstring without actually
    implementing it — fixed here, not just documented.)

    Only if the cancelled registration was previously counted against
    capacity (registered/confirmed), promotes
    previously counted against capacity (registered/confirmed), promotes
    the next waitlisted registration for the same camp in the same
    transaction. A registration that was already 'waitlist' is simply
    cancelled — nothing was freed, so nothing is promoted.

    Lock ordering: this function locks the REGISTRATION row first (`FOR
    UPDATE`), then the CAMP row (via _lock_and_promote_next_waitlisted).
    Every other capacity-affecting function here (create_registration,
    promote_next_waitlisted_registration) only ever locks the camp row — none
    of them lock a specific registration row first and then request the
    camp lock. That asymmetry is what makes this ordering deadlock-safe:
    a cycle requires two transactions each holding a lock the other one
    wants, and no other function in this module can end up holding a
    registration lock while waiting on this transaction's camp lock (they
    never take a registration lock at all). Two concurrent cancellations
    of *different* registrations on the same camp simply queue on the camp
    lock after each securing its own (non-conflicting) registration lock —
    not a deadlock, just serialization.

    The registration-row lock also closes a correctness gap, not just a
    deadlock one: without it, two concurrent cancel attempts on the *same*
    registration could both read status='registered' before either
    commits (Postgres read-committed snapshots don't block plain reads),
    and both would then (incorrectly) trigger a promotion. With the lock,
    the second transaction's read blocks until the first commits, then
    sees the now-'cancelled' status and raises InvalidStatusTransitionError
    via validate_transition("cancelled", "cancelled") — cleanly rejected,
    no double promotion.

    Raises RegistrationNotFoundError if no such registration exists for
    this tenant, or InvalidStatusTransitionError (from
    app.registration_lifecycle) if the registration's current status
    doesn't allow a transition to 'cancelled' — this includes an
    already-cancelled registration, which is rejected rather than treated
    as a harmless no-op (see registration_lifecycle.validate_transition).

    mark_parent_cancelled=True (parents' self-cancel) stamps parent_cancelled_at in the
    same transaction as the status change, so the marker can never exist without the cancel.
    """
    with db.get_cursor() as cur:
        cur.execute(_LOAD_AND_LOCK_REGISTRATION, (registration_token, tenant.organization_id, camp_id))
        registration = cur.fetchone()
        if registration is None:
            raise RegistrationNotFoundError(registration_token)

        current_status = registration["status"]
        validate_transition(current_status, "cancelled")

        # Internal `id` from here on is fine — it never crosses back out of
        # this function/module, only used for the same-transaction UPDATE.
        cur.execute(_UPDATE_STATUS, ("cancelled", registration["id"], tenant.organization_id))
        cancelled = cur.fetchone()
        if mark_parent_cancelled:
            cur.execute(
                "update camp_registrations set parent_cancelled_at = now() where id = %s and organization_id = %s",
                (registration["id"], tenant.organization_id),
            )

        promoted = None
        if current_status in CAPACITY_COUNTING_STATUSES:
            promoted = _lock_and_promote_next_waitlisted(cur, tenant, registration["camp_id"])

        return {"cancelled": cancelled, "promoted": promoted}


_LOAD_AND_LOCK_REGISTRATION_FOR_DELETE = f"""
    select r.id, r.camp_id, r.status, r.payment_status, r.payment_method, r.player_id,
           r.stripe_session_id, r.stripe_payment_intent_id, r.stripe_checkout_session_id,
           {_billing_flags("r")}
    from camp_registrations r
    where r.registration_token = %s
      and r.organization_id = %s
      and r.camp_id = %s
    for update of r
"""

_DELETE_BLOCKER = f"""
    select r.payment_status, r.payment_method, r.stripe_session_id, r.stripe_payment_intent_id,
           r.stripe_checkout_session_id, {_billing_flags("r")}
    from camp_registrations r
    where r.registration_token = %s and r.organization_id = %s and r.camp_id = %s
"""

_DELETE_REGISTRATION = "delete from camp_registrations where id = %s and organization_id = %s"

# The child's player record goes with its last registration, but only when it
# holds no documentation (notes, goals, measurements, training plans). Locked first so a
# concurrent booking of the same child cannot slip in between check and delete.
_DELETE_ORPHAN_PLAYER = """
    delete from players p
    where p.id = %s and p.organization_id = %s
      and not exists (select 1 from camp_registrations r
                      where r.player_id = p.id and r.organization_id = p.organization_id)
      and not exists (select 1 from player_notes n where n.player_id = p.id and n.organization_id = p.organization_id)
      and not exists (select 1 from player_goals g where g.player_id = p.id and g.organization_id = p.organization_id)
      and not exists (select 1 from player_measurements m where m.player_id = p.id and m.organization_id = p.organization_id)
      and not exists (select 1 from player_training_plans t where t.player_id = p.id and t.organization_id = p.organization_id)
"""


def is_paid_online(registration: dict) -> bool:
    """True when real money moved through the online checkout and is still
    held (paid, or partially refunded). A fully refunded checkout is guarded
    by its invoice/storno and fee record instead (raise_if_not_deletable)."""
    if registration["payment_status"] not in ("paid", "partially_refunded"):
        return False
    return bool(
        registration.get("payment_method") == "online"
        or registration.get("stripe_session_id")
        or registration.get("stripe_payment_intent_id")
        or registration.get("stripe_checkout_session_id")
    )


def raise_if_not_deletable(registration: dict, registration_token: UUID) -> None:
    """Order matters for the message: an invoice is the strongest reason."""
    if registration.get("has_invoice"):
        raise RegistrationHasInvoiceError(registration_token)
    if is_paid_online(registration):
        raise RegistrationPaidOnlineError(registration_token)
    if registration.get("fee_recorded"):
        raise RegistrationFeeRecordedError(registration_token)


def check_registration_deletable(organization_id: UUID, camp_id: UUID, registration_token: UUID) -> None:
    """Pre-check before any Stripe call (the delete re-checks under lock).
    A missing row is left to the delete itself (404)."""
    with db.get_read_cursor() as cur:
        cur.execute(_DELETE_BLOCKER, (registration_token, organization_id, camp_id))
        row = cur.fetchone()
    if row is not None:
        raise_if_not_deletable(row, registration_token)


def delete_registration_and_promote_next(tenant: TenantContext, camp_id: UUID, registration_token: UUID) -> dict:
    """
    Hard-deletes one registration (org admin clean-up of test or duplicate
    bookings; camps and training sessions share this table). Scoped like
    cancel_registration_and_promote_next: `registration_token` AND
    `organization_id` AND `camp_id`, so a foreign tenant or a URL naming the
    wrong camp finds nothing (RegistrationNotFoundError).

    Raises RegistrationHasInvoiceError when an invoice or storno exists
    (GoBD: the invoice and its booking stay), RegistrationPaidOnlineError for
    a registration paid online (also partially refunded) and
    RegistrationFeeRecordedError when its platform fee is recorded; the admin
    must refund or cancel instead. Same lock order as cancel (registration
    row, then camp row). If the deleted row counted against capacity
    (registered/confirmed), the oldest waitlisted registration is promoted in
    the same transaction, exactly as on cancel.

    Returns {"deleted_status", "deleted_payment_status", "promoted",
    "player_removed", "player_kept"}. The child's player record is deleted in
    the same transaction when nothing else references it and it holds no
    notes, goals or measurements (`player_removed`); otherwise it stays
    (`player_kept`). The caller closes any open Stripe Checkout BEFORE calling
    (payments.close_checkout_before_delete).
    Nothing personal is returned.
    """
    with db.get_cursor() as cur:
        cur.execute(_LOAD_AND_LOCK_REGISTRATION_FOR_DELETE, (registration_token, tenant.organization_id, camp_id))
        registration = cur.fetchone()
        if registration is None:
            raise RegistrationNotFoundError(registration_token)
        raise_if_not_deletable(registration, registration_token)

        cur.execute(_DELETE_REGISTRATION, (registration["id"], tenant.organization_id))

        promoted = None
        if registration["status"] in CAPACITY_COUNTING_STATUSES:
            promoted = _lock_and_promote_next_waitlisted(cur, tenant, registration["camp_id"])

        player_removed = player_kept = False
        if registration.get("player_id") is not None:
            cur.execute("select 1 from players where id = %s and organization_id = %s for update",
                        (registration["player_id"], tenant.organization_id))
            cur.execute(_DELETE_ORPHAN_PLAYER, (registration["player_id"], tenant.organization_id))
            player_removed = cur.rowcount > 0
            player_kept = not player_removed
        return {
            "deleted_status": registration["status"],
            "deleted_payment_status": registration["payment_status"],
            "promoted": promoted,
            "player_removed": player_removed,
            "player_kept": player_kept,
        }
