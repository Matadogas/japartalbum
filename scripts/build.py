"""Turn the TCGplayer pulls in data/raw_*.json into site/cards.json for the album.

Fails (non-zero exit) when the pull looks broken, so a bad day never
replaces good prices.
"""
import json, os, pathlib, collections, re, sys

import history

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA, SITE = ROOT / "data", ROOT / "site"
SUSPECT = 0.40      # a listing under 40% of market price is treated as a likely mislisting
MIN_PRICED = 0.95
# (code, name, raw file or files, fewest Pokemon cards a healthy pull has).
# Counts on 2026-12-05: SAR 198, AR 582; they only grow as new sets come out.
# UR is TCGplayer's Ultra Rare (the gold cards). SA is picked out of Super Rare
# and Hyper Rare by alt_arts().
RARITIES = [
    ("SAR", "Special Art Rare", "raw_sar.json", 180),
    ("AR", "Art Rare", "raw_ar.json", 550),
    ("CSR", "Character Super Rare", "raw_csr.json", 40),
    ("CHR", "Character Rare", "raw_chr.json", 50),
    # Gold cards (TCGplayer "Ultra Rare") were removed on 2026-12-06: the owner
    # collects alt arts and illustration arts, and gold cards are neither.
    ("SA", "Alt Art (Sun & Moon, Sword & Shield)", ("raw_sr.json", "raw_hr.json", "raw_promo_sa.json"), 80),  # 94 on 2026-12-06: 64 Sword & Shield, 30 Sun & Moon
]
# Some gold cards and alt arts have no Near Mint or Lightly Played Japanese
# listing at all, so these groups get their own lower bar instead of MIN_PRICED.
MIN_PRICED_GROUP = {"SA": 0.70}
# Alt arts TCGplayer files as promos, outside any Sword & Shield set, so the rule below misses them.
# Japanese Espeon VMAX 189/S-P is the alt art that came out in English as Fusion Strike 270/264.
PROMO_ALT_ARTS = {597387: "Espeon VMAX 189/S-P"}
# Sets whose secret arts TCGplayer files as Common: cards numbered past the main list are art cards.
SECRET_SETS = {"mc-start-deck-100-battle-collection": 742}
SECRET_MIN = 22   # 24 on 2026-12-06, 23 of them Pokemon
SECRET_SKIP = {670143: "Mega Charizard Y ex 766/742 is a gold card"}   # owner, 6 Dec: not an alt art


def secret_number(p, last):
    m = re.search(r"(\d+)/%d" % last, (p["customAttributes"].get("number") or "") + " " + p["productName"])
    return bool(m) and int(m.group(1)) > last


def secret_cards():
    """Pokemon secret arts from data/raw_secret.json: ex cards count as SAR, the rest as AR."""
    f = DATA / "raw_secret.json"
    if not f.exists():
        return []
    out = []
    for p in json.loads(f.read_text())["products"]:
        if is_trainer(p) or int(p["productId"]) in SECRET_SKIP:
            continue
        p = dict(p, productName=re.sub(r"\s*-\s*(\d+/\d+)$", r" - \1", p["productName"]))
        name = p["productName"].partition(" - ")[0]
        out.append(card(p, "SAR" if RULE_BOX.search(name) else "AR"))
    return out


SWSH_SET = re.compile(r"^S\d")   # S1a ... S12a, S6a, S7R, S8b; not SV, SM or S-P promos
# Sun & Moon tag team alt arts (Latias & Latios GX 105/095 ...): Super Rare, next to the regular full art.
SM_SET = re.compile(r"^SM\d", re.I)
# Not album cards (owner, 6 Dec): jumbo cards, and V-UNION pieces (4 cards that make one).
NOT_ALBUM = re.compile(r"\bJumbo\b|\bOversized?\b|V-UNION", re.I)
# The owner collects the modern eras only. Older gold cards (BW, XY, SM, Platinum)
# are plain gold reprints, not art cards, so UR keeps Sword & Shield onward.
MODERN_SET = re.compile(r"^(S\d|SV|M\d|MB)", re.I)
RULE_BOX = re.compile(r"(^Mega | (V|VMAX|VSTAR|V-UNION|ex)(\s*\(.*\))?$)")


def is_trainer(p):
    """Trainer and Energy cards. TCGplayer types Energy as 'Basic Energy', 'Special Energy'
    and once just 'Special'; these only show up in the gold (UR) and Super Rare pulls."""
    return any(t.startswith("Trainer") or t.endswith("Energy") or t == "Special"
               for t in (p["customAttributes"].get("cardType") or []))


def num_of(p):
    """'110/098' -> 110 (the collector number before the slash)."""
    m = re.match(r"\d+", (p["customAttributes"].get("number") or p["productName"].partition(" - ")[2]).strip())
    return int(m.group()) if m else None


def alt_groups(products):
    """Sword & Shield Pokemon cards grouped by (set, rarity, name before ' - ')."""
    groups = collections.defaultdict(list)
    for p in products:
        sc = p.get("setCode") or ""
        if (SWSH_SET.match(sc) or (SM_SET.match(sc) and p.get("rarityName") == "Super Rare")) and not is_trainer(p):
            groups[(sc, p["rarityName"], p["productName"].partition(" - ")[0].strip())].append(p)
    return groups


def alt_arts(products):
    """Sword & Shield alt arts. They share a name, set and rarity with the regular
    full art (or the rainbow VMAX) and carry the higher number, e.g. Lugia V
    109/098 is the regular card and 110/098 the alt art. Keep every card of a
    same-name group except the lowest number."""
    keep = []
    for group in alt_groups(products).values():
        if len(group) >= 2 and all(num_of(p) is not None for p in group):
            keep += sorted(group, key=num_of)[1:]
    return keep


def load_group(code, path):
    """(Pokemon cards, trainer cards left out, fetch stamps) for one RARITIES entry."""
    files = (path,) if isinstance(path, str) else path
    raws = [json.loads((DATA / f).read_text()) for f in files if f != "raw_promo_sa.json" or (DATA / f).exists()]
    products = [p for r in raws for p in r["products"]]
    if code == "SA":
        promos = [p for p in products if int(p["productId"]) in PROMO_ALT_ARTS]
        picked, trainers = alt_arts([p for p in products if p not in promos]) + promos, 0
    else:
        picked = [p for p in products if not is_trainer(p)]
        trainers = len(products) - len(picked)
        if code == "UR":
            # gold V, VMAX, VSTAR and ex cards only; gold regular Pokemon
            # (Electrode, Coalossal...) are plain gold reprints
            picked = [p for p in picked if MODERN_SET.match(p.get("setCode") or "")
                      and RULE_BOX.search(p["productName"].partition(" - ")[0].strip())]
    picked = [p for p in picked if not NOT_ALBUM.search(p["productName"])]
    return [card(p, code) for p in picked], trainers, [r["fetched"] for r in raws]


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
        groups[code], trainers[code], st = load_group(code, path)
        stamps += st
        if len(groups[code]) < floor:
            problems.append("only %d %s cards (expected %d+)" % (len(groups[code]), name, floor))
    for c in secret_cards():
        groups[c["rarity"]].append(c)
        print("secret art:", c["rarity"], c["num"], c["name"], c["market"])
    # Alt arts are picked by a rule, so list them for a human to check.
    sa_files = next(path for code, _, path, _ in RARITIES if code == "SA")
    sa_raw = [p for f in sa_files if (DATA / f).exists() for p in json.loads((DATA / f).read_text())["products"]]
    for key, group in sorted(alt_groups(sa_raw).items()):
        if len(group) >= 3:
            print("alt art group of %d:" % len(group), " / ".join(key),
                  [p["customAttributes"].get("number") for p in sorted(group, key=lambda p: num_of(p) or 0)])
    for c in sorted(groups["SA"], key=lambda c: (c["date"], c["code"], c["num"])):
        print("alt art:", c["code"], c["num"], c["name"], c["market"])
    cards = sorted((c for g in groups.values() for c in g), key=lambda c: (c["date"], c["set"], c["num"]))
    core = [c for c in cards if c["rarity"] not in MIN_PRICED_GROUP]
    if sum(1 for c in core if c["buy"]) < MIN_PRICED * len(core):
        problems.append("too few cards have a price")
    for code, share in MIN_PRICED_GROUP.items():
        if sum(1 for c in groups[code] if c["buy"]) < share * len(groups[code]):
            problems.append("too few %s cards have a price" % code)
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
        import cardtrader  # here, not at the top: cardtrader.py imports build
    except (FileNotFoundError, ValueError):
        ct = None
    if ct:
        for c in cards:
            # A card matched on CardTrader with no Japanese copy for sale gets no ct, as the site
            # reads c.ct as "has a CardTrader price" (some gold cards and alt arts have none).
            c["ct"] = cardtrader.site_fields(ct["cards"].get(str(c["id"])))
        meta["ct"] = {"fetched": ct["meta"]["fetched"], "fx": ct["meta"]["fx"], "matched": ct["meta"]["matched"]}
    # PriceCharting guide (scripts/goals.py writes it): PSA 6 price for cards with no copy for sale,
    # and the key to the Ungraded, PSA 6 and PSA 5 history in pc-history.json.
    try:
        pca = json.loads((DATA / "pc_album.json").read_text())
    except (FileNotFoundError, ValueError):
        pca = {}
    for c in cards:
        if str(c["id"]) in pca:
            c["pc"] = pca[str(c["id"])]
    # Price history: yesterday's file (from the data branch in CI), plus the
    # one-time TCGplayer sales backfill when it is present, plus today.
    prev = DATA / "history_prev.json"
    hist = history.load(prev if prev.exists() else SITE / "history.json")
    if (DATA / "backfill.json").exists():
        history.merge_backfill(hist, json.loads((DATA / "backfill.json").read_text()))
    # Weekly history for cards added later (committed, so the daily job has it too).
    for f in sorted((ROOT / "history").glob("backfill-*.json")):
        n = history.merge_weekly(hist, json.loads(f.read_text()))
        if n:
            print("history: weekly sales added for %d cards from %s" % (n, f.name))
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
    for code, t in meta["totals"].items():
        print(code, "%d cards, %d priced, total $%.2f" % (t["cards"], t["priced"], t["total"]))
    print(json.dumps(meta["totals"]["ALL"]), "fetched", meta["fetched"])
    print("history:", meta["history"])
    for c in lows[:10]:
        print("new low:", c["name"], c["num"], c["set"], c["buy"]["price"], "old", c["newLow"])
    for c in cards:
        if c["skipped"]:
            print("skipped suspect:", c["name"], c["num"], c["set"], "market", c["market"],
                  [l["price"] for l in c["listings"]], "-> buy", c["buy"]["price"])
