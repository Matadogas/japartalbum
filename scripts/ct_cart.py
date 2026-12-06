"""Fill the japartalbum CardTrader cart with the cards "Buy these" picked for CardTrader.

The site cannot hold the CardTrader token, so it opens a GitHub issue with the card list
("Fill CardTrader cart"). The workflow .github/workflows/ct-cart.yml runs this script with the
token from the repo secrets, only for issues the repo owner opened. It never buys anything:
there is no call to /cart/purchase in this file.

For each CardTrader card (blueprint) it takes the cheapest copy sold through CardTrader Zero
that passes the same checks as the daily price pull (language, Near Mint or Slightly Played,
ungraded, no seller note against it), so every card ships in one CardTrader Zero box.

Request (the issue body), one field per line:
    lang: jp | en | it
    replace: yes | no          (yes = empty the cart first)
    cards: 255196:354026668 255197 ...   (CardTrader card id, then optionally the copy to add)
Env: BODY (the request), CARDTRADER_TOKEN. Writes data/ct_cart.md for the issue reply.
"""
import json, os, re, subprocess, sys, time

import cardtrader

API = cardtrader.API
OUT = cardtrader.DATA / "ct_cart.md"
CART_URL = "https://www.cardtrader.com/en/cart/edit"
MAX_CARDS = 600


def call(token, method, path, body=None):
    args = ["curl", "-s", "-m", "60", "-X", method, API + path, "-H", "Authorization: Bearer " + token,
            "-H", "Content-Type: application/json", "-H", "Accept: application/json"]
    if body is not None:
        args += ["-d", json.dumps(body)]
    for attempt in range(4):
        out = subprocess.run(args, capture_output=True, text=True).stdout
        time.sleep(cardtrader.GAP)
        try:
            return json.loads(out)
        except ValueError:
            time.sleep(3 * (attempt + 1))
    raise cardtrader.ApiError("no answer from %s %s" % (method, path))


def parse(body):
    f = dict(re.findall(r"^\s*(lang|replace|cards)\s*:\s*(.*?)\s*$", body or "", re.M | re.I))
    lang = {"jp": cardtrader.JAPANESE, "en": cardtrader.ENGLISH, "it": "it"}.get((f.get("lang") or "").lower())
    pairs = re.findall(r"(\d+)(?::(\d+))?", f.get("cards", ""))[:MAX_CARDS]
    ids = list(dict.fromkeys((int(b), int(p) if p else None) for b, p in pairs))
    if not lang or not ids:
        raise SystemExit("The request needs a lang line (jp, en or it) and a cards line.")
    return lang, (f.get("replace") or "yes").lower().startswith("y"), ids


def cheapest_zero(products, lang):
    ok = [p for p in products if cardtrader.why_dropped(p, lang) is None
          and (p.get("user") or {}).get("can_sell_via_hub")]
    return min(ok, key=lambda p: p["price"]["cents"]) if ok else None


def main():
    token = cardtrader.token()
    if not token:
        raise SystemExit("No CardTrader token.")
    lang, replace, ids = parse(os.environ.get("BODY", ""))
    removed = 0
    if replace:
        cart = call(token, "GET", "/cart")
        for s in cart.get("subcarts") or []:
            for item in s.get("cart_items") or []:
                pid = (item.get("product") or {}).get("id") or item.get("product_id")
                if pid:
                    call(token, "POST", "/cart/remove", {"product_id": pid, "quantity": item.get("quantity") or 1})
                    removed += 1
    added, missing, total = [], [], 0
    for bid, pid in ids:
        if pid:   # the copy the site picked this morning, if it is still for sale
            res = call(token, "POST", "/cart/add", {"product_id": pid, "quantity": 1, "via_cardtrader_zero": True})
            items = [i for s in res.get("subcarts") or [] for i in s.get("cart_items") or []
                     if (i.get("product") or {}).get("id") == pid]
            if items and not res.get("error_code"):
                cents = items[0].get("price_cents") or 0
                added.append((bid, cents, items[0].get("price_currency") or "USD"))
                total += cents
                continue
        try:
            r = call(token, "GET", "/marketplace/products?blueprint_id=%d" % bid)
        except cardtrader.ApiError:
            missing.append((bid, "CardTrader did not answer"))
            continue
        products = [p for v in (r.values() if isinstance(r, dict) else []) if isinstance(v, list) for p in v]
        p = cheapest_zero(products, lang)
        if not p:
            missing.append((bid, "no CardTrader Zero copy for sale now"))
            continue
        res = call(token, "POST", "/cart/add", {"product_id": p["id"], "quantity": 1, "via_cardtrader_zero": True})
        if res.get("error_code") or (res.get("errors") and not res.get("subcarts")):
            missing.append((bid, "CardTrader refused it (%s)" % str(res.get("error_code") or res.get("errors"))[:60]))
            continue
        added.append((bid, p["price"]["cents"], p["price"]["currency"]))
        total += p["price"]["cents"]
    cart = call(token, "GET", "/cart")
    cart_total = (cart.get("total") or {}).get("cents")
    cur = (cart.get("total") or {}).get("currency") or "USD"
    lines = ["Added %d of %d cards to the japartalbum CardTrader cart%s." % (
                 len(added), len(ids), " (the %d cards already in it were removed first)" % removed if removed else ""),
             "", "Cards: %.2f %s. Cart total before shipping: %s." % (
                 total / 100, cur, "%.2f %s" % (cart_total / 100, cur) if cart_total is not None else "not shown"),
             "", "Open the cart: %s (sign in with Google if CardTrader asks). CardTrader adds the Zero box shipping at checkout." % CART_URL]
    if missing:
        lines += ["", "Not added:"] + ["- https://www.cardtrader.com/en/cards/%d: %s" % m for m in missing[:60]]
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    try:
        main()
    except (cardtrader.ApiError, SystemExit) as e:
        cardtrader.DATA.mkdir(exist_ok=True)
        OUT.write_text("The cart was not filled: %s\n" % e)
        print("not filled:", e)
        sys.exit(1)
