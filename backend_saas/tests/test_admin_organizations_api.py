from __future__ import annotations

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.repositories import camps as camps_repo
from app.repositories import organizations
from app.repositories.organizations import OrganizationSlugConflictError

from .auth_helpers import org_admin_headers, owner_headers as _auth_headers

@pytest.fixture(autouse=True)
def _no_db_plan_usage(monkeypatch):
    """These tests run without a database; plan/active camps are covered in test_plan_pricing.py."""
    monkeypatch.setattr(camps_repo, "plan_usage", lambda organization_id: {"plan": "starter", "active_camps": 0})


VALID_PAYLOAD = {
    "slug": "demo-fc",
    "name": "Demo Football Academy",
    "contact_email": "demo@example.com",
}


def _org_row(slug: str = "demo-fc", plan_status: str = "pilot", **overrides) -> dict:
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
    }
    base.update(overrides)
    return base


def test_create_organization_success_returns_201(monkeypatch):
    monkeypatch.setattr(organizations, "create_organization", lambda data: _org_row(data.slug))
    headers = _auth_headers()

    with TestClient(app) as client:
        response = client.post("/admin/organizations", json=VALID_PAYLOAD, headers=headers)

    assert response.status_code == 201
    body = response.json()
    assert body["slug"] == "demo-fc"
    assert body["plan_status"] == "pilot"
    assert "id" in body  # admin view, unlike the public OrganizationPublic


def test_create_organization_passes_legal_address_through(monkeypatch):
    """MVP-Oberflächenauftrag, Blocker "Impressum/Datenschutz pro Verein":
    legal_address muss vom Request bis in die Repository-Funktion
    durchgereicht werden — sonst bleibt das neue Feld für die Einrichtung
    unbenutzbar, egal was das Formular anzeigt."""
    captured = {}

    def _create(data):
        captured["legal_address"] = data.legal_address
        return _org_row(data.slug, legal_address=data.legal_address)

    monkeypatch.setattr(organizations, "create_organization", _create)
    headers = _auth_headers()
    payload = {**VALID_PAYLOAD, "legal_address": "Musterstraße 1\n12345 Musterstadt"}

    with TestClient(app) as client:
        response = client.post("/admin/organizations", json=payload, headers=headers)

    assert response.status_code == 201
    assert captured["legal_address"] == "Musterstraße 1\n12345 Musterstadt"
    assert response.json()["legal_address"] == "Musterstraße 1\n12345 Musterstadt"


def test_create_organization_duplicate_slug_returns_409(monkeypatch):
    def _raise(data):
        raise OrganizationSlugConflictError(data.slug)

    monkeypatch.setattr(organizations, "create_organization", _raise)
    headers = _auth_headers()

    with TestClient(app) as client:
        response = client.post("/admin/organizations", json=VALID_PAYLOAD, headers=headers)

    assert response.status_code == 409


def test_create_organization_invalid_slug_returns_422():
    headers = _auth_headers()

    with TestClient(app) as client:
        response = client.post(
            "/admin/organizations",
            json={**VALID_PAYLOAD, "slug": "Not A Valid Slug"},
            headers=headers,
        )

    assert response.status_code == 422


def test_create_organization_without_auth_returns_401():
    with TestClient(app) as client:
        response = client.post("/admin/organizations", json=VALID_PAYLOAD)

    assert response.status_code == 401


def test_patch_organization_success_returns_updated_row(monkeypatch):
    monkeypatch.setattr(
        organizations,
        "update_organization",
        lambda slug, data: _org_row(slug, name="Renamed FC"),
    )
    headers = _auth_headers()

    with TestClient(app) as client:
        response = client.patch(
            "/admin/organizations/demo-fc", json={"name": "Renamed FC"}, headers=headers
        )

    assert response.status_code == 200
    assert response.json()["name"] == "Renamed FC"


def test_patch_unknown_organization_returns_404(monkeypatch):
    monkeypatch.setattr(organizations, "update_organization", lambda slug, data: None)
    headers = _auth_headers()

    with TestClient(app) as client:
        response = client.patch(
            "/admin/organizations/does-not-exist", json={"name": "X"}, headers=headers
        )

    assert response.status_code == 404


def test_list_organizations_returns_camp_count(monkeypatch):
    rows = [_org_row("club-a", camp_count=3), _org_row("club-b", camp_count=0)]
    monkeypatch.setattr(organizations, "list_organizations_filtered", lambda review_status=None: rows)
    headers = _auth_headers()

    with TestClient(app) as client:
        response = client.get("/admin/organizations", headers=headers)

    assert response.status_code == 200
    body = response.json()
    assert [o["slug"] for o in body] == ["club-a", "club-b"]
    assert body[0]["camp_count"] == 3
    assert body[1]["camp_count"] == 0


def test_list_organizations_without_auth_returns_401():
    with TestClient(app) as client:
        response = client.get("/admin/organizations")

    assert response.status_code == 401


def test_get_single_organization_returns_draft_even_when_unpublished(monkeypatch):
    """The admin single-org GET must work regardless of site_published —
    it's what powers the platform console's operator preview of a draft
    organization, which the public GET would 404 on by design."""
    monkeypatch.setattr(
        organizations,
        "get_organization_by_slug",
        lambda slug: _org_row(slug, site_published=False),
    )
    headers = _auth_headers()

    with TestClient(app) as client:
        response = client.get("/admin/organizations/demo-fc", headers=headers)

    assert response.status_code == 200
    assert response.json()["site_published"] is False


def test_unpublished_organization_reachable_for_admin_but_hidden_publicly(monkeypatch):
    """Regression guard for the exact bug found during the Richtung-C
    onboarding walkthrough (2026-09-23): the frontend's org-admin loader
    (orgAdminData.ts) called the *public* organization endpoint instead of
    the admin one, so any freshly-created draft organization could never
    open its own dashboard/Teilnehmer/Zahlungen/etc. — login redirected
    straight back to login. The backend contract itself was always correct
    (see test_organizations_api.test_get_organization_unpublished_returns_404
    and test_get_single_organization_returns_draft_even_when_unpublished
    above, which cover each side individually); this test pins both halves
    of the contract together against the *same* org state, in one place, so
    a future change can't satisfy one side while silently breaking the
    other."""
    monkeypatch.setattr(
        organizations,
        "get_organization_by_slug",
        lambda slug: _org_row(slug, site_published=False),
    )
    headers = _auth_headers()

    with TestClient(app) as client:
        admin_response = client.get("/admin/organizations/demo-fc", headers=headers)
        public_response = client.get("/api/v1/organizations/demo-fc")

    assert admin_response.status_code == 200
    assert admin_response.json()["site_published"] is False

    assert public_response.status_code == 404
    assert public_response.json() == {"detail": "Organization not found"}


def test_get_single_organization_unknown_slug_returns_404(monkeypatch):
    monkeypatch.setattr(organizations, "get_organization_by_slug", lambda slug: None)
    headers = _auth_headers()

    with TestClient(app) as client:
        response = client.get("/admin/organizations/does-not-exist", headers=headers)

    assert response.status_code == 404


def test_get_single_organization_without_auth_returns_401():
    with TestClient(app) as client:
        response = client.get("/admin/organizations/demo-fc")

    assert response.status_code == 401


def test_org_admin_can_read_own_organization(monkeypatch):
    other_org_id = uuid4()
    monkeypatch.setattr(
        organizations, "get_organization_by_slug", lambda slug: _org_row(slug, id=other_org_id)
    )
    headers = org_admin_headers(organization_id=str(other_org_id))

    with TestClient(app) as client:
        response = client.get("/admin/organizations/demo-fc", headers=headers)

    assert response.status_code == 200


def test_org_admin_cannot_read_a_different_organization(monkeypatch):
    """Paket A: 'org_admin A kann Org B weder lesen noch ändern noch
    exportieren.' — this org_admin's membership names a different
    organization_id than the one demo-fc actually resolves to."""
    monkeypatch.setattr(organizations, "get_organization_by_slug", lambda slug: _org_row(slug, id=uuid4()))
    headers = org_admin_headers(organization_id=str(uuid4()))

    with TestClient(app) as client:
        response = client.get("/admin/organizations/demo-fc", headers=headers)

    assert response.status_code == 403


def test_org_admin_cannot_update_a_different_organization(monkeypatch):
    monkeypatch.setattr(organizations, "get_organization_by_slug", lambda slug: _org_row(slug, id=uuid4()))
    monkeypatch.setattr(organizations, "update_organization", lambda slug, data: _org_row(slug))
    headers = org_admin_headers(organization_id=str(uuid4()))

    with TestClient(app) as client:
        response = client.patch("/admin/organizations/demo-fc", json={"name": "Hijacked"}, headers=headers)

    assert response.status_code == 403


def test_org_admin_cannot_export_a_different_organization(monkeypatch):
    monkeypatch.setattr(organizations, "get_organization_by_slug", lambda slug: _org_row(slug, id=uuid4()))
    headers = org_admin_headers(organization_id=str(uuid4()))

    with TestClient(app) as client:
        response = client.get("/admin/organizations/demo-fc/export.xlsx", headers=headers)

    assert response.status_code == 403


def test_org_admin_cannot_list_all_organizations(monkeypatch):
    """require_platform_owner, not require_org_access — an org_admin has no
    legitimate reason to see the platform's tenant list at all."""
    monkeypatch.setattr(organizations, "list_organizations", lambda: [_org_row("club-a")])
    headers = org_admin_headers(organization_id=str(uuid4()))

    with TestClient(app) as client:
        response = client.get("/admin/organizations", headers=headers)

    assert response.status_code == 403


def test_org_admin_cannot_create_organizations(monkeypatch):
    headers = org_admin_headers(organization_id=str(uuid4()))

    with TestClient(app) as client:
        response = client.post("/admin/organizations", json=VALID_PAYLOAD, headers=headers)

    assert response.status_code == 403


def test_platform_owner_can_read_any_organization(monkeypatch):
    monkeypatch.setattr(organizations, "get_organization_by_slug", lambda slug: _org_row(slug))
    headers = _auth_headers()

    with TestClient(app) as client:
        response = client.get("/admin/organizations/demo-fc", headers=headers)

    assert response.status_code == 200


def test_patch_organization_sets_terms_text(monkeypatch):
    """F1: Admin-Update setzt terms_text und gibt es im Response zurück."""
    captured = {}

    def _update(slug, data):
        captured["terms_text"] = data.terms_text
        return _org_row(slug, terms_text=data.terms_text)

    monkeypatch.setattr(organizations, "update_organization", _update)
    headers = _auth_headers()

    with TestClient(app) as client:
        response = client.patch(
            "/admin/organizations/demo-fc",
            json={"terms_text": "Abschnitt 1\n\nAbschnitt 2"},
            headers=headers,
        )

    assert response.status_code == 200
    assert captured["terms_text"] == "Abschnitt 1\n\nAbschnitt 2"
    assert response.json()["terms_text"] == "Abschnitt 1\n\nAbschnitt 2"


def test_patch_organization_clears_terms_text_when_empty(monkeypatch):
    """F1: Leerer String → terms_text wird NULL (Validator konvertiert '' → None)."""
    captured = {}

    def _update(slug, data):
        captured["terms_text"] = data.terms_text
        return _org_row(slug, terms_text=None)

    monkeypatch.setattr(organizations, "update_organization", _update)
    headers = _auth_headers()

    with TestClient(app) as client:
        response = client.patch(
            "/admin/organizations/demo-fc",
            json={"terms_text": ""},
            headers=headers,
        )

    assert response.status_code == 200
    assert captured["terms_text"] is None


def test_patch_organization_terms_text_too_long_returns_422():
    """F1: terms_text > 20 000 Zeichen → 422."""
    headers = _auth_headers()

    with TestClient(app) as client:
        response = client.patch(
            "/admin/organizations/demo-fc",
            json={"terms_text": "x" * 20_001},
            headers=headers,
        )

    assert response.status_code == 422


@pytest.fixture
def organization_with_private_notes(monkeypatch):
    row = _org_row(billing_notes="Internal contract: 150 EUR/month")
    monkeypatch.setattr(organizations, "get_organization_by_slug", lambda slug: row)
    writes = []

    def update(slug, data):
        changes = data.model_dump(exclude_unset=True)
        writes.append(changes)
        row.update(changes)
        return row

    monkeypatch.setattr(organizations, "update_organization", update)
    return row, writes


def test_org_admin_get_excludes_billing_notes(organization_with_private_notes):
    row, _ = organization_with_private_notes
    with TestClient(app) as client:
        response = client.get("/admin/organizations/demo-fc", headers=org_admin_headers(row["id"]))
    assert response.status_code == 200
    assert response.json()["name"] == row["name"]
    assert "billing_notes" not in response.json()
    assert "Internal contract" not in response.text


@pytest.mark.parametrize("notes", ["Changed by club", "", None])
def test_org_admin_cannot_change_or_clear_billing_notes(organization_with_private_notes, notes):
    row, writes = organization_with_private_notes
    original = dict(row)
    with TestClient(app) as client:
        response = client.patch(
            "/admin/organizations/demo-fc",
            json={"billing_notes": notes, "name": "Should not change either"},
            headers=org_admin_headers(row["id"]),
        )
    assert response.status_code == 403
    assert writes == []
    assert row == original
    assert "billing_notes" not in response.json()


def test_org_admin_normal_patch_preserves_and_excludes_billing_notes(organization_with_private_notes):
    row, writes = organization_with_private_notes
    original_notes = row["billing_notes"]
    with TestClient(app) as client:
        response = client.patch(
            "/admin/organizations/demo-fc", json={"name": "Updated club"},
            headers=org_admin_headers(row["id"]),
        )
    assert response.status_code == 200
    assert response.json()["name"] == "Updated club"
    assert "billing_notes" not in response.json()
    assert writes == [{"name": "Updated club"}]
    assert row["billing_notes"] == original_notes


@pytest.mark.parametrize("notes", ["New internal contract", None])
def test_owner_can_read_set_and_clear_billing_notes(organization_with_private_notes, notes):
    row, writes = organization_with_private_notes
    headers = _auth_headers()
    with TestClient(app) as client:
        before = client.get("/admin/organizations/demo-fc", headers=headers)
        assert before.status_code == 200
        assert before.json()["billing_notes"] == row["billing_notes"]
        response = client.patch(
            "/admin/organizations/demo-fc", json={"billing_notes": notes}, headers=headers,
        )
        after = client.get("/admin/organizations/demo-fc", headers=headers)
    assert response.status_code == 200
    assert response.json()["billing_notes"] == notes
    assert row["billing_notes"] == notes
    assert writes == [{"billing_notes": notes}]
    assert after.json()["billing_notes"] == notes


def test_patch_organization_accepts_relative_logo_url(monkeypatch):
    """A relative path like /logo.svg is valid — it matches actual project asset paths."""
    captured = {}

    def _update(slug, data):
        captured["logo_url"] = data.logo_url
        return _org_row(slug, logo_url=data.logo_url)

    monkeypatch.setattr(organizations, "update_organization", _update)
    headers = _auth_headers()

    with TestClient(app) as client:
        response = client.patch(
            "/admin/organizations/demo-fc",
            json={"logo_url": "/logo.svg"},
            headers=headers,
        )

    assert response.status_code == 200
    assert captured["logo_url"] == "/logo.svg"
    assert response.json()["logo_url"] == "/logo.svg"


def test_patch_organization_accepts_https_logo_url(monkeypatch):
    monkeypatch.setattr(
        organizations,
        "update_organization",
        lambda slug, data: _org_row(slug, logo_url=data.logo_url),
    )
    headers = _auth_headers()

    with TestClient(app) as client:
        response = client.patch(
            "/admin/organizations/demo-fc",
            json={"logo_url": "https://cdn.example.com/logo.png"},
            headers=headers,
        )

    assert response.status_code == 200


def test_patch_organization_rejects_javascript_logo_url():
    """javascript: scheme must be rejected with 422 including the field name."""
    headers = _auth_headers()

    with TestClient(app) as client:
        response = client.patch(
            "/admin/organizations/demo-fc",
            json={"logo_url": "javascript:alert(1)"},
            headers=headers,
        )

    assert response.status_code == 422
    detail = response.json()["detail"]
    assert any("logo_url" in str(e["loc"]) for e in detail)


def test_patch_organization_rejects_protocol_relative_logo_url():
    """//evil.com/x is a protocol-relative URL — mutation probe: if the //
    check is removed from _check_image_url, this test turns red because
    //evil.com/x starts with / and would wrongly pass."""
    headers = _auth_headers()

    with TestClient(app) as client:
        response = client.patch(
            "/admin/organizations/demo-fc",
            json={"logo_url": "//evil.com/x"},
            headers=headers,
        )

    assert response.status_code == 422


# ---------- L1 Selbstbucher: participant_mode ----------

def test_create_organization_participant_mode_defaults_to_guardian(monkeypatch):
    captured = {}

    def _create(data):
        captured["participant_mode"] = data.participant_mode
        return _org_row(data.slug, participant_mode=data.participant_mode)

    monkeypatch.setattr(organizations, "create_organization", _create)
    with TestClient(app) as client:
        response = client.post("/admin/organizations", json=VALID_PAYLOAD, headers=_auth_headers())
    assert response.status_code == 201
    assert captured["participant_mode"] == "guardian"
    assert response.json()["participant_mode"] == "guardian"


@pytest.mark.parametrize("mode", ["guardian", "self"])
def test_patch_organization_sets_participant_mode(monkeypatch, mode):
    captured = {}

    def _update(slug, data):
        captured["fields"] = data.model_dump(exclude_unset=True)
        return _org_row(slug, participant_mode=data.participant_mode)

    monkeypatch.setattr(organizations, "update_organization", _update)
    with TestClient(app) as client:
        response = client.patch("/admin/organizations/demo-fc", json={"participant_mode": mode},
                                headers=_auth_headers())
    assert response.status_code == 200
    assert captured["fields"] == {"participant_mode": mode}
    assert response.json()["participant_mode"] == mode


def test_org_admin_can_patch_participant_mode(monkeypatch):
    row = _org_row("demo-fc")
    monkeypatch.setattr(organizations, "get_organization_by_slug", lambda slug: row)
    monkeypatch.setattr(organizations, "update_organization",
                        lambda slug, data: {**row, "participant_mode": data.participant_mode})
    headers = org_admin_headers(organization_id=str(row["id"]))
    with TestClient(app) as client:
        response = client.patch("/admin/organizations/demo-fc", json={"participant_mode": "self"}, headers=headers)
    assert response.status_code == 200
    assert response.json()["participant_mode"] == "self"


@pytest.mark.parametrize("bad", ["parent", "SELF", "", None, 1])
def test_patch_organization_unknown_participant_mode_returns_422(monkeypatch, bad):
    called = []
    monkeypatch.setattr(organizations, "update_organization", lambda slug, data: called.append(1))
    with TestClient(app) as client:
        response = client.patch("/admin/organizations/demo-fc", json={"participant_mode": bad},
                                headers=_auth_headers())
    assert response.status_code == 422
    assert called == []


def test_create_organization_unknown_participant_mode_returns_422(monkeypatch):
    monkeypatch.setattr(organizations, "create_organization", lambda data: _org_row(data.slug))
    with TestClient(app) as client:
        response = client.post("/admin/organizations", json={**VALID_PAYLOAD, "participant_mode": "kids"},
                               headers=_auth_headers())
    assert response.status_code == 422


def test_admin_get_organization_returns_participant_mode(monkeypatch):
    monkeypatch.setattr(organizations, "get_organization_by_slug",
                        lambda slug: _org_row(slug, participant_mode="self"))
    with TestClient(app) as client:
        response = client.get("/admin/organizations/demo-fc", headers=_auth_headers())
    assert response.json()["participant_mode"] == "self"


# ---------- Eigene Website: website_url ----------

def test_create_organization_website_url_defaults_to_none(monkeypatch):
    captured = {}

    def _create(data):
        captured["website_url"] = data.website_url
        return _org_row(data.slug, website_url=data.website_url)

    monkeypatch.setattr(organizations, "create_organization", _create)
    with TestClient(app) as client:
        response = client.post("/admin/organizations", json=VALID_PAYLOAD, headers=_auth_headers())
    assert response.status_code == 201
    assert captured["website_url"] is None
    assert response.json()["website_url"] is None


def test_create_organization_accepts_https_website_url(monkeypatch):
    captured = {}

    def _create(data):
        captured["website_url"] = data.website_url
        return _org_row(data.slug, website_url=data.website_url)

    monkeypatch.setattr(organizations, "create_organization", _create)
    with TestClient(app) as client:
        response = client.post("/admin/organizations",
                               json={**VALID_PAYLOAD, "website_url": "  https://coach.example.com/start  "},
                               headers=_auth_headers())
    assert response.status_code == 201
    assert captured["website_url"] == "https://coach.example.com/start"
    assert response.json()["website_url"] == "https://coach.example.com/start"


@pytest.mark.parametrize("value", ["https://campspilot.vercel.app/knallgas", "https://coach.example.com"])
def test_patch_organization_sets_website_url(monkeypatch, value):
    captured = {}

    def _update(slug, data):
        captured["fields"] = data.model_dump(exclude_unset=True)
        return _org_row(slug, website_url=data.website_url)

    monkeypatch.setattr(organizations, "update_organization", _update)
    with TestClient(app) as client:
        response = client.patch("/admin/organizations/demo-fc", json={"website_url": value},
                                headers=_auth_headers())
    assert response.status_code == 200
    assert captured["fields"] == {"website_url": value}
    assert response.json()["website_url"] == value


@pytest.mark.parametrize("empty", ["", "   ", None])
def test_patch_organization_empty_website_url_clears_it(monkeypatch, empty):
    captured = {}

    def _update(slug, data):
        captured["fields"] = data.model_dump(exclude_unset=True)
        return _org_row(slug, website_url=None)

    monkeypatch.setattr(organizations, "update_organization", _update)
    with TestClient(app) as client:
        response = client.patch("/admin/organizations/demo-fc", json={"website_url": empty},
                                headers=_auth_headers())
    assert response.status_code == 200
    assert captured["fields"] == {"website_url": None}
    assert response.json()["website_url"] is None


@pytest.mark.parametrize("bad", [
    "http://coach.example.com",
    "javascript:alert(1)",
    "//coach.example.com",
    "/knallgas",
    "coach.example.com",
    "https://",
    "https://coach example.com",
    "https://coach.example.com/\nx",
    "https://coach.example.com/\x00",
    "https://coach.example.com/\u2028x",
    "https://example.com/" + "a" * 481,
    1,
])
def test_patch_organization_invalid_website_url_returns_422(monkeypatch, bad):
    called = []
    monkeypatch.setattr(organizations, "update_organization", lambda slug, data: called.append(1))
    with TestClient(app) as client:
        response = client.patch("/admin/organizations/demo-fc", json={"website_url": bad},
                                headers=_auth_headers())
    assert response.status_code == 422
    assert called == []


def test_patch_organization_website_url_max_length_500_is_ok(monkeypatch):
    value = "https://example.com/" + "a" * 480
    assert len(value) == 500
    monkeypatch.setattr(organizations, "update_organization",
                        lambda slug, data: _org_row(slug, website_url=data.website_url))
    with TestClient(app) as client:
        response = client.patch("/admin/organizations/demo-fc", json={"website_url": value},
                                headers=_auth_headers())
    assert response.status_code == 200


def test_org_admin_can_patch_website_url(monkeypatch):
    row = _org_row("demo-fc")
    monkeypatch.setattr(organizations, "get_organization_by_slug", lambda slug: row)
    monkeypatch.setattr(organizations, "update_organization",
                        lambda slug, data: {**row, "website_url": data.website_url})
    headers = org_admin_headers(organization_id=str(row["id"]))
    with TestClient(app) as client:
        response = client.patch("/admin/organizations/demo-fc",
                                json={"website_url": "https://coach.example.com"}, headers=headers)
    assert response.status_code == 200
    assert response.json()["website_url"] == "https://coach.example.com"


def test_admin_get_and_list_organizations_return_website_url(monkeypatch):
    row = _org_row("demo-fc", website_url="https://coach.example.com")
    monkeypatch.setattr(organizations, "get_organization_by_slug", lambda slug: row)
    monkeypatch.setattr(organizations, "list_organizations", lambda: [{**row, "camp_count": 0}])
    monkeypatch.setattr(organizations, "list_organizations_filtered",
                        lambda review_status=None: [{**row, "camp_count": 0}])
    with TestClient(app) as client:
        single = client.get("/admin/organizations/demo-fc", headers=_auth_headers())
        listing = client.get("/admin/organizations", headers=_auth_headers())
    assert single.json()["website_url"] == "https://coach.example.com"
    assert listing.status_code == 200
    assert listing.json()[0]["website_url"] == "https://coach.example.com"
