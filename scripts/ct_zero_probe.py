"""Measure what a CardTrader Zero order to the US really costs.

Adds cheap Japanese CardTrader Zero copies to the japartalbum account's cart,
one at a time, reads the cart's own numbers (subtotal, CT Zero fee, shipping)
at a few sizes, then removes every item it added. It never buys anything:
there is no call to /cart/purchase anywhere in this file.

Writes data/ct_zero_costs.json. Token: env CARDTRADER_TOKEN or .secrets/cardtrader_token.
"""
import json, os, pathlib, subprocess, sys, time, datetime

ROOT = pathlib.Path(__file__).resolve().parent.parent
API = "https://api.cardtrader.com/api/v2"
CHECKPOINTS = [1, 2, 5, 10, 20, 40, 80, 120]
# Placeholder delivery address, only so the cart can price US shipping.
ADDRESS = {"name": "James", "street": "1 Main St", "zip": "07302", "city": "Jersey City",
           "state_or_province": "NJ", "country_code": "US"}


def token():
    t = os.environ.get("CARDTRADER_TOKEN") or ""
    f = ROOT / ".secrets" / "cardtrader_token"
    if not t and f.exists():
        t = f.read_text().strip()
    if not t:
        sys.exit("no token")
    return t


def call(method, path, body=None):
    args = ["curl", "-s", "-m", "60", "-X", method, API + path, "-H", "Authorization: Bearer " + TOKEN,
            "-H", "Content-Type: application/json", "-H", "Accept: application/json"]
    if body is not None:
        args += ["-d", json.dumps(body)]
    for attempt in range(4):
        out = subprocess.run(args, capture_output=True, text=True).stdout
        time.sleep(0.6)
        try:
            return json.loads(out)
        except ValueError:
            time.sleep(3 * (attempt + 1))
    raise SystemExit("CardTrader did not answer %s %s" % (method, path))


def money(m):
    return None if not m else round(m.get("cents", 0) / 100, 2)


def snapshot(cart):
    subs = []
    for s in cart.get("subcarts") or []:
        items = s.get("cart_items") or []
        subs.append({"zero": bool(s.get("via_cardtrader_zero")), "items": sum(i.get("quantity", 1) for i in items),
                     "subtotal": money(s.get("subtotal")), "ct_zero_fee": money(s.get("ct_zero_fee_amount")),
                     "safeguard_fee": money(s.get("safeguard_fee_amount")), "shipping": money(s.get("shipping_cost")),
                     "pay_fee_pct": money(s.get("payment_method_fee_percentage_amount")),
                     "pay_fee_fixed": money(s.get("payment_method_fee_fixed_amount")),
                     "currency": (s.get("subtotal") or {}).get("currency"),
                     "keys": sorted(s.keys())})
    return {"subcarts": subs, "cart_keys": sorted(cart.keys()),
            "total": money(cart.get("total")), "subtotal": money(cart.get("subtotal")),
            "ct_zero_fee": money(cart.get("ct_zero_fee_amount")), "shipping": money(cart.get("shipping_cost")),
            "safeguard_fee": money(cart.get("safeguard_fee_amount")),
            "pay_fee_pct": money(cart.get("payment_method_fee_percentage_amount")),
            "pay_fee_fixed": money(cart.get("payment_method_fee_fixed_amount")),
            "currency": (cart.get("total") or {}).get("currency")}


if __name__ == "__main__":
    TOKEN = token()
    cart = call("GET", "/cart")
    start = snapshot(cart)
    if any(s["items"] for s in start["subcarts"]):
        sys.exit("Cart is not empty; not touching it. %s" % json.dumps(start))
    raw = json.loads((ROOT / "data" / "raw_cardtrader.json").read_text())
    offers = sorted((z for e in raw["cards"].values() for z in (e.get("zero") or [])[:1]), key=lambda z: z["price_usd"])
    added, points, errors = [], [], []
    try:
        for z in offers:
            if len(added) >= CHECKPOINTS[-1]:
                break
            body = {"product_id": z["product_id"], "quantity": 1, "via_cardtrader_zero": True}
            if not added:
                body["shipping_address"] = ADDRESS
                body["billing_address"] = ADDRESS
            r = call("POST", "/cart/add", body)
            if r.get("error_code") or r.get("errors") and not r.get("subcarts"):
                errors.append({"product": z["product_id"], "resp": str(r)[:200]})
                continue
            added.append(z)
            if len(added) in CHECKPOINTS:
                snap = snapshot(r)
                snap["n"] = len(added)
                snap["cards_usd"] = round(sum(a["price_usd"] for a in added), 2)
                points.append(snap)
                print("n=%d cards $%.2f -> subtotal %s, zero fee %s, shipping %s, safeguard %s, total %s %s" % (
                      len(added), snap["cards_usd"], snap["subtotal"], snap["ct_zero_fee"], snap["shipping"],
                      snap["safeguard_fee"], snap["total"], snap["currency"]))
    finally:
        for z in added:
            call("POST", "/cart/remove", {"product_id": z["product_id"], "quantity": 1})
        end = snapshot(call("GET", "/cart"))
        print("cart after cleanup:", [(s["items"], s["subtotal"]) for s in end["subcarts"]] or "empty")
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    (ROOT / "data" / "ct_zero_costs.json").write_text(json.dumps(
        {"measured": stamp, "ship_to": "US", "points": points, "errors": errors[:10], "after_cleanup": end}, indent=1))
    print("saved data/ct_zero_costs.json with", len(points), "points;", len(errors), "add errors")
