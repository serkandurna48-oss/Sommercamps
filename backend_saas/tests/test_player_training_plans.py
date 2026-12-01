"""L2 Trainingsplan in der Akte (migration 20261201110000_player_training_plans.sql).

Real disposable local Postgres (REVIEW_POSTGRES_PORT); synthetic data only.
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from uuid import uuid4

import psycopg2
import pytest

from app.repositories import players
from .auth_helpers import org_admin_headers
from .test_player_records_api import BIRTH, _audit, _base, _pid, ctx  # noqa: F401
from .test_review_postgres import local_database, real_db  # noqa: F401

MIGRATION = Path(__file__).resolve().parents[2] / "supabase" / "migrations" / "20261201110000_player_training_plans.sql"
SECRET = "GEHEIM-Plan-0815"

DAYS = [
    {"name": "Tag A Oberkörper", "exercises": [
        {"name": "Bankdrücken", "sets": 4, "reps": "8-10", "load": "60 kg", "rest": "90 s", "note": "sauber"},
        {"name": "Klimmzüge", "sets": None, "reps": "max", "load": None, "rest": None, "note": None},
    ]},
    {"name": "Tag B Beine", "exercises": []},
]


def _plans(c, pid):
    return f"{_base(c)}/{pid}/training-plans"


def _create(c, pid, **over):
    body = {"title": "Kraftblock 1", "starts_on": "2027-01-04", "notes": "Ziel Kraft", "days": DAYS, **over}
    return c["client"].post(_plans(c, pid), headers=c["headers"], json=body)


def _count(c, org=None):
    with c["cursor"]() as cur:
        cur.execute("select count(*) as n from player_training_plans where organization_id=%s", (org or c["org"],))
        return cur.fetchone()["n"]


# ---------- migration / constraints ----------

def test_migration_is_idempotent(ctx):
    c = ctx
    pid = _pid(c)
    assert _create(c, pid).status_code == 201
    sql = MIGRATION.read_text(encoding="utf-8")
    for _ in range(2):
        with c["cursor"]() as cur:
            cur.execute(sql)
    assert _count(c) == 1


def test_table_is_backend_only(ctx):
    c = ctx
    with c["cursor"]() as cur:
        cur.execute("select relrowsecurity from pg_class where relname='player_training_plans'")
        assert cur.fetchone()["relrowsecurity"] is True
        cur.execute("select count(*) as n from pg_policies where tablename='player_training_plans'")
        assert cur.fetchone()["n"] == 0


@pytest.mark.parametrize("column,value", [
    ("title", "   "), ("title", "x" * 201), ("notes", "n" * 4001),
    ("days", json.dumps({"name": "kein Array"})), ("days", json.dumps("text")),
    ("days", json.dumps(["x" * 100] * 2001)),
])
def test_db_constraints_reject_bad_rows(ctx, column, value):
    c = ctx
    pid = _pid(c)
    row = {"title": "Plan", "notes": None, "days": "[]", column: value}
    with pytest.raises(psycopg2.errors.CheckViolation):
        with c["cursor"]() as cur:
            cur.execute("insert into player_training_plans (organization_id, player_id, title, notes, days) "
                        "values (%s,%s,%s,%s,%s::jsonb)", (c["org"], pid, row["title"], row["notes"], row["days"]))
    assert _count(c) == 0


def test_db_rejects_null_days_and_cross_tenant_player(ctx):
    c = ctx
    pid = _pid(c)
    with pytest.raises(psycopg2.errors.NotNullViolation):
        with c["cursor"]() as cur:
            cur.execute("insert into player_training_plans (organization_id, player_id, title, days) "
                        "values (%s,%s,'Plan',null)", (c["org"], pid))
    with pytest.raises(psycopg2.errors.ForeignKeyViolation):
        with c["cursor"]() as cur:  # player of org A, row claims org B
            cur.execute("insert into player_training_plans (organization_id, player_id, title) values (%s,%s,'Plan')",
                        (c["other"], pid))


def test_db_defaults_and_updated_at_trigger(ctx):
    c = ctx
    pid = _pid(c)
    with c["cursor"]() as cur:
        cur.execute("insert into player_training_plans (organization_id, player_id, title) values (%s,%s,'Plan') "
                    "returning days, starts_on, notes, created_at, updated_at", (c["org"], pid))
        row = cur.fetchone()
    assert (row["days"], row["starts_on"], row["notes"]) == ([], None, None)
    with c["cursor"]() as cur:
        cur.execute("update player_training_plans set title='Neu' where player_id=%s returning created_at, updated_at", (pid,))
        upd = cur.fetchone()
    assert upd["updated_at"] >= row["updated_at"]


# ---------- API: CRUD, shape, order, audit ----------

def test_create_returns_plan_out(ctx):
    c = ctx
    pid = _pid(c)
    r = _create(c, pid)
    assert r.status_code == 201, r.text
    p = r.json()
    assert set(p) == {"id", "player_id", "title", "starts_on", "notes", "days", "created_at", "updated_at"}
    assert (p["player_id"], p["title"], p["starts_on"], p["notes"]) == (pid, "Kraftblock 1", "2027-01-04", "Ziel Kraft")
    assert p["days"] == DAYS


def test_create_minimal_and_normalises_missing_exercise_fields(ctx):
    c = ctx
    pid = _pid(c)
    r = c["client"].post(_plans(c, pid), headers=c["headers"],
                         json={"title": "  Nur Titel  ", "days": [{"name": "Tag 1", "exercises": [{"name": "Plank"}]},
                                                                 {"name": "Tag 2"}]})
    assert r.status_code == 201, r.text
    p = r.json()
    assert (p["title"], p["starts_on"], p["notes"]) == ("Nur Titel", None, None)
    assert p["days"] == [
        {"name": "Tag 1", "exercises": [{"name": "Plank", "sets": None, "reps": None, "load": None, "rest": None,
                                         "note": None}]},
        {"name": "Tag 2", "exercises": []},
    ]
    r2 = c["client"].post(_plans(c, pid), headers=c["headers"], json={"title": "Leer"})
    assert r2.status_code == 201 and r2.json()["days"] == []


def test_detail_lists_plans_newest_first(ctx):
    c = ctx
    pid = _pid(c)
    ids = [_create(c, pid, title=t).json()["id"] for t in ("Erster", "Zweiter", "Dritter")]
    d = c["client"].get(f"{_base(c)}/{pid}", headers=c["headers"]).json()
    assert [p["title"] for p in d["training_plans"]] == ["Dritter", "Zweiter", "Erster"]
    assert [p["id"] for p in d["training_plans"]] == ids[::-1]
    assert d["training_plans"][0]["days"] == DAYS
    other = _pid(c, first="Max", last="Zweit")
    assert c["client"].get(f"{_base(c)}/{other}", headers=c["headers"]).json()["training_plans"] == []


def test_patch_updates_only_given_fields_and_delete(ctx):
    c = ctx
    pid = _pid(c)
    plan = _create(c, pid, title=SECRET, notes=SECRET + "-notiz").json()
    url = f"{_plans(c, pid)}/{plan['id']}"
    cl, h = c["client"], c["headers"]
    u = cl.patch(url, headers=h, json={"title": "Block 2", "starts_on": None})
    assert u.status_code == 200, u.text
    assert (u.json()["title"], u.json()["starts_on"], u.json()["notes"]) == ("Block 2", None, SECRET + "-notiz")
    assert u.json()["days"] == DAYS
    u2 = cl.patch(url, headers=h, json={"days": [{"name": "Neu", "exercises": [{"name": "Squat", "sets": 5}]}], "notes": None})
    assert u2.status_code == 200 and u2.json()["notes"] is None
    assert u2.json()["days"][0]["exercises"][0]["sets"] == 5 and u2.json()["title"] == "Block 2"
    assert cl.patch(url, headers=h, json={}).json()["title"] == "Block 2"
    assert cl.delete(url, headers=h).status_code == 204
    assert cl.delete(url, headers=h).status_code == 404
    assert cl.patch(url, headers=h, json={"title": "x"}).status_code == 404
    log = _audit(c)
    assert [e["action"] for e in log] == ["player_training_plan.created", "player_training_plan.updated",
                                          "player_training_plan.updated", "player_training_plan.updated",
                                          "player_training_plan.deleted"]
    assert all(e["target_type"] == "player_training_plan" and e["target_id"] == plan["id"] for e in log)
    assert all(set(e["metadata"]) <= {"player_id"} for e in log)
    dump = str(log)
    assert SECRET not in dump and "Bankdr" not in dump and "Squat" not in dump and "Lena" not in dump


# ---------- validation (422, field name only, never the value) ----------

def _ex(**over):
    return {"name": "Übung", **over}


def _day(*exercises, **over):
    return {"name": "Tag", "exercises": list(exercises), **over}


@pytest.mark.parametrize("payload,field", [
    ({"title": None}, "title"), ({"title": "   "}, "title"), ({"title": SECRET * 20}, "title"), ({"title": 5}, "title"),
    ({"notes": SECRET * 300}, "notes"), ({"notes": ["x"]}, "notes"),
    ({"starts_on": "04.01.2027"}, "starts_on"), ({"starts_on": "2027-02-30"}, "starts_on"),
    ({"days": None}, "days"), ({"days": {"name": SECRET}}, "days"), ({"days": SECRET}, "days"),
    ({"days": [_day()] * 15}, "days"),
    ({"days": [SECRET]}, "days"),
    ({"days": [{"exercises": []}]}, "days"),
    ({"days": [_day(name="  ")]}, "days"),
    ({"days": [_day(name=SECRET * 10)]}, "days"),
    ({"days": [_day(name=7)]}, "days"),
    ({"days": [_day(geheim=SECRET)]}, "days"),
    ({"days": [_day(exercises=SECRET)]}, "days"),
    ({"days": [_day(*[_ex()] * 31)]}, "days"),
    ({"days": [_day(SECRET)]}, "days"),
    ({"days": [_day(_ex(name=""))]}, "days"),
    ({"days": [_day(_ex(name=SECRET * 10))]}, "days"),
    ({"days": [_day({"sets": 3})]}, "days"),
    ({"days": [_day(_ex(sets=0))]}, "days"), ({"days": [_day(_ex(sets=21))]}, "days"),
    ({"days": [_day(_ex(sets="3"))]}, "days"), ({"days": [_day(_ex(sets=True))]}, "days"),
    ({"days": [_day(_ex(sets=2.5))]}, "days"),
    ({"days": [_day(_ex(reps=SECRET * 3))]}, "days"), ({"days": [_day(_ex(load=SECRET * 3))]}, "days"),
    ({"days": [_day(_ex(rest=SECRET * 3))]}, "days"), ({"days": [_day(_ex(note=SECRET * 30))]}, "days"),
    ({"days": [_day(_ex(reps=10))]}, "days"),
    ({"days": [_day(_ex(geheim=SECRET))]}, "days"),
    ({"days": [_day(_ex(note="a\u0000b"))]}, "days"),
    ({"unbekannt": SECRET}, "unbekannt"),
])
def test_validation_errors_name_the_field_never_the_value(ctx, payload, field):
    c = ctx
    pid = _pid(c)
    r = _create(c, pid, **payload)
    assert r.status_code == 422, r.text
    detail = r.json()["detail"]
    assert detail["code"] == "validation_error" and detail["field"] == field
    assert set(detail) == {"code", "field", "reason"}
    assert SECRET not in r.text and "\\u0000" not in r.text and "GEHEIM" not in r.text
    assert _count(c) == 0


def test_missing_title_on_create_is_422(ctx):
    c = ctx
    pid = _pid(c)
    r = c["client"].post(_plans(c, pid), headers=c["headers"], json={"days": []})
    assert r.status_code == 422 and r.json()["detail"]["field"] == "title"


def test_oversized_days_is_422_not_500(ctx):
    """Within the per-field limits the JSON can still exceed the DB size check: the API
    must answer 422 (field days) before the database does."""
    c = ctx
    big = "€" * 300  # 3 bytes per char in UTF-8
    ex = {"name": "€" * 120, "sets": 20, "reps": "€" * 30, "load": "€" * 30, "rest": "€" * 30, "note": big}
    days = [{"name": "€" * 80, "exercises": [ex] * 30}] * 14
    pid = _pid(c)
    r = _create(c, pid, days=days)
    assert r.status_code == 422 and r.json()["detail"]["field"] == "days"
    assert "€€€" not in r.text and _count(c) == 0


def test_max_limits_are_accepted(ctx):
    c = ctx
    ex = {"name": "e" * 120, "sets": 20, "reps": "r" * 30, "load": "l" * 30, "rest": "p" * 30, "note": "n" * 300}
    days = [{"name": "d" * 80, "exercises": [ex] * 30}] + [{"name": "x", "exercises": []}] * 13
    pid = _pid(c)
    r = _create(c, pid, title="t" * 200, notes="n" * 4000, days=days)
    assert r.status_code == 201, r.text[:200]
    assert len(r.json()["days"]) == 14 and len(r.json()["days"][0]["exercises"]) == 30


def test_patch_validation_keeps_plan_unchanged(ctx):
    c = ctx
    pid = _pid(c)
    plan = _create(c, pid).json()
    url = f"{_plans(c, pid)}/{plan['id']}"
    for bad, field in (({"title": ""}, "title"), ({"title": None}, "title"), ({"days": [_day(_ex(sets=99))]}, "days"),
                       ({"starts_on": "morgen"}, "starts_on"), ({"player_id": str(uuid4())}, "player_id")):
        r = c["client"].patch(url, headers=c["headers"], json=bad)
        assert r.status_code == 422 and r.json()["detail"]["field"] == field, bad
    stored = players.get_training_plan(c["org"], pid, plan["id"])
    assert stored["title"] == "Kraftblock 1" and stored["days"] == DAYS


def test_malformed_body_is_422_without_echo(ctx):
    c = ctx
    pid = _pid(c)
    r = c["client"].post(_plans(c, pid), headers=c["headers"], content=b'{"title": "' + SECRET.encode() + b'"')
    assert r.status_code == 422 and SECRET not in r.text
    r = c["client"].post(_plans(c, pid), headers=c["headers"], json=[SECRET])
    assert r.status_code == 422 and SECRET not in r.text


# ---------- tenancy / access / module ----------

def test_foreign_organization_ids_are_404(ctx):
    c = ctx
    foreign = _pid(c, org=c["other"], first="Bea", last="Fremd")
    fplan = players.create_training_plan(c["other"], foreign, title="fremd")
    cl, h = c["client"], c["headers"]
    assert _create(c, foreign).status_code == 404
    url = f"{_plans(c, foreign)}/{fplan['id']}"
    assert cl.patch(url, headers=h, json={"title": "gekapert"}).status_code == 404
    assert cl.delete(url, headers=h).status_code == 404
    own = _pid(c)  # own player, foreign plan id
    assert cl.patch(f"{_plans(c, own)}/{fplan['id']}", headers=h, json={"title": "x"}).status_code == 404
    assert cl.delete(f"{_plans(c, own)}/{fplan['id']}", headers=h).status_code == 404
    assert players.get_training_plan(c["other"], foreign, fplan["id"])["title"] == "fremd"
    assert _count(c) == 0


def test_plan_of_other_player_in_same_org_is_404(ctx):
    c = ctx
    p1, p2 = _pid(c), _pid(c, first="Max", last="Zweit")
    plan = _create(c, p1).json()
    cl, h = c["client"], c["headers"]
    assert cl.patch(f"{_plans(c, p2)}/{plan['id']}", headers=h, json={"title": "x"}).status_code == 404
    assert cl.delete(f"{_plans(c, p2)}/{plan['id']}", headers=h).status_code == 404
    assert _create(c, str(uuid4())).status_code == 404


def test_admin_of_other_org_is_forbidden(ctx):
    c = ctx
    pid = _pid(c)
    plan = _create(c, pid).json()
    h = org_admin_headers(str(c["other"]))
    cl = c["client"]
    assert cl.post(_plans(c, pid), headers=h, json={"title": "x"}).status_code == 403
    assert cl.patch(f"{_plans(c, pid)}/{plan['id']}", headers=h, json={"title": "x"}).status_code == 403
    assert cl.delete(f"{_plans(c, pid)}/{plan['id']}", headers=h).status_code == 403
    assert _count(c) == 1


def test_players_module_off_is_403(ctx):
    c = ctx
    pid = _pid(c)
    plan = _create(c, pid).json()
    with c["cursor"]() as cur:
        cur.execute("update organizations set modules='{camps,trainings,members}' where id=%s", (c["org"],))
    cl, h = c["client"], c["headers"]
    for r in (cl.post(_plans(c, pid), headers=h, json={"title": "x"}),
              cl.patch(f"{_plans(c, pid)}/{plan['id']}", headers=h, json={"title": "x"}),
              cl.delete(f"{_plans(c, pid)}/{plan['id']}", headers=h),
              cl.get(f"{_base(c)}/{pid}", headers=h)):
        assert r.status_code == 403
        assert r.json()["detail"] == {"code": "module_disabled", "module": "players"}
    assert _count(c) == 1


# ---------- delete_player removes plans ----------

def test_delete_player_removes_training_plans(ctx):
    c = ctx
    pid = _pid(c)
    _create(c, pid)
    _create(c, pid, title="Zweiter")
    keep = _pid(c, first="Max", last="Bleibt")
    _create(c, keep)
    foreign = _pid(c, org=c["other"], first="Bea", last="Fremd")
    players.create_training_plan(c["other"], foreign, title="fremd")
    counts = players.delete_player(c["org"], pid)
    assert counts["training_plans"] == 2
    assert _count(c) == 1 and _count(c, c["other"]) == 1
    assert players.list_training_plans(c["org"], keep)[0]["player_id"] == __import__("uuid").UUID(keep)


def test_delete_player_via_api_reports_plan_count_in_audit(ctx):
    c = ctx
    pid = _pid(c)
    _create(c, pid)
    assert c["client"].delete(f"{_base(c)}/{pid}", headers=c["headers"]).status_code == 204
    (entry,) = [e for e in _audit(c) if e["action"] == "player.deleted"]
    assert entry["metadata"]["training_plans"] == 1
    assert _count(c) == 0


# ---------- repository directly ----------

def test_repository_rejects_unknown_fields_and_validates_dates(ctx):
    c = ctx
    pid = _pid(c)
    with pytest.raises(players.PlayerValidationError) as exc:
        players.create_training_plan(c["org"], pid, title="x", organization_id=c["other"])
    assert exc.value.field == "organization_id"
    with pytest.raises(players.PlayerValidationError) as exc:
        players.create_training_plan(c["org"], pid, title="x", starts_on="2027-01-01")
    assert exc.value.field == "starts_on"
    plan = players.create_training_plan(c["org"], pid, title="x", starts_on=date(2027, 1, 1))
    assert plan["starts_on"] == date(2027, 1, 1)
    with pytest.raises(players.PlayerNotFoundError):
        players.create_training_plan(c["org"], uuid4(), title="x")


# ---------- registration delete: player with a training plan is kept ----------

def test_registration_delete_keeps_player_that_has_a_training_plan(real_db):
    from app.repositories import registrations as registrations_repo
    from .test_admin_registration_delete import _book

    cursor, tenant, camp = real_db
    reg = _book(tenant, camp)
    with cursor() as cur:
        cur.execute("select player_id from camp_registrations where registration_token = %s", (reg["registration_token"],))
        player_id = cur.fetchone()["player_id"]
    players.create_training_plan(tenant.organization_id, player_id, title="Plan")
    result = registrations_repo.delete_registration_and_promote_next(tenant, camp.id, reg["registration_token"])
    assert (result["player_removed"], result["player_kept"]) == (False, True)
    assert len(players.list_training_plans(tenant.organization_id, player_id)) == 1


# ---------- review W2: lone surrogates are 422, never 500 ----------

@pytest.mark.parametrize("path,raw,field", [
    ("plan", '{"title": "ok \\ud800", "days": []}', "title"),
    ("plan", '{"title": "ok", "notes": "x \\udfff"}', "notes"),
    ("plan", '{"title": "ok", "days": [{"name": "Tag \\ud800", "exercises": []}]}', "days"),
    ("plan", '{"title": "ok", "days": [{"name": "A", "exercises": [{"name": "Bank \\ud83d"}]}]}', "days"),
    ("goal", '{"title": "Ziel \\ud800", "area": "athletik"}', "title"),
    ("note", '{"note_date": "2027-01-04", "body": "Text \\ud800"}', "body"),
])
def test_lone_surrogates_are_422_with_field_only(ctx, path, raw, field):
    c = ctx
    pid = _pid(c)
    url = _plans(c, pid) if path == "plan" else f"{_base(c)}/{pid}/{path}s"
    r = c["client"].post(url, headers={**c["headers"], "content-type": "application/json"}, content=raw.encode("ascii"))
    assert r.status_code == 422, r.text
    assert r.json()["detail"] == {"code": "validation_error", "field": field, "reason": "invalid characters"}
