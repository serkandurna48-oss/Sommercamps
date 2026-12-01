from __future__ import annotations

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.repositories import organizations


def _org_row(slug: str, plan_status: str, **overrides) -> dict:
    base = {
        "id": uuid4(),
        "slug": slug,
        "name": "Demo Football Academy",
        "legal_name": None,
        "contact_email": "demo@example.com",
        "contact_phone": None,
        "logo_url": None,
        "primary_color": None,
        "plan_status": plan_status,
        "site_published": True,
        "review_status": "approved",
    }
    base.update(overrides)
    return base


@pytest.mark.parametrize("plan_status", ["pilot", "active"])
def test_get_organization_active_plan_returns_200(monkeypatch, plan_status):
    monkeypatch.setattr(
        organizations, "get_organization_by_slug", lambda slug: _org_row(slug, plan_status)
    )

    with TestClient(app) as client:
        response = client.get("/api/v1/organizations/demo-fc")

    assert response.status_code == 200
    body = response.json()
    assert body["slug"] == "demo-fc"
    assert body["name"] == "Demo Football Academy"


def test_get_organization_unknown_slug_returns_404(monkeypatch):
    monkeypatch.setattr(organizations, "get_organization_by_slug", lambda slug: None)

    with TestClient(app) as client:
        response = client.get("/api/v1/organizations/does-not-exist")

    assert response.status_code == 404


@pytest.mark.parametrize("plan_status", ["suspended", "cancelled"])
def test_get_organization_inactive_plan_returns_404(monkeypatch, plan_status):
    monkeypatch.setattr(
        organizations, "get_organization_by_slug", lambda slug: _org_row(slug, plan_status)
    )

    with TestClient(app) as client:
        response = client.get("/api/v1/organizations/demo-fc")

    assert response.status_code == 404
    # Same body shape as a genuinely unknown org — no hint of the real reason.
    assert response.json() == {"detail": "Organization not found"}


def test_get_organization_unpublished_returns_404(monkeypatch):
    """An operator-side draft (site_published=false, plan_status otherwise
    fine) must 404 exactly like an unknown or inactive org — Betreiber-
    Builder requirement: 'Unvollständige Entwürfe vor öffentlichem Zugriff
    schützen'."""
    monkeypatch.setattr(
        organizations,
        "get_organization_by_slug",
        lambda slug: _org_row(slug, "pilot", site_published=False),
    )

    with TestClient(app) as client:
        response = client.get("/api/v1/organizations/demo-fc")

    assert response.status_code == 404
    assert response.json() == {"detail": "Organization not found"}


def test_get_organization_response_excludes_internal_fields(monkeypatch):
    monkeypatch.setattr(
        organizations, "get_organization_by_slug", lambda slug: _org_row(slug, "active")
    )

    with TestClient(app) as client:
        response = client.get("/api/v1/organizations/demo-fc")

    body = response.json()
    assert "id" not in body
    assert "plan_status" not in body


def test_get_organization_response_includes_only_declared_public_fields(monkeypatch):
    monkeypatch.setattr(
        organizations, "get_organization_by_slug", lambda slug: _org_row(slug, "active")
    )

    with TestClient(app) as client:
        response = client.get("/api/v1/organizations/demo-fc")

    assert set(response.json().keys()) == {
        "slug",
        "name",
        "legal_name",
        "legal_address",
        "contact_person_name",
        "contact_email",
        "contact_phone",
        "logo_url",
        "primary_color",
        "theme",
        "intro_heading",
        "intro_text",
        "hero_image_url",
        "trainer_image_url",
        "trainer_text",
        "terms_text",
        "iban",
        # KV1: Zusatzfragen sind öffentlich (Eltern-Flow braucht sie ohne Admin-Login)
        "registration_questions",
        # Enabled modules (club page hides the training section when off)
        "modules",
        # L1 Selbstbucher: who books (form needs it without admin login)
        "participant_mode",
        # Eigene Website: link from the public page to the provider's own site
        "website_url",
    }


def test_public_editorial_content_is_returned_without_billing_notes(monkeypatch):
    content = {
        "intro_heading": "Unser Fußballsommer",
        "intro_text": "Training bei unserem Verein.",
        "hero_image_url": "https://images.example.com/camp.jpg",
    }
    monkeypatch.setattr(
        organizations, "get_organization_by_slug",
        lambda slug: _org_row(slug, "active", **content, billing_notes="Private"),
    )
    with TestClient(app) as client:
        response = client.get("/api/v1/organizations/demo-fc")
    assert response.status_code == 200
    assert {key: response.json()[key] for key in content} == content
    assert "billing_notes" not in response.json()


def test_get_organization_includes_trainer_fields(monkeypatch):
    monkeypatch.setattr(
        organizations,
        "get_organization_by_slug",
        lambda slug: _org_row(
            slug,
            "active",
            trainer_image_url="/jk/camp.jpg",
            trainer_text="Leitet die Academy und trainiert jede Camp-Gruppe selbst.",
        ),
    )
    with TestClient(app) as client:
        response = client.get("/api/v1/organizations/demo-fc")
    assert response.status_code == 200
    body = response.json()
    assert body["trainer_image_url"] == "/jk/camp.jpg"
    assert body["trainer_text"] == "Leitet die Academy und trainiert jede Camp-Gruppe selbst."


def test_get_organization_trainer_fields_null_by_default(monkeypatch):
    monkeypatch.setattr(
        organizations, "get_organization_by_slug", lambda slug: _org_row(slug, "active")
    )
    with TestClient(app) as client:
        response = client.get("/api/v1/organizations/demo-fc")
    body = response.json()
    assert body["trainer_image_url"] is None
    assert body["trainer_text"] is None


def test_get_organization_includes_terms_text(monkeypatch):
    """F1: terms_text wird in der öffentlichen Antwort mitgeliefert."""
    monkeypatch.setattr(
        organizations,
        "get_organization_by_slug",
        lambda slug: _org_row(slug, "active", terms_text="Unsere Bedingungen."),
    )
    with TestClient(app) as client:
        response = client.get("/api/v1/organizations/demo-fc")
    assert response.status_code == 200
    assert response.json()["terms_text"] == "Unsere Bedingungen."


def test_get_organization_terms_text_null_by_default(monkeypatch):
    monkeypatch.setattr(
        organizations, "get_organization_by_slug", lambda slug: _org_row(slug, "active")
    )
    with TestClient(app) as client:
        response = client.get("/api/v1/organizations/demo-fc")
    assert response.json()["terms_text"] is None


def test_get_organization_participant_mode_defaults_to_guardian(monkeypatch):
    monkeypatch.setattr(organizations, "get_organization_by_slug", lambda slug: _org_row(slug, "active"))
    with TestClient(app) as client:
        response = client.get("/api/v1/organizations/demo-fc")
    assert response.json()["participant_mode"] == "guardian"


def test_get_organization_returns_self_participant_mode(monkeypatch):
    monkeypatch.setattr(organizations, "get_organization_by_slug",
                        lambda slug: _org_row(slug, "active", participant_mode="self"))
    with TestClient(app) as client:
        response = client.get("/api/v1/organizations/demo-fc")
    assert response.json()["participant_mode"] == "self"


def test_get_organization_website_url_defaults_to_none(monkeypatch):
    monkeypatch.setattr(organizations, "get_organization_by_slug", lambda slug: _org_row(slug, "active"))
    with TestClient(app) as client:
        response = client.get("/api/v1/organizations/demo-fc")
    assert response.json()["website_url"] is None


def test_get_organization_returns_website_url(monkeypatch):
    monkeypatch.setattr(organizations, "get_organization_by_slug",
                        lambda slug: _org_row(slug, "active", website_url="https://coach.example.com"))
    with TestClient(app) as client:
        response = client.get("/api/v1/organizations/demo-fc")
    assert response.json()["website_url"] == "https://coach.example.com"
