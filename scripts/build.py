"""Turn data/raw_sar.json and data/raw_ar.json into site/cards.json for the album.

Fails (non-zero exit) when the pull looks broken, so a bad day never
replaces good prices.
"""
import json, pathlib, collections, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA, SITE = ROOT / "data", ROOT / "site"
SUSPECT = 0.40      # a listing under 40% of market price is treated as a likely mislisting
MIN_SAR, MIN_AR = 180, 550   # 198 and 582 cards on 2026-12-05; counts only grow with new sets
MIN_PRICED = 0.95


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
    sar_raw = json.loads((DATA / "raw_sar.json").read_text())
    ar_raw = json.loads((DATA / "raw_ar.json").read_text())
    sar = [card(p, "SAR") for p in sar_raw["products"] if not is_trainer(p)]
    ar = [card(p, "AR") for p in ar_raw["products"] if not is_trainer(p)]
    cards = sorted(sar + ar, key=lambda c: (c["date"], c["set"], c["num"]))

    problems = []
    if len(sar) < MIN_SAR:
        problems.append("only %d Special Art Rares (expected %d+)" % (len(sar), MIN_SAR))
    if len(ar) < MIN_AR:
        problems.append("only %d Art Rares (expected %d+)" % (len(ar), MIN_AR))
    if sum(1 for c in cards if c["buy"]) < MIN_PRICED * len(cards):
        problems.append("too few cards have a price")
    if problems:
        sys.exit("Not publishing: " + "; ".join(problems))

    meta = {"fetched": min(sar_raw["fetched"], ar_raw["fetched"]),
            "sar_all": len(sar_raw["products"]), "sar_trainers": len(sar_raw["products"]) - len(sar),
            "ar_all": len(ar_raw["products"]),
            "totals": {"SAR": totals(sar), "AR": totals(ar), "ALL": totals(cards)}}
    SITE.mkdir(exist_ok=True)
    (SITE / "cards.json").write_text(json.dumps({"meta": meta, "cards": cards}, separators=(",", ":")))
    print(json.dumps(meta["totals"]["ALL"]), "fetched", meta["fetched"])
    for c in cards:
        if c["skipped"]:
            print("skipped suspect:", c["name"], c["num"], c["set"], "market", c["market"],
                  [l["price"] for l in c["listings"]], "-> buy", c["buy"]["price"])
