"""
Organization repository — lookup-by-slug plus platform-admin writes.

`list_organizations` is platform-owner-only (app/routers/admin.py, gated
by app/auth_deps.py::require_platform_owner) — the public, tenant-scoped
routers never call it and have no route that could return it. The original
concern behind not having a list endpoint ("would leak the tenant list
across tenants") is about the *public* API; it does not apply to the
platform owner, who by definition needs to see every tenant to run the
platform (list them, onboard a new one). Keep it that way: never expose
list_organizations through an unauthenticated route, and never to an
org_admin (see require_platform_owner vs. require_org_access).

create_organization/update_organization exist only for the platform-admin
surface (app/routers/admin.py, gated by app/auth_deps.py) — the public,
tenant-scoped routers never call them.
"""

from __future__ import annotations

from typing import Optional

import psycopg2.errors
import psycopg2.extras

from .. import db
from ..admin_schemas import OrganizationCreate, OrganizationUpdate

_ORGANIZATION_FIELDS = """
    id, slug, name, legal_name, legal_address, contact_email, contact_phone, contact_person_name,
    logo_url, primary_color, plan_status, theme, iban,
    intro_heading, intro_text, hero_image_url, trainer_image_url, trainer_text, terms_text, billing_notes, site_published,
    registration_questions, participant_mode, website_url,
    review_status, avv_accepted_at, avv_version, submitted_at, approved_at, approved_by, review_note,
    modules
"""

_SELECT_BY_SLUG = f"""
    select {_ORGANIZATION_FIELDS}
    from organizations
    where slug = %s
"""

_SELECT_BY_ID = f"""
    select {_ORGANIZATION_FIELDS}
    from organizations
    where id = %s
"""

_SELECT_ALL = f"""
    select {', '.join(f'o.{c.strip()}' for c in _ORGANIZATION_FIELDS.strip().split(','))},
           count(c.id) as camp_count
    from organizations o
    left join camps c on c.organization_id = o.id and c.offer_id is null
    group by o.id
    order by o.name asc
"""

_INSERT_ORGANIZATION = f"""
    insert into organizations (
        slug, name, legal_name, legal_address, contact_email, contact_phone, contact_person_name,
        logo_url, primary_color, plan_status, iban,
        intro_heading, intro_text, hero_image_url, trainer_image_url, trainer_text, terms_text, billing_notes, site_published,
        registration_questions, participant_mode, website_url
    ) values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
    returning {_ORGANIZATION_FIELDS}
"""


class OrganizationSlugConflictError(Exception):
    """An organization with this slug already exists — maps to 409."""

    def __init__(self, slug: str):
        self.slug = slug
        super().__init__(f"Organization slug '{slug}' already exists")


def get_organization_by_slug(slug: str) -> Optional[dict]:
    """
    The one organization-by-slug query in this service. Used for tenant
    resolution (app.tenancy.resolve_tenant reads id/slug/name/plan_status
    from the result), the public organization endpoint (app.routers.
    organizations reads the branding/contact fields via OrganizationPublic,
    which — like every response model — only ever exposes the fields it
    explicitly declares; `id` and `plan_status` being present in this dict
    does not make them public), and the admin surface (app/routers/admin.py
    uses it to resolve a slug to an organization_id for camp creation —
    deliberately NOT tenancy.resolve_tenant, since an admin must be able to
    act on a `suspended` organization too, which resolve_tenant would 404 on).

    Returns None if no organization matches. SQL is parametrized; `slug` is
    never interpolated into the query text.
    """
    with db.get_read_cursor() as cur:
        cur.execute(_SELECT_BY_SLUG, (slug,))
        return cur.fetchone()


def get_organization_by_id(organization_id: str) -> Optional[dict]:
    """Companion to get_organization_by_slug, for the one case where a
    caller only has an organization_id — app/routers/admin.py's /admin/me,
    resolving an org_admin's organization_members rows (which store
    organization_id, not slug) back to slugs the frontend can route on."""
    with db.get_read_cursor() as cur:
        cur.execute(_SELECT_BY_ID, (organization_id,))
        return cur.fetchone()


def list_organizations() -> list[dict]:
    """Platform-admin only — every organization regardless of plan_status,
    with a `camp_count` (single aggregate query, not one COUNT per
    organization) for the platform console's tenant list. See module
    docstring for why this is safe (no public route ever calls it)."""
    with db.get_cursor() as cur:
        cur.execute(_SELECT_ALL)
        return cur.fetchall()


def create_organization(data: OrganizationCreate) -> dict:
    """Platform-admin only. Raises OrganizationSlugConflictError if the slug
    is already taken (DB-enforced via organizations_slug_key — this is the
    authoritative check; OrganizationCreate's format validator only catches
    malformed slugs, not duplicates)."""
    with db.get_cursor() as cur:
        try:
            cur.execute(
                _INSERT_ORGANIZATION,
                (
                    data.slug,
                    data.name,
                    data.legal_name,
                    data.legal_address,
                    str(data.contact_email),
                    data.contact_phone,
                    data.contact_person_name,
                    data.logo_url,
                    data.primary_color,
                    data.plan_status,
                    data.iban,
                    data.intro_heading,
                    data.intro_text,
                    data.hero_image_url,
                    data.trainer_image_url,
                    data.trainer_text,
                    data.terms_text,
                    data.billing_notes,
                    data.site_published,
                    psycopg2.extras.Json([q.model_dump() for q in data.registration_questions]),
                    data.participant_mode,
                    data.website_url,
                ),
            )
        except psycopg2.errors.UniqueViolation as exc:
            raise OrganizationSlugConflictError(data.slug) from exc
        return cur.fetchone()


def list_organizations_filtered(review_status: Optional[str] = None) -> list[dict]:
    """Platform-admin only — same as list_organizations but with optional
    review_status filter. review_status=None returns all organizations."""
    cols = ", ".join(f"o.{c.strip()}" for c in _ORGANIZATION_FIELDS.strip().split(","))
    if review_status:
        query = f"""
            select {cols}, count(c.id) as camp_count
            from organizations o
            left join camps c on c.organization_id = o.id and c.offer_id is null
            where o.review_status = %s
            group by o.id
            order by o.name asc
        """
        with db.get_cursor() as cur:
            cur.execute(query, (review_status,))
            return cur.fetchall()
    with db.get_cursor() as cur:
        cur.execute(
            f"""
            select {cols}, count(c.id) as camp_count
            from organizations o
            left join camps c on c.organization_id = o.id and c.offer_id is null
            group by o.id
            order by o.name asc
            """
        )
        return cur.fetchall()


def update_organization(slug: str, data: OrganizationUpdate) -> Optional[dict]:
    """
    Platform-admin only. Only fields the caller actually set (`exclude_unset`
    — a PATCH must be able to distinguish "not mentioned" from "explicitly
    cleared") are written; `slug` itself is immutable (not a field on
    OrganizationUpdate) since renaming it would break every existing camp
    URL under this organization. Returns None if no organization has this
    slug.

    The column list interpolated into `set_clause` below comes only from
    OrganizationUpdate's own declared field names (a fixed set controlled by
    this module, never by request data) — every actual value stays a
    parametrized placeholder, so this remains injection-safe despite the
    f-string.
    """
    fields = data.model_dump(exclude_unset=True)
    if "contact_email" in fields and fields["contact_email"] is not None:
        fields["contact_email"] = str(fields["contact_email"])
    # registration_questions is a list of dicts after model_dump(); psycopg2
    # cannot auto-adapt a list of dicts to JSONB — wrap it explicitly.
    if "registration_questions" in fields:
        rq = fields["registration_questions"]
        fields["registration_questions"] = psycopg2.extras.Json(
            rq if rq is not None else []
        )
    if not fields:
        return get_organization_by_slug(slug)

    set_clause = ", ".join(f"{column} = %s" for column in fields)
    query = f"""
        update organizations
        set {set_clause}
        where slug = %s
        returning {_ORGANIZATION_FIELDS}
    """
    with db.get_cursor() as cur:
        cur.execute(query, (*fields.values(), slug))
        return cur.fetchone()


def set_modules(slug: str, modules: list[str]) -> Optional[tuple[list[str], dict]]:
    """Platform-owner only. `modules` must already be normalized
    (app.modules.normalize_modules: known names, camps included); the DB
    check constraint enforces the same rule. Reads the previous value under
    a row lock in the same transaction, so concurrent changes cannot mix up
    the audit diff. Returns (previous modules, updated row), or None if no
    organization has this slug."""
    with db.get_cursor() as cur:
        cur.execute("select modules from organizations where slug = %s for update", (slug,))
        before = cur.fetchone()
        if before is None:
            return None
        cur.execute(
            f"""
            update organizations
            set modules = %s
            where slug = %s
            returning {_ORGANIZATION_FIELDS}
            """,
            (list(modules), slug),
        )
        return list(before["modules"] or []), cur.fetchone()


def submit_for_review(slug: str, avv_version: str) -> Optional[dict]:
    """Sets review_status='submitted', submitted_at and avv fields server-side.
    Only allowed from draft or rejected — returns None if org not found or
    status transition not allowed."""
    with db.get_cursor() as cur:
        cur.execute(
            f"""
            update organizations
            set review_status = 'submitted',
                submitted_at = now(),
                avv_accepted_at = now(),
                avv_version = %s
            where slug = %s
              and review_status in ('draft', 'rejected')
            returning {_ORGANIZATION_FIELDS}
            """,
            (avv_version, slug),
        )
        return cur.fetchone()


def approve_organization(slug: str, approved_by_user_id: str) -> Optional[dict]:
    """Platform-owner action: approve → review_status='approved', approved_at=now(),
    approved_by set, site_published=true. Only from submitted."""
    with db.get_cursor() as cur:
        cur.execute(
            f"""
            update organizations
            set review_status = 'approved',
                approved_at = now(),
                approved_by = %s,
                site_published = true
            where slug = %s
              and review_status = 'submitted'
            returning {_ORGANIZATION_FIELDS}
            """,
            (approved_by_user_id, slug),
        )
        return cur.fetchone()


def reject_organization(slug: str, note: str) -> Optional[dict]:
    """Platform-owner action: reject → review_status='rejected', review_note set.
    Only from submitted."""
    with db.get_cursor() as cur:
        cur.execute(
            f"""
            update organizations
            set review_status = 'rejected',
                review_note = %s
            where slug = %s
              and review_status = 'submitted'
            returning {_ORGANIZATION_FIELDS}
            """,
            (note, slug),
        )
        return cur.fetchone()


def create_signup_organization(
    *,
    slug: str,
    name: str,
    contact_email: str,
    contact_person_name: str,
    user_id: str,
) -> dict:
    """Atomically creates an organization (draft/unpublished/pilot), an
    organization_members row (org_admin), and an audit_log entry — all in
    one transaction. Called only from the self-signup flow; any DB error
    rolls back all three and the caller is responsible for deleting the
    Supabase Auth user. Returns the organization row."""
    with db.get_cursor() as cur:
        cur.execute(
            f"""
            insert into organizations (
                slug, name, contact_email, contact_person_name,
                plan_status, site_published, review_status
            ) values (%s, %s, %s, %s, 'pilot', false, 'draft')
            returning {_ORGANIZATION_FIELDS}
            """,
            (slug, name, contact_email, contact_person_name),
        )
        org = cur.fetchone()

        cur.execute(
            """
            insert into organization_members (organization_id, user_id, role)
            values (%s, %s, 'org_admin')
            """,
            (org["id"], user_id),
        )

        cur.execute(
            """
            insert into audit_log
                (actor_user_id, actor_email, action, organization_id, target_type, target_id)
            values (%s, %s, 'org.self_signup', %s, 'organization', %s)
            """,
            (user_id, contact_email, str(org["id"]), slug),
        )

        return org
