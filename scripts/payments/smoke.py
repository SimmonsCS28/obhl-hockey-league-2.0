"""Exercise the real local gateway against a fresh, synthetic Compose database. No third-party calls."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import base64
import hashlib
import hmac
import json
import time
import urllib.error
import urllib.request
import uuid

BASE = "http://127.0.0.1:18300/api/v1/"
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
        assert response.status == status, (path, status, response.status, raw[:250])
        return json.loads(raw) if raw and status < 300 else None


def login(name):
    return call("auth/login", data={"usernameOrEmail": name, "password": "PracticeOnly42!"})["token"]


def start(offer, key=None, status=200, **extra):
    return call("payments", token, {"offer": offer, **extra}, status, **{"Idempotency-Key": key or str(uuid.uuid4())})


def send(event, status=204, age=0, tamper=False):
    raw = json.dumps(event).encode()
    timestamp = str(int(time.time()) - age)
    signature = hmac.new(keys["PAYMENTS_SIGNING_SECRET"].encode(), timestamp.encode() + b"." + raw,
                         hashlib.sha256).hexdigest()
    call("payments/webhook", data=raw + (b" " if tamper else b""), status=status,
         **{"Stripe-Signature": f"t={timestamp},v1={signature}"})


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
print("PASS independent HMAC, freshness, raw bytes, mode, amount, currency, session, replay and ordering")
for outcome in ("failed", "expired"):
    fee = start("ice")
    result = call("payments/" + fee["id"] + "/simulate/" + outcome, token, {})
    assert result["state"] == outcome and result["registration"] is None
fee = start("ice")
path = "payments/" + fee["id"]
assert call(path + "/simulate/paid?dropDelivery=true", token, {})["state"] == "pending"
for _ in range(2):
    result = call(path + "/reconcile", token, {})
    assert result["state"] == "paid" and result["registration"] is None
assert len(call("payments", token)["attempts"]) == 5
print("PASS failed and expired retries, separate fee state, missing callback and repeat reconciliation")
