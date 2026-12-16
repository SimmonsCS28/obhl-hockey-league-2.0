"""Exercise the localhost demo only, with its two generated users. Leaves synthetic receipts."""
import json
import os
import urllib.error
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor


def call(path, token=None, body=None, expected=200):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(
        "http://127.0.0.1:18400/api/v1/" + path, headers=headers,
        data=None if body is None else json.dumps(body).encode(),
    )
    try:
        response = urllib.request.urlopen(req, timeout=10)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        if response.status != expected:
            raise AssertionError((path, expected, response.status))
        return json.load(response) if expected == 200 else None


def login(name):
    return call("auth/login", body={"usernameOrEmail": name,
                "password": os.environ["MERCH_DEMO_PASSWORD"]})["token"]


if __name__ == "__main__":
    member, admin = login("skater"), login("counter")
    orders, queue = "merch/orders", "merch/queue"
    call(orders, expected=401)
    call(queue, member, expected=403)
    cart = {"attempt": str(uuid.uuid4()), "userId": -1, "totalCents": 1,
            "items": [{"sku": "tee-M", "quantity": 2, "unitCents": 1}]}
    with ThreadPoolExecutor(max_workers=4) as pool:
        receipts = list(pool.map(lambda _: call(orders, member, cart), range(4)))
    assert len({r["id"] for r in receipts}) == 1
    receipt = receipts[0]
    assert receipt["totalCents"] == 4400 and receipt["fulfillment"] == "QUEUED"
    assert sum(r["id"] == receipt["id"] for r in call(orders, member)) == 1
    assert not any(r["id"] == receipt["id"] for r in call(orders, admin))
    call(orders, member, dict(cart, simulateDecline=True), 409)
    call(orders, member, dict(cart, items=[{"sku": "bogus", "quantity": 1}]), 400)
    call(orders, member, dict(cart, items=[{"sku": "tee-2XL", "quantity": 1}]), 400)
    cancel = orders + "/" + receipt["id"] + "/cancel"
    advance = queue + "/" + receipt["id"] + "/"
    call(cancel, admin, {}, 404)
    call(advance + "READY", member, {}, 403)
    call(advance + "COLLECT", admin, {}, 409)
    assert call(cancel, member, {})["payment"] == "MOCK_VOID"
    call(advance + "READY", admin, {}, 409)
    assert call(orders, member, cart)["status"] == "CANCELLED"
    print("PASS auth, owner isolation, server prices, four concurrent retries, conflicts, cancellation and stale pickup")
