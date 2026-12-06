"""The vintage binder: English Pokemon-ex (2003-2007), Gold Star, LV.X and
Crystal cards, plus every World Championship Deck.

Pulls the target sets from TCGplayer's English product line with the cheapest
English Near Mint / Lightly Played listings, then writes site/vintage.json and
site/vintage-history.json in the same shape as the Japanese album
(site/cards.json and site/history.json), so the same pages work for both.

Exits non-zero when the pull looks broken, so a bad day never replaces good prices.
Run: python3 scripts/vintage.py   (or --build to rebuild from data/raw_vintage.json,
     --build --cardtrader to refresh only the CardTrader prices first)
"""
import collections, datetime, json, os, re, sys, time, zlib

import build, cardtrader, fetch, history

ROOT, DATA, SITE = build.ROOT, build.DATA, build.SITE
RAW = DATA / "raw_vintage.json"
CT_RAW = DATA / "raw_cardtrader_vintage.json"

# TCGplayer English set url names.
EX_SETS = ["ex-ruby-and-sapphire", "ex-sandstorm", "ex-dragon", "ex-team-magma-vs-team-aqua", "ex-hidden-legends",
           "ex-firered-and-leafgreen", "ex-team-rocket-returns", "ex-deoxys", "ex-emerald", "ex-unseen-forces",
           "ex-delta-species", "ex-legend-maker", "ex-holon-phantoms", "ex-crystal-guardians", "ex-dragon-frontiers",
           "ex-power-keepers", "ex-battle-stadium", "ex-trainer-kit-1-latias-and-latios",
           "ex-trainer-kit-2-plusle-and-minun", "pop-series-1", "pop-series-2", "pop-series-3", "pop-series-4",
           "pop-series-5", "nintendo-promos"]
DP_SETS = ["diamond-and-pearl", "mysterious-treasures", "secret-wonders", "great-encounters", "majestic-dawn",
           "legends-awakened", "stormfront", "platinum", "rising-rivals", "supreme-victors", "arceus",
           "diamond-and-pearl-promos", "pop-series-6", "pop-series-7", "pop-series-8", "pop-series-9"]
ECARD_SETS = ["aquapolis", "skyridge"]
WCD_SET = "world-championship-decks"

# (code, name, fewest cards a healthy pull has). Counts on 2026-12-06 are in build output.
GROUPS = [
    ("EX", "Pokémon-ex", 140),       # 156: 147 in EX sets and Nintendo promos, 9 in POP 1-4
    ("STAR", "Gold Star", 25),       # 27: 25 in EX sets, Espeon and Umbreon in POP 5
    ("LVX", "LV.X", 65),             # 75: 56 in DP and Platinum sets, 19 DP promos
    ("CRYSTAL", "Crystal", 9),       # 9: Aquapolis 3, Skyridge 6
    ("WCD", "World Championship Deck", 75),   # 80: four a year 2004-2019 and 2022-2025
]
MIN_PRICED = 0.50   # old cards often have no fair Near Mint or Lightly Played copy for sale (67% on 2026-12-06)
OVER = 3.0          # a listing over 3x market is an asking price, not a buy price ($99,999.99 Vaporeon Star)
# TCGplayer has no release date for the POP sets: release month from Bulbapedia.
POP_DATES = {"pop-series-1": "2004-09-01", "pop-series-2": "2005-08-01", "pop-series-3": "2006-04-01",
             "pop-series-4": "2006-08-01", "pop-series-5": "2007-03-01"}
ERA = {"EX": "EX", "STAR": "EX", "LVX": "DP", "CRYSTAL": "ECARD", "WCD": "WCD"}
# CardTrader expansion id per TCGplayer set, read from /expansions on 2026-12-06.
CT_EXPANSIONS = {
    "Aquapolis": 1491, "Skyridge": 1492, "EX Ruby and Sapphire": 1493, "EX Sandstorm": 1494, "EX Dragon": 1496,
    "EX Team Magma vs Team Aqua": 1853, "EX Hidden Legends": 1499, "EX FireRed & LeafGreen": 1500,
    "EX Team Rocket Returns": 1502, "EX Deoxys": 1503, "EX Emerald": 1505, "EX Unseen Forces": 1507,
    "EX Delta Species": 1508, "EX Legend Maker": 1509, "EX Holon Phantoms": 1511, "EX Crystal Guardians": 1513,
    "EX Dragon Frontiers": 1514, "EX Power Keepers": 1515, "POP Series 1": 1501, "POP Series 2": 1506,
    "POP Series 3": 1510, "POP Series 4": 1512, "POP Series 5": 1516, "Nintendo Promos": 1929,
    "Diamond and Pearl": 1518, "Mysterious Treasures": 1519, "Secret Wonders": 1522, "Great Encounters": 1523,
    "Majestic Dawn": 1525, "Legends Awakened": 1527, "Stormfront": 1529, "Platinum": 1530, "Rising Rivals": 1532,
    "Supreme Victors": 1533, "Arceus": 1878, "Diamond and Pearl Promos": 1517,
}

EX_NAME = re.compile(r"\bex\b")                 # Pokemon-ex: lower-case "ex" in the name
STAR_NAME = re.compile(r"(?<!Black )\bStar\b")  # "Mew Star (Delta Species)"; not Starmie or "(Black Star)" promos
LVX_NAME = re.compile(r"LV\.X", re.I)          # TCGplayer writes both "LV.X" and "Lv.X"
WCD_SEALED = re.compile(r"^(\d{4}) World Championship Deck: (.+?)(?: \((.+)\))?\)?$")
WCD_CARD = re.compile(r" - (\d{4}) \(([^)]+)\)")


def body(set_url, start, sort, sealed):
    listing = {"sellerStatus": "Live", "channelId": 0, "language": ["English"], "listingType": ["standard"],
               "condition": ["Unopened"] if sealed else ["Near Mint", "Lightly Played"]}
    term = {"productLineName": ["pokemon"], "setName": [set_url]}
    if sealed:
        term["productTypeName"] = ["Sealed Products"]
    return {"algorithm": "sales_dismax", "from": start, "size": 50,
            "filters": {"term": term, "range": {}, "match": {}},
            "listingSearch": {"context": {"cart": {}},
                              "filters": {"term": listing, "range": {"quantity": {"gte": 1}},
                                          "exclude": {"channelExclusion": 0}}},
            "context": {"cart": {}, "shippingCountry": "US", "userProfile": {}},
            "settings": {"useFuzzySearch": False, "didYouMean": {}}, "sort": sort or {}}


def pull_set(set_url, sealed=False):
    """Every product in one set. Page order can shift, so repeat with other sorts until none is missing."""
    found, total = {}, 0
    for sort in (fetch.NAME_ASC, fetch.NAME_DESC, None, fetch.NAME_ASC):
        start = 0
        while True:
            r = fetch.post(fetch.URL % "", body(set_url, start, sort, sealed))["results"][0]
            total = r["totalResults"]
            found.update({int(p["productId"]): p for p in r["results"]})
            start += 50
            if not r["results"] or start >= total:
                break
            time.sleep(0.6)
        if len(found) >= total:
            break
    if len(found) < total:
        raise SystemExit("%s: got %d of %d products" % (set_url, len(found), total))
    print("set", set_url, len(found))
    return list(found.values())


def is_pokemon(p):
    return "Pokemon" in (p["customAttributes"].get("cardType") or [])


def year_of(p):
    return int((p["customAttributes"].get("releaseDate") or "0")[:4] or 0)


def pick(products):
    """{code: [products]} for the four card groups."""
    out = collections.defaultdict(list)
    for p in products:
        if (p.get("productTypeName") or "Cards") != "Cards" or not is_pokemon(p):
            continue
        name, s = p["productName"], p["_set"]
        if s in ECARD_SETS and "Crystal Type" in json.dumps(p["customAttributes"]):
            out["CRYSTAL"].append(p)
        elif LVX_NAME.search(name) and s in DP_SETS:
            out["LVX"].append(p)
        elif STAR_NAME.search(name) and s in EX_SETS:
            out["STAR"].append(p)
        elif EX_NAME.search(name) and s in EX_SETS and (2003 <= year_of(p) <= 2007 or not year_of(p)):  # POP has no date
            out["EX"].append(p)
    return out


def english(c):
    c["url"] = "https://www.tcgplayer.com/product/%d?Language=English" % c["id"]
    c["era"] = ERA[c["rarity"]]
    # Rare old cards often have one far-off asking price: skip copies over 3x market.
    if c["buy"] and c["market"] and c["buy"]["price"] > OVER * c["market"]:
        ok = [l for l in c["listings"] if build.SUSPECT * c["market"] <= l["price"] <= OVER * c["market"]]
        c["over"] = c["buy"]["price"]
        c["buy"] = min(ok, key=lambda l: l["price"] + l["ship"]) if ok else None
    return c


def vcard(p, code):
    c = build.card(p, code)
    if not c["date"] and p.get("_set") in POP_DATES:
        c["date"] = POP_DATES[p["_set"]]
    return english(c)


def _who(player):
    """Name words used to join spellings of one player: "Sakuya O." and "Sakuya Ota",
    "Naoto SuzukI" and "Naoko Suzuki", "Jose Cruz Galindo-Resendiz" and "...-Rosendiz"."""
    t = re.sub(r"[^a-z ]", " ", player.lower().replace("gold signature", "")).split()
    return {t[0], t[-1]} if t else set()


def wcd_decks(products):
    """One entry per World Championship Deck. TCGplayer lists every deck's cards as
    singles ("Absol ex - 2007 (Jun Hasebe)"), and the decks from 2013 on also as sealed
    products. A deck with a sealed product gets it (box picture, price, cart); older
    decks are priced by eBay only and shown with the deck's most valuable card."""
    singles, sealed = collections.defaultdict(list), []
    for p in products:
        m = WCD_SEALED.match(p["productName"])
        if m and p.get("_sealed"):
            sealed.append((int(m.group(1)), m.group(2).strip(), (m.group(3) or "").strip(" )"), p))
            continue
        m = WCD_CARD.search(p["productName"])
        if m and not p.get("_sealed"):
            singles[(int(m.group(1)), m.group(2).strip())].append(p)
    # A player name on only a few cards is a typo of a real deck that year, or a variant
    # like "(Evan Pavelski Gold Signature)": fold it into that deck.
    decks = {k: {"cards": v} for k, v in singles.items() if len(v) >= 5}
    for (year, player), v in singles.items():
        if len(v) < 5:
            same = [k for k in decks if k[0] == year and _who(k[1]) & _who(player)]
            if len(same) == 1:
                decks[same[0]]["cards"] += v
    for year, player, deck, p in sealed:
        same = [k for k in decks if k[0] == year and _who(k[1]) & _who(player)]
        key = same[0] if len(same) == 1 else (year, player)
        decks.setdefault(key, {"cards": []}).update(sealed=p, deck=deck, player=player)
    cards, ids = [], set()
    for (year, player), d in sorted(decks.items()):
        player = d.get("player", player)
        if "sealed" in d:
            c = english(build.card(d["sealed"], "WCD"))
        else:
            top = max(d["cards"], key=lambda p: p.get("marketPrice") or 0)
            cid = -(year * 1000 + zlib.crc32(player.lower().encode()) % 1000)   # stable, so "owned" sticks
            c = {"id": cid, "img": int(top["productId"]), "market": None, "buy": None, "listings": [], "skipped": 0,
                 "rarity": "WCD",
                 "url": "https://www.tcgplayer.com/search/pokemon/world-championship-decks?q=%s" % (
                     "%d+%s" % (year, player.replace(" ", "+")))}
        if c["id"] in ids:
            raise SystemExit("WCD id clash: %d %s" % (year, player))
        ids.add(c["id"])
        c.update({"name": player, "num": d.get("deck") or "Deck", "set": "%d World Championship Decks" % year,
                  "code": "WCD%d" % year, "date": "%d-08-15" % year, "rarity": "WCD", "era": "WCD", "deck": d.get("deck", ""),
                  "singles": len(d["cards"]), "ebay": "%d World Championship Deck %s" % (year, player)})
        cards.append(c)
    return cards


def fetch_all():
    products = []
    for s in EX_SETS + DP_SETS + ECARD_SETS:
        for p in pull_set(s):
            p["_set"] = s
            products.append(p)
    for sealed in (False, True):   # singles with card listings, then sealed decks with Unopened listings
        for p in pull_set(WCD_SET, sealed):
            p["_set"], p["_sealed"] = WCD_SET, sealed
            products.append(p)
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    DATA.mkdir(exist_ok=True)
    RAW.write_text(json.dumps({"fetched": stamp, "products": products}))
    print("saved", RAW.name, len(products), stamp)


def card_groups(products):
    picked = pick([p for p in products if p["_set"] != WCD_SET])
    return {code: [vcard(p, code) for p in picked[code]] for code in ("EX", "STAR", "LVX", "CRYSTAL")}


def fetch_cardtrader():
    """English CardTrader copies of the cards (not the decks). Never stops the build."""
    try:
        cards = [c for g in card_groups(json.loads(RAW.read_text())["products"]).values() for c in g]
        cardtrader.run(cards, CT_RAW, cardtrader.ENGLISH, CT_EXPANSIONS, budget=240)
    except Exception as e:
        print("CardTrader vintage: unexpected %s (%s); skipped, file unchanged." % (type(e).__name__, e))


def build_site():
    raw = json.loads(RAW.read_text())
    products = raw["products"]
    groups = card_groups(products)
    groups["WCD"] = wcd_decks([p for p in products if p["_set"] == WCD_SET])
    problems = ["only %d %s (expected %d+)" % (len(groups[c]), n, f) for c, n, f in GROUPS if len(groups[c]) < f]
    cards_only = [c for code in ("EX", "STAR", "LVX", "CRYSTAL") for c in groups[code]]
    if sum(1 for c in cards_only if c["buy"]) < MIN_PRICED * len(cards_only):
        problems.append("too few cards have a price")
    if problems:
        sys.exit("Not publishing vintage: " + "; ".join(problems))
    cards = sorted((c for g in groups.values() for c in g), key=lambda c: (c["date"], c["set"], c["num"]))
    meta = {"fetched": raw["fetched"], "binder": "vintage",
            "rarities": [{"code": c, "name": n, "cards": len(groups[c]), "trainers": 0} for c, n, _ in GROUPS],
            "sar_trainers": 0,
            "totals": dict({c: build.totals(g) for c, g in groups.items()}, ALL=build.totals(cards))}

    try:
        ct = json.loads(CT_RAW.read_text())
    except (FileNotFoundError, ValueError):
        ct = None
    # PriceCharting guide for ex, Gold Star and Crystal (scripts/goals.py writes it).
    try:
        pcv = json.loads((DATA / "pc_vintage.json").read_text())
    except (FileNotFoundError, ValueError):
        pcv = {}
    for c in cards:
        if str(c["id"]) in pcv:
            c["pc"] = pcv[str(c["id"])]
    if ct:
        for c in cards:
            c["ct"] = cardtrader.site_fields(ct["cards"].get(str(c["id"])))
        meta["ct"] = {"fetched": ct["meta"]["fetched"], "fx": ct["meta"]["fx"], "matched": ct["meta"]["matched"]}

    prev = DATA / "vintage_history_prev.json"
    hist = history.load(prev if prev.exists() else SITE / "vintage-history.json")
    for f in sorted((ROOT / "history").glob("vintage-backfill-*.json")):
        n = history.merge_weekly(hist, json.loads(f.read_text()))
        if n:
            print("history: weekly sales added for %d vintage cards from %s" % (n, f.name))
    today = meta["fetched"][:10]
    history.add_day(hist, today, cards)
    lows = history.derive(hist, cards)
    meta["history"] = {"weeks": len(hist["weeks"]), "days": len(hist["days"]), "first_day": hist["days"][0],
                       "first_week": (hist["weeks"] or [None])[0], "lows": len(lows)}
    site_url = os.environ.get("SITE_URL", "https://matadogas.github.io/japartalbum/")
    owner = os.environ.get("GITHUB_REPOSITORY_OWNER", "Matadogas")
    note = history.lows_markdown(lows, site_url, owner, today).replace("album.html?card=", "vintage.html?card=")
    for c in groups["WCD"]:   # decks have their own page
        note = note.replace("vintage.html?card=%d)" % c["id"], "wcd.html?card=%d)" % c["id"])
    (DATA / "lows_vintage.md").write_text(note.replace(" new low price", " new vintage low price", 1))

    # The World Championship Decks get their own page (owner, 6 Dec), so the binder's totals leave them out.
    binder = [c for c in cards if c["rarity"] != "WCD"]
    decks = [c for c in cards if c["rarity"] == "WCD"]
    vmeta = dict(meta, rarities=[r for r in meta["rarities"] if r["code"] != "WCD"],
                 totals=dict({k: v for k, v in meta["totals"].items() if k not in ("WCD", "ALL")}, ALL=build.totals(binder)))
    wmeta = dict(meta, binder="wcd", rarities=[r for r in meta["rarities"] if r["code"] == "WCD"],
                 totals={"WCD": build.totals(decks), "ALL": build.totals(decks)})
    (SITE / "vintage.json").write_text(json.dumps({"meta": vmeta, "cards": binder}, separators=(",", ":")))
    (SITE / "wcd.json").write_text(json.dumps({"meta": wmeta, "cards": decks}, separators=(",", ":")))
    (SITE / "vintage-history.json").write_text(json.dumps(hist, separators=(",", ":")))
    for code, t in meta["totals"].items():
        print(code, "%d cards, %d priced, total $%.2f, market $%.2f" % (t["cards"], t["priced"], t["total"], t["market"]))
    print("history:", meta["history"])


if __name__ == "__main__":
    if "--build" not in sys.argv:
        fetch_all()
        fetch_cardtrader()
    elif "--cardtrader" in sys.argv:
        fetch_cardtrader()
    build_site()
