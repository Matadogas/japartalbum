"""Turn data/raw_sar.json and data/raw_ar.json into site/cards.json for the album.

Fails (non-zero exit) when the pull looks broken, so a bad day never
replaces good prices.
"""
import json, pathlib, collections, sys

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
    listings = [{"price": l["price"], "ship": l["shippingPrice"], "cond": l["condition"],
                 "seller": l["sellerName"], "sellerKey": l["sellerKey"], "qty": int(l["quantity"])}
                for l in p.get("listings", [])]
    # Only cards worth $10+ get the mislisting check; cheap cards really do sell for cents.
    valid = [l for l in listings if not market or market < 10 or l["price"] >= SUSPECT * market]
    buy = valid[0] if valid else None
    name, _, num = p["productName"].partition(" - ")
    if "(" in num:  # keep variants such as "(Jumbo)" in the name
        name += " " + num[num.index("("):]
    return {"id": int(p["productId"]), "name": name, "num": a.get("number") or num,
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
    SITE.mkdir(exist_ok=True)
    (SITE / "cards.json").write_text(json.dumps({"meta": meta, "cards": cards}, separators=(",", ":")))
    print(json.dumps(meta["totals"]["ALL"]), "fetched", meta["fetched"])
    for c in cards:
        if c["skipped"]:
            print("skipped suspect:", c["name"], c["num"], c["set"], "market", c["market"],
                  [l["price"] for l in c["listings"]], "-> buy", c["buy"]["price"])
