"""Exercise the real local gateway against a fresh, synthetic Compose database. No third-party calls."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import base64
import hashlib
import hmac
import json
import os
import re
import subprocess
import time
import urllib.error
import urllib.request
import uuid

BASE = "http://127.0.0.1:18300/api/v1/"
ci_project = os.environ.get("PAYMENTS_CI_PROJECT")
if ci_project:
    if not re.fullmatch(r"obhl-pay-ci-[0-9a-f]{32}", ci_project) or ci_project != os.environ.get("COMPOSE_PROJECT_NAME"):
        raise SystemExit("Unexpected payment CI project")
    compose = ["docker", "compose", "-p", ci_project, "--env-file", "/dev/null"]
    keys = os.environ
else:
    compose = ["docker", "compose", "--env-file", "scripts/payments/.env"]
    keys = dict(line.split("=", 1) for line in Path(__file__).with_name(".env").read_text().splitlines()
                if "=" in line and not line.startswith("#"))


def call(path, token=None, data=None, status=200, **headers):
    if token:
        headers["Authorization"] = "Bearer " + token
    if data is not None and not isinstance(data, bytes):
        data = json.dumps(data).encode()
    req = urllib.request.Request(BASE + path, data, {"Content-Type": "application/json", **headers})
    try:
        response = urllib.request.urlopen(req, timeout=15)
    except urllib.error.HTTPError as exc:
        response = exc
    with response:
        raw = response.read()
        assert response.status == status, (path, status, response.status)
        return json.loads(raw) if raw and status < 300 else None


def login(name):
    return call("auth/login", data={"usernameOrEmail": name, "password": keys["PAYMENTS_DEMO_PASSWORD"]})["token"]


def start(offer, key=None, status=200, **extra):
    return call("payments", token, {"offer": offer, **extra}, status, **{"Idempotency-Key": key or str(uuid.uuid4())})


def send(event, status=204, age=0, tamper=False):
    raw = json.dumps(event).encode()
    timestamp = str(int(time.time()) - age)
    signature = hmac.new(keys["PAYMENTS_SIGNING_SECRET"].encode(), timestamp.encode() + b"." + raw,
                         hashlib.sha256).hexdigest()
    call("payments/webhook", data=raw + (b" " if tamper else b""), status=status,
         **{"Stripe-Signature": f"t={timestamp},v1={signature}"})


def fixture_sql(attempt_id, statement):
    # Only operate on the exact disposable mock reservation created by this smoke run.
    # Passing SQL on stdin keeps the Compose environment and credentials out of diagnostics.
    root = Path(__file__).resolve().parents[2]
    sql = f"""
        BEGIN;
        DO $$ BEGIN
            IF current_database() <> 'obhl_payments_demo'
               OR NOT EXISTS (SELECT 1 FROM payment_demo.provider WHERE identity='mock')
               OR NOT EXISTS (SELECT 1 FROM payment_demo.attempts
                               WHERE id='{uuid.UUID(attempt_id)}' AND ((offer='ice' AND state='pending')
                                   OR (offer='winter' AND state IN ('pending','paid'))))
            THEN RAISE EXCEPTION 'Expected the fresh mock payment fixture'; END IF;
        END $$;
        {statement}
        COMMIT;
    """
    subprocess.run([*compose,
                    "-f", "docker-compose.payments.yml", "exec", "-T", "postgres", "psql", "-X", "-q",
                    "-v", "ON_ERROR_STOP=1", "-U", "practice", "-d", "obhl_payments_demo"],
                   cwd=root, input=sql, text=True, check=True)


def reject_replacement(attempt):
    fixture_sql(attempt["id"], """
        UPDATE payment_demo.offers SET kind='fee' WHERE code='winter';
        INSERT INTO payment_demo.offers(code,season_id,label,kind,cents)
            SELECT 'replacement',season_id,label,'registration',cents FROM payment_demo.offers WHERE code='winter';
        DO $$ BEGIN
            INSERT INTO payment_demo.attempts(id,user_id,offer,season_id,label,cents,currency,request_key,state,registration)
                SELECT gen_random_uuid(),user_id,'replacement',season_id,label,cents,currency,gen_random_uuid(),'pending','awaiting_payment'
                FROM payment_demo.attempts WHERE offer='winter' AND state IN ('paid','pending');
            RAISE EXCEPTION 'Expected a uniqueness violation';
        EXCEPTION WHEN unique_violation THEN
            IF SQLERRM NOT LIKE '%one_active_registration%' THEN RAISE; END IF;
        END $$;
    """)
    try:
        start("replacement", status=409)
        account = call("payments", token)
        assert {offer["code"] for offer in account["offers"]} == {"ice"}
        assert any(row["id"] == attempt["id"] for row in account["attempts"])
        other_account = call("payments", other)
        if not any(row["registration"] in ("awaiting_payment", "confirmed") for row in other_account["attempts"]):
            assert "replacement" in {offer["code"] for offer in other_account["offers"]}
    finally:
        fixture_sql(attempt["id"], """
            DELETE FROM payment_demo.offers WHERE code='replacement';
            UPDATE payment_demo.offers SET kind='registration' WHERE code='winter';
        """)


def b64(value):
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode()


call("payments", status=401)
token, other = login("teammate"), login("skater")
# Emulate a stale valid login after a username is reassigned. Both identity fields must match.
header, body, _ = token.split(".")
claims = json.loads(base64.urlsafe_b64decode(body + "==="))
claims["username"] = "skater"
unsigned = header + "." + b64(json.dumps(claims).encode())
forged = unsigned + "." + b64(hmac.new(keys["JWT_SECRET"].encode(), unsigned.encode(), hashlib.sha256).digest())
call("payments", forged, status=403)
account = call("payments", token)
assert not account["attempts"], "Run against a fresh disposable fixture"
assert {o["code"] for o in account["offers"]} == {"winter", "ice"}
assert all(o["league"] == "C" for o in account["offers"])
start("winter", status=400, cents=1, userId=1)
start("closed", status=400)
start("winter-d", status=400)  # valid offer, wrong league
call("payments", token, {"offer": "winter"}, 400)
cancelled = start("winter")
assert call("payments/" + cancelled["id"] + "/simulate/expired", token, {})["registration"] == "cancelled"
key = str(uuid.uuid4())
with ThreadPoolExecutor(5) as pool:
    attempts = list(pool.map(lambda _: start("winter", key), range(5)))
a = attempts[0]
assert all(x["id"] == a["id"] for x in attempts)
assert a["cents"] == 22500 and a["registration"] == "awaiting_payment"
reject_replacement(a)
start("ice", key, 409)
start("winter", status=409)
path = "payments/" + a["id"]
call(path + "/simulate/paid", other, {}, 404)
call(path + "/reconcile", other, {}, 404)
assert all(row["id"] != a["id"] for row in call("payments", other)["attempts"])
print("PASS login, immutable account ownership, league denial, cancellation, catalog pricing, concurrent retries and duplicate prevention")
obj = dict(id=a["session"], object="checkout.session", mode="payment", client_reference_id=a["id"],
           amount_total=22500, currency="usd", payment_status="unpaid")
event = dict(id="evt_pending", livemode=False, type="checkout.session.completed", data={"object": obj})
send(event, 400, tamper=True)
send(event, 400, age=301)
send(event | {"livemode": True}, 400)
send(event | {"type": "checkout.session.async_payment_succeeded"}, 400)
send(event)
send(event)
assert call("payments", token)["attempts"][0]["state"] == "pending"
assert call(path + "/simulate/paid?dropDelivery=true", token, {})["state"] == "pending"
paid = event | {"type": "checkout.session.async_payment_succeeded",
                "data": {"object": obj | {"payment_status": "paid"}}}
send(paid, 409)  # same event ID, changed payload
paid["id"] = "evt_paid"
for change in ({"currency": "eur"}, {"amount_total": 1}, {"id": "cs_test_wrong"}):
    send(paid | {"data": {"object": paid["data"]["object"] | change}}, 409)
send(paid)
send(paid)
send(event)  # harmless late redelivery of previously accepted unpaid event
send(event | {"id": "evt_stale"}, 409)
assert start("winter", key)["registration"] == "confirmed"
call(path + "/simulate/failed", token, {}, 409)
start("winter", status=409)
reject_replacement(a)
print("PASS replacement registration blocked while pending and paid, including direct database writes")
print("PASS independent HMAC, freshness, raw bytes, mode, amount, currency, session, replay and ordering")
for outcome in ("failed", "expired"):
    fee = start("ice")
    if outcome == "failed":
        fixture_sql(fee["id"], "UPDATE payment_demo.offers SET available=false WHERE code='ice';")
        try:
            call("payments/" + fee["id"] + "/simulate/paid", token, {}, 403)
        finally:
            fixture_sql(fee["id"], "UPDATE payment_demo.offers SET available=true WHERE code='ice';")
    result = call("payments/" + fee["id"] + "/simulate/" + outcome, token, {})
    assert result["state"] == outcome and result["registration"] is None
fee = start("ice")
path = "payments/" + fee["id"]
# Reproduce a crash after the mock provider committed but before its ID was attached.
fixture_sql(fee["id"], f"UPDATE payment_demo.attempts SET session_id=NULL WHERE id='{uuid.UUID(fee['id'])}';")
resumed = call(path + "/simulate/paid?dropDelivery=true", token, {})
assert resumed["state"] == "pending" and resumed["session"] == fee["session"]
for _ in range(2):
    result = call(path + "/reconcile", token, {})
    assert result["state"] == "paid" and result["registration"] is None
assert len(call("payments", token)["attempts"]) == 5
print("PASS paused offer denial, interrupted attachment recovery, failed and expired retries, separate fee state, missing callback and repeat reconciliation")
