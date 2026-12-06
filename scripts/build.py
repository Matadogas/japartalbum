"""Turn data/raw_sar.json and data/raw_ar.json into site/cards.json for the album.

Fails (non-zero exit) when the pull looks broken, so a bad day never
replaces good prices.
"""
import json, os, pathlib, collections, sys

import history

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA, SITE = ROOT / "data", ROOT / "site"
SUSPECT = 0.40      # a listing under 40% of market price is treated as a likely mislisting
MIN_PRICED = 0.95
# (code, TCGplayer rarity, raw file, fewest Pokemon cards a healthy pull has).
# Counts on 2026-12-05: SAR 198, AR 582; they only grow as new sets come out.
RARITIES = [
    ("SAR", "Special Art Rare", "raw_sar.json", 180),
    ("AR", "Art Rare", "raw_ar.json", 550),
    ("CSR", "Character Super Rare", "raw_csr.json", 40),
    ("CHR", "Character Rare", "raw_chr.json", 50),
]


def is_trainer(p):
    return any(t.startswith("Trainer") or t == "Energy" for t in (p["customAttributes"].get("cardType") or []))


def card(p, rarity):
    a = p["customAttributes"]
    market = p.get("marketPrice")
    # sku + sellerKey + price is what TCGplayer's cart needs to add this exact copy.
    listings = [{"price": l["price"], "ship": l["shippingPrice"], "cond": l["condition"],
                 "seller": l["sellerName"], "sellerKey": l["sellerKey"], "qty": int(l["quantity"]),
                 "sku": int(l["productConditionId"]), "direct": bool(l.get("directListing"))}
                for l in p.get("listings", [])]
    # Only cards worth $10+ get the mislisting check; cheap cards really do sell for cents.
    valid = [l for l in listings if not market or market < 10 or l["price"] >= SUSPECT * market]
    buy = valid[0] if valid else None
    name, _, num = p["productName"].partition(" - ")
    if "(" in num and num[num.index("("):] not in name:  # keep variants such as "(Jumbo)" in the name
        name += " " + num[num.index("("):]
    number = (a.get("number") or num).split(" (")[0]  # "228/184 (Bottom Left)" -> "228/184"
    return {"id": int(p["productId"]), "name": name, "num": number,
            "set": p["setName"], "code": p.get("setCode") or "", "date": (a.get("releaseDate") or "")[:10],
            "rarity": rarity, "market": market, "buy": buy, "listings": listings,
            "skipped": len(listings) - len(valid) if buy else 0,
            "url": "https://www.tcgplayer.com/product/%d?Language=Japanese" % int(p["productId"])}


def totals(cards):
    priced = [c for c in cards if c["buy"]]
    by_seller = collections.defaultdict(float)
    for c in priced:  # one flat shipping fee per seller
        k = c["buy"]["sellerKey"]
        by_seller[k] = max(by_seller[k], c["buy"]["ship"])
    sub = sum(c["buy"]["price"] for c in priced)
    return {"cards": len(cards), "priced": len(priced), "subtotal": round(sub, 2),
            "ship_combined": round(sum(by_seller.values()), 2),
            "ship_separate": round(sum(c["buy"]["ship"] for c in priced), 2),
            "sellers": len(by_seller), "total": round(sub + sum(by_seller.values()), 2),
            "market": round(sum(c["market"] or 0 for c in cards), 2)}


if __name__ == "__main__":
    groups, problems, stamps, trainers = {}, [], [], {}
    for code, name, path, floor in RARITIES:
        raw = json.loads((DATA / path).read_text())
        stamps.append(raw["fetched"])
        groups[code] = [card(p, code) for p in raw["products"] if not is_trainer(p)]
        trainers[code] = len(raw["products"]) - len(groups[code])
        if len(groups[code]) < floor:
            problems.append("only %d %s cards (expected %d+)" % (len(groups[code]), name, floor))
    cards = sorted((c for g in groups.values() for c in g), key=lambda c: (c["date"], c["set"], c["num"]))
    if sum(1 for c in cards if c["buy"]) < MIN_PRICED * len(cards):
        problems.append("too few cards have a price")
    if problems:
        sys.exit("Not publishing: " + "; ".join(problems))

    meta = {"fetched": min(stamps),
            "rarities": [{"code": code, "name": name, "cards": len(groups[code]), "trainers": trainers[code]}
                         for code, name, _, _ in RARITIES],
            "sar_trainers": trainers["SAR"],
            "totals": dict({code: totals(g) for code, g in groups.items()}, ALL=totals(cards))}
    # CardTrader: cheapest Japanese copy per card, when scripts/cardtrader.py has run.
    try:
        ct = json.loads((DATA / "raw_cardtrader.json").read_text())
    except (FileNotFoundError, ValueError):
        ct = None
    if ct:
        for c in cards:
            e = ct["cards"].get(str(c["id"]))
            b = (e or {}).get("best") or {}
            c["ct"] = {"price": b.get("price_usd"), "cond": b.get("condition"), "seller": b.get("seller"),
                       "country": b.get("country"), "zero": bool(b.get("ct_zero")), "n": e["n"],
                       "url": e["url"]} if e else None
        meta["ct"] = {"fetched": ct["meta"]["fetched"], "fx": ct["meta"]["fx"], "matched": ct["meta"]["matched"]}
    # Price history: yesterday's file (from the data branch in CI), plus the
    # one-time TCGplayer sales backfill when it is present, plus today.
    prev = DATA / "history_prev.json"
    hist = history.load(prev if prev.exists() else SITE / "history.json")
    if (DATA / "backfill.json").exists():
        history.merge_backfill(hist, json.loads((DATA / "backfill.json").read_text()))
    today = meta["fetched"][:10]
    history.add_day(hist, today, cards)
    lows = history.derive(hist, cards)
    meta["history"] = {"weeks": len(hist["weeks"]), "days": len(hist["days"]),
                       "first_day": hist["days"][0], "first_week": (hist["weeks"] or [None])[0],
                       "lows": len(lows)}
    site_url = os.environ.get("SITE_URL", "https://matadogas.github.io/japartalbum/")
    owner = os.environ.get("GITHUB_REPOSITORY_OWNER", "Matadogas")
    note = history.lows_markdown(lows, site_url, owner, today)
    (DATA / "lows.md").write_text(note)

    SITE.mkdir(exist_ok=True)
    (SITE / "cards.json").write_text(json.dumps({"meta": meta, "cards": cards}, separators=(",", ":")))
    (SITE / "history.json").write_text(json.dumps(hist, separators=(",", ":")))
    print(json.dumps(meta["totals"]["ALL"]), "fetched", meta["fetched"])
    print("history:", meta["history"])
    for c in lows[:10]:
        print("new low:", c["name"], c["num"], c["set"], c["buy"]["price"], "old", c["newLow"])
    for c in cards:
        if c["skipped"]:
            print("skipped suspect:", c["name"], c["num"], c["set"], "market", c["market"],
                  [l["price"] for l in c["listings"]], "-> buy", c["buy"]["price"])
