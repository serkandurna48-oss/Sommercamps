"""Eigene Website: organizations.website_url (migration 20261201120000_organization_website_url.sql).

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
from .test_review_postgres import local_database, real_db  # noqa: F401

MIGRATION = (Path(__file__).resolve().parents[2] / "supabase" / "migrations"
             / "20261201120000_organization_website_url.sql")


def _url(cursor, oid):
    with cursor() as cur:
        cur.execute("select website_url from organizations where id=%s", (oid,))
        return cur.fetchone()["website_url"]


def _set(cursor, oid, value):
    with cursor() as cur:
        cur.execute("update organizations set website_url=%s where id=%s", (value, oid))


def test_column_defaults_to_null(real_db):
    cursor, tenant, _ = real_db
    assert _url(cursor, tenant.organization_id) is None


@pytest.mark.parametrize("good", ["https://coach.example.com", "https://campspilot.vercel.app/knallgas",
                                  "https://example.com/" + "a" * 480])
def test_check_constraint_accepts_https_up_to_500(real_db, good):
    cursor, tenant, _ = real_db
    _set(cursor, tenant.organization_id, good)
    assert _url(cursor, tenant.organization_id) == good
    _set(cursor, tenant.organization_id, None)
    assert _url(cursor, tenant.organization_id) is None


@pytest.mark.parametrize("bad", ["http://coach.example.com", "javascript:alert(1)", "/knallgas", "",
                                 "https://", "https://coach example.com", "https://a.example.com/\tx",
                                 "https://example.com/" + "a" * 481])
def test_check_constraint_rejects_other_values(real_db, bad):
    cursor, tenant, _ = real_db
    with pytest.raises(psycopg2.errors.CheckViolation):
        _set(cursor, tenant.organization_id, bad)


def test_migration_is_idempotent_and_keeps_values(real_db):
    cursor, tenant, _ = real_db
    _set(cursor, tenant.organization_id, "https://coach.example.com")
    sql = MIGRATION.read_text(encoding="utf-8")
    for _ in range(2):
        with cursor() as cur:
            cur.execute(sql)
    assert _url(cursor, tenant.organization_id) == "https://coach.example.com"
    with pytest.raises(psycopg2.errors.CheckViolation):
        _set(cursor, tenant.organization_id, "http://coach.example.com")


def test_repository_reads_and_updates_website_url(real_db):
    cursor, tenant, _ = real_db
    from app.admin_schemas import OrganizationUpdate

    assert organizations.get_organization_by_slug(tenant.slug)["website_url"] is None
    row = organizations.update_organization(tenant.slug, OrganizationUpdate(website_url="https://coach.example.com"))
    assert row["website_url"] == "https://coach.example.com"
    assert _url(cursor, tenant.organization_id) == "https://coach.example.com"
    row = organizations.update_organization(tenant.slug, OrganizationUpdate(website_url=""))
    assert row["website_url"] is None
    assert any(r["slug"] == tenant.slug and r["website_url"] is None
               for r in organizations.list_organizations_filtered())


def test_create_organization_stores_website_url(real_db):
    from app.admin_schemas import OrganizationCreate

    slug = f"wu-new-{uuid4().hex[:8]}"
    row = organizations.create_organization(OrganizationCreate(
        slug=slug, name="Neu", contact_email="neu@example.com", website_url="https://neu.example.com"))
    assert row["website_url"] == "https://neu.example.com"
    slug2 = f"wu-new-{uuid4().hex[:8]}"
    assert organizations.create_organization(
        OrganizationCreate(slug=slug2, name="Neu", contact_email="neu@example.com"))["website_url"] is None


def test_public_organization_endpoint_returns_website_url(real_db):
    cursor, tenant, _ = real_db
    with TestClient(app) as client:
        assert client.get(f"/api/v1/organizations/{tenant.slug}").json()["website_url"] is None
        _set(cursor, tenant.organization_id, "https://coach.example.com")
        assert client.get(f"/api/v1/organizations/{tenant.slug}").json()["website_url"] == "https://coach.example.com"
