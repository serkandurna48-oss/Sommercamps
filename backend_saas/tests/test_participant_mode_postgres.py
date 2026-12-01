"""L1 Selbstbucher: organizations.participant_mode (migration 20261201100000_participant_mode.sql).

Real disposable local Postgres (REVIEW_POSTGRES_PORT); synthetic data only.
"""

from __future__ import annotations

from pathlib import Path
from uuid import uuid4

import psycopg2
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.repositories import organizations
from app.repositories import registrations as registrations_repo
from app.schemas import RegistrationCreate
from .test_registrations_api import _valid_payload
from .test_review_postgres import local_database, real_db  # noqa: F401

MIGRATION = Path(__file__).resolve().parents[2] / "supabase" / "migrations" / "20261201100000_participant_mode.sql"


def _new_org(cursor, **extra) -> uuid4:
    oid = uuid4()
    with cursor() as cur:
        cur.execute("INSERT INTO organizations(id,slug,name,contact_email) VALUES (%s,%s,'N','n@example.com')",
                    (oid, f"pm-{oid.hex}"))
    return oid


def _mode(cursor, oid):
    with cursor() as cur:
        cur.execute("select participant_mode from organizations where id=%s", (oid,))
        return cur.fetchone()["participant_mode"]


def test_column_defaults_to_guardian(real_db):
    cursor, tenant, _ = real_db
    assert _mode(cursor, tenant.organization_id) == "guardian"
    assert _mode(cursor, _new_org(cursor)) == "guardian"


@pytest.mark.parametrize("bad", ["parent", "SELF", "", "kind"])
def test_check_constraint_rejects_foreign_values(real_db, bad):
    cursor, tenant, _ = real_db
    with pytest.raises(psycopg2.errors.CheckViolation):
        with cursor() as cur:
            cur.execute("update organizations set participant_mode=%s where id=%s", (bad, tenant.organization_id))
    with pytest.raises(psycopg2.errors.NotNullViolation):
        with cursor() as cur:
            cur.execute("update organizations set participant_mode=null where id=%s", (tenant.organization_id,))
    with cursor() as cur:
        cur.execute("update organizations set participant_mode='self' where id=%s", (tenant.organization_id,))
    assert _mode(cursor, tenant.organization_id) == "self"


def test_migration_is_idempotent_and_keeps_values(real_db):
    cursor, tenant, _ = real_db
    with cursor() as cur:
        cur.execute("update organizations set participant_mode='self' where id=%s", (tenant.organization_id,))
    sql = MIGRATION.read_text(encoding="utf-8")
    for _ in range(2):
        with cursor() as cur:
            cur.execute(sql)
    assert _mode(cursor, tenant.organization_id) == "self"
    with pytest.raises(psycopg2.errors.CheckViolation):
        with cursor() as cur:
            cur.execute("update organizations set participant_mode='x' where id=%s", (tenant.organization_id,))


def test_repository_reads_and_updates_participant_mode(real_db):
    cursor, tenant, _ = real_db
    from app.admin_schemas import OrganizationUpdate

    assert organizations.get_organization_by_slug(tenant.slug)["participant_mode"] == "guardian"
    row = organizations.update_organization(tenant.slug, OrganizationUpdate(participant_mode="self"))
    assert row["participant_mode"] == "self"
    assert _mode(cursor, tenant.organization_id) == "self"


def test_create_organization_stores_participant_mode(real_db):
    cursor, _, _ = real_db
    from app.admin_schemas import OrganizationCreate

    slug = f"pm-new-{uuid4().hex[:8]}"
    row = organizations.create_organization(
        OrganizationCreate(slug=slug, name="Neu", contact_email="neu@example.com", participant_mode="self"))
    assert row["participant_mode"] == "self"
    slug2 = f"pm-new-{uuid4().hex[:8]}"
    assert organizations.create_organization(
        OrganizationCreate(slug=slug2, name="Neu", contact_email="neu@example.com"))["participant_mode"] == "guardian"


def _stored_names(cursor, tenant):
    with cursor() as cur:
        cur.execute("select parent_first_name, parent_last_name, child_first_name, child_last_name "
                    "from camp_registrations where organization_id=%s", (tenant.organization_id,))
        return cur.fetchone()


def test_public_registration_in_self_mode_stores_participant_as_booker(real_db):
    cursor, tenant, _ = real_db
    with cursor() as cur:
        cur.execute("update organizations set participant_mode='self' where id=%s", (tenant.organization_id,))
        cur.execute("update camps set age_max=99 where organization_id=%s and slug='summer-1'", (tenant.organization_id,))
    payload = _valid_payload(parent_first_name="Anders", parent_last_name="Jemand",
                             child_first_name="Erwin", child_last_name="Erwachsen", child_birth_date="1995-03-14")
    with TestClient(app) as client:
        r = client.post(f"/api/v1/organizations/{tenant.slug}/camps/summer-1/registrations", json=payload)
    assert r.status_code == 201, r.text
    row = _stored_names(cursor, tenant)
    assert (row["parent_first_name"], row["parent_last_name"]) == ("Erwin", "Erwachsen")
    assert (row["child_first_name"], row["child_last_name"]) == ("Erwin", "Erwachsen")


def test_public_registration_in_guardian_mode_is_unchanged(real_db):
    cursor, tenant, _ = real_db
    payload = _valid_payload(parent_first_name="Paula", parent_last_name="Elternteil",
                             child_first_name="Kira", child_last_name="Kind")
    with TestClient(app) as client:
        r = client.post(f"/api/v1/organizations/{tenant.slug}/camps/summer-1/registrations", json=payload)
    assert r.status_code == 201, r.text
    row = _stored_names(cursor, tenant)
    assert (row["parent_first_name"], row["parent_last_name"]) == ("Paula", "Elternteil")


def test_public_organization_endpoint_returns_participant_mode(real_db):
    cursor, tenant, _ = real_db
    with TestClient(app) as client:
        assert client.get(f"/api/v1/organizations/{tenant.slug}").json()["participant_mode"] == "guardian"
        with cursor() as cur:
            cur.execute("update organizations set participant_mode='self' where id=%s", (tenant.organization_id,))
        assert client.get(f"/api/v1/organizations/{tenant.slug}").json()["participant_mode"] == "self"


def test_repository_create_registration_untouched(real_db):
    """The repository stores what it gets; the mode is applied in the router only."""
    cursor, tenant, camp = real_db
    data = RegistrationCreate(**_valid_payload(parent_first_name="Paula", child_first_name="Kira"))
    registrations_repo.create_registration(tenant, camp, data)
    assert _stored_names(cursor, tenant)["parent_first_name"] == "Paula"
