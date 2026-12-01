"""L1 Selbstbucher: mail texts per participant_mode ('guardian' default, 'self' without "Kind"/"Eltern")."""

from __future__ import annotations

from datetime import date, timedelta

import pytest

from app import reminders
from app.notifications import sending
from app.notifications.templates import (
    build_parent_cancel_incomplete_mail,
    build_parent_cancelled_mail,
    build_parent_self_cancel_mail,
    build_reminder_mail,
)
from .test_reminders import Delivering, START, TODAY, _camp, _reg, env  # noqa: F401
from .test_review_postgres import local_database, real_db  # noqa: F401
from app.notifications.mail import reset_provider_for_testing

_KIND_WORDS = ("Kind", "Eltern")


def _reminder(**kw):
    return build_reminder_mail(
        org_name="Studio", org_email="s@example.com", org_phone=None, camp_title="Kurs",
        camp_start=date(2027, 7, 5), camp_end=date(2027, 7, 9), location=None, care_info=None,
        parent_email="p@example.com", booking_url=None, **kw,
    )


def _text(msg):
    return msg.subject + msg.html_content


def test_reminder_guardian_is_default_and_unchanged():
    assert "Wir freuen uns auf Sie und Ihr Kind." in _reminder().html_content
    assert _text(_reminder()) == _text(_reminder(participant_mode="guardian"))


def test_reminder_self_has_no_child_wording():
    msg = _reminder(participant_mode="self")
    assert "Wir freuen uns auf Sie." in msg.html_content
    assert not any(w in _text(msg) for w in _KIND_WORDS)


def _self_cancel(**kw):
    return build_parent_self_cancel_mail(org_name="Studio", org_email="s@example.com", org_phone=None,
                                         camp_title="Kurs", parent_email="p@example.com", **kw)


@pytest.mark.parametrize("refund", [None, "10,00 €"])
def test_self_cancel_mail_per_mode(refund):
    guardian = _self_cancel(refund_text=refund)
    assert _text(guardian) == _text(_self_cancel(refund_text=refund, participant_mode="guardian"))
    msg = _self_cancel(refund_text=refund, participant_mode="self")
    assert not any(w in _text(msg) for w in _KIND_WORDS)
    if refund is None:
        assert "Sie haben Ihr Kind" in guardian.html_content
        assert "Sie haben sich für <strong>Kurs</strong> von der Warteliste abgemeldet." in msg.html_content


def _club(**kw):
    return build_parent_cancelled_mail(org_name="Studio", camp_title="Kurs", admin_url=None,
                                       to_email="a@example.com", **kw)


@pytest.mark.parametrize("refund", [None, "10,00 €"])
def test_club_mail_after_self_cancel_per_mode(refund):
    guardian = _club(refund_text=refund)
    assert _text(guardian) == _text(_club(refund_text=refund, participant_mode="guardian"))
    assert "Eltern" in _text(guardian)
    msg = _club(refund_text=refund, participant_mode="self")
    assert not any(w in _text(msg) for w in _KIND_WORDS)
    assert "Kurs" in msg.subject


def test_club_mail_cancel_incomplete_per_mode():
    kw = dict(org_name="Studio", camp_title="Kurs", admin_url=None, to_email="a@example.com")
    guardian = build_parent_cancel_incomplete_mail(**kw)
    assert _text(guardian) == _text(build_parent_cancel_incomplete_mail(**kw, participant_mode="guardian"))
    msg = build_parent_cancel_incomplete_mail(**kw, participant_mode="self")
    assert not any(w in _text(msg) for w in _KIND_WORDS)


def test_unknown_mode_falls_back_to_guardian_text():
    assert _text(_reminder(participant_mode="kaputt")) == _text(_reminder())


# ---------- wiring: the caller passes the organization's mode ----------

def _set_mode(env, mode):
    with env.cursor() as cur:
        cur.execute("update organizations set participant_mode=%s where id=%s", (mode, env.org))


@pytest.mark.parametrize("mode,expected", [("guardian", "Ihr Kind"), ("self", "Wir freuen uns auf Sie.")])
def test_reminder_job_uses_the_organization_mode(env, mode, expected):
    _set_mode(env, mode)
    camp = _camp(env)
    _reg(env, camp)
    assert reminders.send_due_reminders(TODAY)["sent"] == 1
    (mail,) = env.mail.sent
    assert expected in mail.html_content


def test_mail_context_contains_participant_mode(env):
    _set_mode(env, "self")
    camp = _camp(env)
    assert sending._fetch_mail_context(env.org, camp)["participant_mode"] == "self"


@pytest.mark.parametrize("mode", ["guardian", "self"])
def test_self_cancel_and_club_mails_use_the_organization_mode(env, mode):
    _set_mode(env, mode)
    camp = _camp(env)
    token = _reg(env, camp, status="waitlist")
    sending.send_parent_self_cancel_confirmation(token, env.org)
    sending.send_parent_cancelled_notification(token, env.org)
    texts = [_text(m) for m in env.mail.sent]
    assert len(texts) == 2
    if mode == "self":
        assert not any(w in t for t in texts for w in _KIND_WORDS)
    else:
        assert any("Kind" in t for t in texts)
