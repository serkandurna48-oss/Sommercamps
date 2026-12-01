from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.notifications import sending
from app.repositories import organizations
from app.repositories import registrations as registrations_repo
from app.repositories.registrations import RegistrationTarget
from app.tenancy import TenantContext

ORG_SLUG = "demo-fc"
CAMP_SLUG = "summer-1"


def _org_row(slug: str, plan_status: str = "active") -> dict:
    return {
        "id": uuid4(),
        "slug": slug,
        "name": "Demo FC",
        "legal_name": None,
        "contact_email": "demo@example.com",
        "contact_phone": None,
        "logo_url": None,
        "primary_color": None,
        "plan_status": plan_status,
        "site_published": True,
        "review_status": "approved",
    }


def _patch_org(monkeypatch, slug: str = ORG_SLUG, plan_status: str = "active") -> None:
    monkeypatch.setattr(organizations, "get_organization_by_slug", lambda s: _org_row(s, plan_status))


def _target(organization_id=None, **overrides) -> RegistrationTarget:
    base = dict(
        id=uuid4(),
        organization_id=organization_id or uuid4(),
        slug=CAMP_SLUG,
        title="Summer Camp Week 1",
        start_date=date(2027, 7, 5),
        end_date=date(2027, 7, 9),
        registration_start=None,
        registration_end=None,
        age_min=6,
        age_max=12,
        capacity=20,
        status="published",
    )
    base.update(overrides)
    return RegistrationTarget(**base)


def _valid_payload(**overrides) -> dict:
    base = {
        "parent_first_name": "Max",
        "parent_last_name": "Mustermann",
        "parent_email": "max@example.com",
        "parent_phone": "+49 123 456789",
        "child_first_name": "Lena",
        "child_last_name": "Mustermann",
        "child_birth_date": "2017-05-10",  # age 10 at 2027-07-05 start
        "emergency_contact_name": "Anna Mustermann",
        "emergency_contact_phone": "+49 987 654321",
        "medical_notes": None,
        "allergies": None,
        "photo_permission": False,
        "terms_accepted": True,
        "privacy_accepted": True,
        # Billing address: required for paid bookings (20261107130000).
        "parent_street": "Musterweg 1",
        "parent_postal_code": "34117",
        "parent_city": "Kassel",
    }
    base.update(overrides)
    return base


def _fake_created_row(**overrides) -> dict:
    base = {"registration_token": uuid4(), "status": "registered", "payment_status": "open"}
    base.update(overrides)
    return base


def _post(client: TestClient, payload: dict, org_slug: str = ORG_SLUG, camp_slug: str = CAMP_SLUG):
    return client.post(
        f"/api/v1/organizations/{org_slug}/camps/{camp_slug}/registrations", json=payload
    )


@pytest.mark.parametrize("field", ["allergies", "medical_notes"])
def test_health_data_requires_explicit_consent_even_when_general_privacy_accepted(monkeypatch, field):
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())
    create = pytest.MonkeyPatch()
    try:
        called = []
        create.setattr(registrations_repo, "create_registration", lambda *args: called.append(args))
        with TestClient(app) as client:
            for consent in (None, False, "true"):
                payload = _valid_payload(**{field: "synthetic test note"})
                if consent is not None:
                    payload["health_data_consent"] = consent
                assert _post(client, payload).status_code == 422
        assert called == []
    finally:
        create.undo()


def test_health_consent_positive_and_legacy_without_health(monkeypatch):
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())
    seen = []
    def create(tenant, camp, data):
        seen.append(data)
        return _fake_created_row()
    monkeypatch.setattr(registrations_repo, "create_registration", create)
    with TestClient(app) as client:
        assert _post(client, _valid_payload(allergies="synthetic", health_data_consent=True)).status_code == 201
        assert _post(client, _valid_payload()).status_code == 201
    assert [data.health_data_consent for data in seen] == [True, False]


# --------------------------------------------------------------------------
# Happy path
# --------------------------------------------------------------------------


def test_valid_registration_returns_201(monkeypatch):
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())
    monkeypatch.setattr(
        registrations_repo, "create_registration", lambda tenant, camp, data: _fake_created_row()
    )

    with TestClient(app) as client:
        response = _post(client, _valid_payload())

    assert response.status_code == 201


def test_response_contains_only_token_status_payment_status(monkeypatch):
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())
    monkeypatch.setattr(
        registrations_repo, "create_registration", lambda tenant, camp, data: _fake_created_row()
    )

    with TestClient(app) as client:
        response = _post(client, _valid_payload())

    body = response.json()
    assert set(body.keys()) == {"registration_token", "status", "payment_status", "payment_reference"}
    assert body["status"] == "registered"
    assert body["payment_status"] == "open"
    # Deterministic from selected camp title and token; the mail uses the same reference.
    assert body["payment_reference"] == f"Summer Camp Week 1 CP-{body['registration_token'][:8].upper()}"


def test_response_contains_no_internal_ids(monkeypatch):
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())
    monkeypatch.setattr(
        registrations_repo, "create_registration", lambda tenant, camp, data: _fake_created_row()
    )

    with TestClient(app) as client:
        response = _post(client, _valid_payload())

    body = response.json()
    assert "id" not in body
    assert "organization_id" not in body
    assert "camp_id" not in body


# --------------------------------------------------------------------------
# Tenant
# --------------------------------------------------------------------------


def test_unknown_organization_returns_404(monkeypatch):
    monkeypatch.setattr(organizations, "get_organization_by_slug", lambda slug: None)

    with TestClient(app) as client:
        response = _post(client, _valid_payload(), org_slug="does-not-exist")

    assert response.status_code == 404


def test_suspended_organization_returns_404(monkeypatch):
    _patch_org(monkeypatch, plan_status="suspended")

    with TestClient(app) as client:
        response = _post(client, _valid_payload())

    assert response.status_code == 404


def test_camp_belonging_to_different_tenant_returns_404(monkeypatch):
    # get_registration_target's own WHERE clause excludes a camp slug that
    # only exists under a different organization_id — simulate that here
    # exactly like the real query would (None result).
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: None)

    with TestClient(app) as client:
        response = _post(client, _valid_payload())

    assert response.status_code == 404


# --------------------------------------------------------------------------
# Camp
# --------------------------------------------------------------------------


def test_unknown_camp_slug_returns_404(monkeypatch):
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: None)

    with TestClient(app) as client:
        response = _post(client, _valid_payload(), camp_slug="does-not-exist")

    assert response.status_code == 404


@pytest.mark.parametrize("nonpublic_status", ["draft", "closed", "archived"])
def test_non_published_camp_not_registrable(monkeypatch, nonpublic_status):
    # get_registration_target's query filters status='published' at the SQL
    # level, so a draft/closed/archived camp is None here too — see its
    # docstring. Simulated the same way as the read API's equivalent tests.
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: None)

    with TestClient(app) as client:
        response = _post(client, _valid_payload())

    assert response.status_code == 404


# --------------------------------------------------------------------------
# Registration window
# --------------------------------------------------------------------------


def test_registration_before_window_start_rejected(monkeypatch):
    _patch_org(monkeypatch)
    future = datetime.now(timezone.utc) + timedelta(days=10)
    monkeypatch.setattr(
        registrations_repo,
        "get_registration_target",
        lambda tenant, slug: _target(registration_start=future),
    )

    with TestClient(app) as client:
        response = _post(client, _valid_payload())

    assert response.status_code == 422


def test_registration_after_window_end_rejected(monkeypatch):
    _patch_org(monkeypatch)
    past = datetime.now(timezone.utc) - timedelta(days=10)
    monkeypatch.setattr(
        registrations_repo,
        "get_registration_target",
        lambda tenant, slug: _target(registration_end=past),
    )

    with TestClient(app) as client:
        response = _post(client, _valid_payload())

    assert response.status_code == 422


def test_registration_within_window_allowed(monkeypatch):
    _patch_org(monkeypatch)
    now = datetime.now(timezone.utc)
    monkeypatch.setattr(
        registrations_repo,
        "get_registration_target",
        lambda tenant, slug: _target(
            registration_start=now - timedelta(days=1), registration_end=now + timedelta(days=1)
        ),
    )
    monkeypatch.setattr(
        registrations_repo, "create_registration", lambda tenant, camp, data: _fake_created_row()
    )

    with TestClient(app) as client:
        response = _post(client, _valid_payload())

    assert response.status_code == 201


def test_registration_without_window_bounds_allowed(monkeypatch):
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())
    monkeypatch.setattr(
        registrations_repo, "create_registration", lambda tenant, camp, data: _fake_created_row()
    )

    with TestClient(app) as client:
        response = _post(client, _valid_payload())

    assert response.status_code == 201


# --------------------------------------------------------------------------
# Age
# --------------------------------------------------------------------------


def test_age_exactly_age_min_allowed(monkeypatch):
    _patch_org(monkeypatch)
    camp = _target(age_min=6, age_max=12)  # start_date 2027-07-05
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: camp)
    monkeypatch.setattr(
        registrations_repo, "create_registration", lambda tenant, camp, data: _fake_created_row()
    )

    with TestClient(app) as client:
        response = _post(client, _valid_payload(child_birth_date="2021-07-05"))  # exactly 6

    assert response.status_code == 201


def test_age_exactly_age_max_allowed(monkeypatch):
    _patch_org(monkeypatch)
    camp = _target(age_min=6, age_max=12)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: camp)
    monkeypatch.setattr(
        registrations_repo, "create_registration", lambda tenant, camp, data: _fake_created_row()
    )

    with TestClient(app) as client:
        response = _post(client, _valid_payload(child_birth_date="2015-07-05"))  # exactly 12

    assert response.status_code == 201


def test_age_too_young_returns_422(monkeypatch):
    _patch_org(monkeypatch)
    camp = _target(age_min=6, age_max=12)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: camp)

    with TestClient(app) as client:
        response = _post(client, _valid_payload(child_birth_date="2022-07-05"))  # age 5

    assert response.status_code == 422


def test_age_too_old_returns_422(monkeypatch):
    _patch_org(monkeypatch)
    camp = _target(age_min=6, age_max=12)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: camp)

    with TestClient(app) as client:
        response = _post(client, _valid_payload(child_birth_date="2014-07-05"))  # age 13

    assert response.status_code == 422


# --------------------------------------------------------------------------
# Consent
# --------------------------------------------------------------------------


def test_terms_not_accepted_returns_422(monkeypatch):
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())

    with TestClient(app) as client:
        response = _post(client, _valid_payload(terms_accepted=False))

    assert response.status_code == 422


def test_privacy_not_accepted_returns_422(monkeypatch):
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())

    with TestClient(app) as client:
        response = _post(client, _valid_payload(privacy_accepted=False))

    assert response.status_code == 422


def test_photo_permission_false_is_allowed(monkeypatch):
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())
    monkeypatch.setattr(
        registrations_repo, "create_registration", lambda tenant, camp, data: _fake_created_row()
    )

    with TestClient(app) as client:
        response = _post(client, _valid_payload(photo_permission=False))

    assert response.status_code == 201


# --------------------------------------------------------------------------
# Capacity
# --------------------------------------------------------------------------


def test_capacity_available_creates_registered(monkeypatch):
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())
    monkeypatch.setattr(
        registrations_repo,
        "create_registration",
        lambda tenant, camp, data: _fake_created_row(status="registered"),
    )

    with TestClient(app) as client:
        response = _post(client, _valid_payload())

    assert response.status_code == 201
    assert response.json()["status"] == "registered"


def test_capacity_full_creates_waitlist_with_201(monkeypatch):
    """
    Since CP-S406, a full camp no longer produces a 409 in the public
    flow — create_registration itself decides 'registered' vs 'waitlist'
    (see app/repositories/registrations.py); the router just returns
    whatever it got, still as 201. This test simulates the "full" case the
    same way the real repository would signal it: by returning a row with
    status='waitlist' rather than raising.
    """
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())
    monkeypatch.setattr(
        registrations_repo,
        "create_registration",
        lambda tenant, camp, data: _fake_created_row(status="waitlist"),
    )

    with TestClient(app) as client:
        response = _post(client, _valid_payload())

    assert response.status_code == 201
    body = response.json()
    assert body["status"] == "waitlist"
    assert body["payment_status"] == "open"


def test_repeated_requests_when_full_all_return_waitlist(monkeypatch):
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())
    monkeypatch.setattr(
        registrations_repo,
        "create_registration",
        lambda tenant, camp, data: _fake_created_row(status="waitlist"),
    )

    with TestClient(app) as client:
        responses = [_post(client, _valid_payload()) for _ in range(3)]

    assert all(r.status_code == 201 for r in responses)
    assert all(r.json()["status"] == "waitlist" for r in responses)


# --------------------------------------------------------------------------
# Security — no client-supplied organization_id/camp_id can influence anything
# --------------------------------------------------------------------------


def test_organization_id_in_body_is_rejected_by_schema(monkeypatch):
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())

    with TestClient(app) as client:
        response = _post(client, _valid_payload(organization_id=str(uuid4())))

    assert response.status_code == 422


def test_camp_id_in_body_is_rejected_by_schema(monkeypatch):
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())

    with TestClient(app) as client:
        response = _post(client, _valid_payload(camp_id=str(uuid4())))

    assert response.status_code == 422


def test_created_registration_uses_resolved_tenant_and_camp(monkeypatch):
    resolved_org_id = uuid4()
    _patch_org(monkeypatch, slug="academy-a")
    camp = _target(organization_id=resolved_org_id)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: camp)

    captured = {}

    def fake_create_registration(tenant, camp_arg, data):
        captured["tenant"] = tenant
        captured["camp"] = camp_arg
        return _fake_created_row()

    monkeypatch.setattr(registrations_repo, "create_registration", fake_create_registration)

    with TestClient(app) as client:
        _post(client, _valid_payload(), org_slug="academy-a")

    assert isinstance(captured["tenant"], TenantContext)
    assert captured["tenant"].slug == "academy-a"
    assert captured["camp"] is camp
    assert captured["camp"].organization_id == resolved_org_id


@pytest.mark.parametrize("field", ["parent_first_name", "parent_last_name", "emergency_contact_phone"])
@pytest.mark.parametrize("invalid", [None, "", "   ", "\t\n", "missing"])
def test_required_contact_fields_reject_missing_or_blank(monkeypatch, field, invalid):
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())

    def must_not_create(*args):
        pytest.fail("Invalid contact data must never reach persistence")

    monkeypatch.setattr(registrations_repo, "create_registration", must_not_create)
    payload = _valid_payload(**{field: invalid})
    if invalid == "missing":
        payload.pop(field)
    with TestClient(app) as client:
        response = _post(client, payload)
    assert response.status_code == 422
    assert any(error["loc"] == ["body", field] for error in response.json()["detail"])


def test_required_contact_fields_trim_before_persistence(monkeypatch):
    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())

    def create(tenant, camp, data):
        assert data.parent_first_name == "Alex"
        assert data.parent_last_name == "Beispiel"
        assert data.emergency_contact_phone == "+49 123456"
        return _fake_created_row()

    monkeypatch.setattr(registrations_repo, "create_registration", create)
    with TestClient(app) as client:
        response = _post(client, _valid_payload(
            parent_first_name=" Alex ", parent_last_name=" Beispiel ",
            emergency_contact_phone=" +49 123456 ",
        ))
    assert response.status_code == 201


# --------------------------------------------------------------------------
# Mail via BackgroundTasks
# --------------------------------------------------------------------------


def test_registration_201_even_with_slow_mail_provider(monkeypatch):
    """Mail läuft als BackgroundTask: 201 kommt zurück, auch wenn der Provider hängt."""
    from app.routers import registrations as registrations_router

    _patch_org(monkeypatch)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())
    monkeypatch.setattr(
        registrations_repo, "create_registration", lambda tenant, camp, data: _fake_created_row()
    )

    mail_called = []

    def slow_send(**kwargs):
        import time
        time.sleep(0.05)  # langsamer Provider
        mail_called.append(True)

    # Patch in dem Modul, das den Namen bindet (registrations_router importiert ihn by name)
    monkeypatch.setattr(registrations_router, "send_registration_notification", slow_send)

    with TestClient(app) as client:
        response = _post(client, _valid_payload())

    assert response.status_code == 201
    assert mail_called  # Mail wurde nach der Antwort als BackgroundTask versucht


# --------------------------------------------------------------------------
# L1 Selbstbucher: participant_mode
# --------------------------------------------------------------------------


_ADULT = "1995-03-14"


def _patch_org_mode(monkeypatch, mode):
    def row(slug):
        r = _org_row(slug)
        r["participant_mode"] = mode
        r["modules"] = ["camps", "trainings"]
        return r
    monkeypatch.setattr(organizations, "get_organization_by_slug", row)


def _capture(monkeypatch, *, training=False):
    seen, mails = [], []

    def create(tenant, camp, data):
        seen.append(data)
        return _fake_created_row()
    monkeypatch.setattr(registrations_repo, "create_training_registration" if training else "create_registration", create)
    monkeypatch.setattr("app.routers.registrations.send_registration_notification", lambda **kw: mails.append(kw))
    return seen, mails


def test_self_mode_overwrites_parent_names_with_participant_names(monkeypatch):
    _patch_org_mode(monkeypatch, "self")
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target(age_min=16, age_max=99))
    seen, mails = _capture(monkeypatch)
    payload = _valid_payload(parent_first_name="Fremd", parent_last_name="Person",
                             child_first_name="Erwin", child_last_name="Erwachsen", child_birth_date=_ADULT)
    with TestClient(app) as client:
        assert _post(client, payload).status_code == 201
    (data,) = seen
    assert (data.parent_first_name, data.parent_last_name) == ("Erwin", "Erwachsen")
    assert (data.child_first_name, data.child_last_name) == ("Erwin", "Erwachsen")
    assert data.parent_email == "max@example.com"  # contact data stays as sent
    assert (mails[0]["parent_first_name"], mails[0]["parent_last_name"]) == ("Erwin", "Erwachsen")


def test_guardian_mode_keeps_parent_names(monkeypatch):
    _patch_org_mode(monkeypatch, "guardian")
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())
    seen, _ = _capture(monkeypatch)
    with TestClient(app) as client:
        assert _post(client, _valid_payload()).status_code == 201
    assert (seen[0].parent_first_name, seen[0].parent_last_name) == ("Max", "Mustermann")


def test_self_mode_applies_to_training_bookings_too(monkeypatch):
    _patch_org_mode(monkeypatch, "self")
    session = _target(offer_id=uuid4(), starts_at=datetime.now(timezone.utc) + timedelta(days=3), age_min=16, age_max=99)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: session)
    seen, _ = _capture(monkeypatch, training=True)
    payload = _valid_payload(payment_method="bar", child_first_name="Erwin", child_last_name="Erwachsen",
                             child_birth_date=_ADULT)
    with TestClient(app) as client:
        r = _post(client, payload)
    assert r.status_code == 201, r.text
    assert (seen[0].parent_first_name, seen[0].parent_last_name) == ("Erwin", "Erwachsen")


def test_self_mode_does_not_accept_participant_mode_from_client(monkeypatch):
    """The mode comes from the organization only; a client field is a 422 (extra=forbid)."""
    _patch_org_mode(monkeypatch, "guardian")
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())
    seen, _ = _capture(monkeypatch)
    with TestClient(app) as client:
        assert _post(client, _valid_payload(participant_mode="self")).status_code == 422
    assert seen == []


@pytest.mark.parametrize("mode,expected", [
    ("guardian", "Für dieses Kind liegt für dieses Camp bereits eine Anmeldung vor."),
    ("self", "Für diese Person liegt für dieses Camp bereits eine Anmeldung vor."),
])
def test_duplicate_message_follows_participant_mode(monkeypatch, mode, expected):
    from app.repositories.registrations import DuplicateRegistrationError

    _patch_org_mode(monkeypatch, mode)
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target(age_min=6, age_max=99))

    def dup(tenant, camp, data):
        raise DuplicateRegistrationError("summer-1")
    monkeypatch.setattr(registrations_repo, "create_registration", dup)
    with TestClient(app) as client:
        r = _post(client, _valid_payload(child_birth_date=_ADULT if mode == "self" else "2017-05-10"))
    assert r.status_code == 409 and r.json()["detail"] == expected


def _years_ago(years: int, days: int = 0) -> str:
    from app.repositories.training import BERLIN
    today = datetime.now(BERLIN).date()
    try:
        d = today.replace(year=today.year - years)
    except ValueError:  # 29 Feb
        d = today.replace(year=today.year - years, day=28)
    return (d + timedelta(days=days)).isoformat()


@pytest.mark.parametrize("birth,expected", [
    (_years_ago(18, days=1), 422),   # turns 18 tomorrow: still a minor today
    (_years_ago(18), 201),           # 18th birthday today
    (_years_ago(30), 201),
])
def test_self_mode_requires_adult_on_booking_day(monkeypatch, birth, expected):
    """Review W1: self booking means the participant contracts and consents
    themselves, so only adults (18+ on the booking day, Berlin) may book."""
    _patch_org_mode(monkeypatch, "self")
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target(age_min=10, age_max=99))
    seen, _ = _capture(monkeypatch)
    with TestClient(app) as client:
        r = _post(client, _valid_payload(child_birth_date=birth))
    assert r.status_code == expected, r.text
    if expected == 422:
        assert r.json()["detail"]["code"] == "participant_minor"
        assert birth not in r.text  # no echo of the birth date
        assert seen == []


def test_guardian_mode_allows_minor_participants(monkeypatch):
    _patch_org_mode(monkeypatch, "guardian")
    monkeypatch.setattr(registrations_repo, "get_registration_target", lambda tenant, slug: _target())
    seen, _ = _capture(monkeypatch)
    with TestClient(app) as client:
        assert _post(client, _valid_payload()).status_code == 201
