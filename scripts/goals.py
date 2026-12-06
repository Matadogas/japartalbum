"""The collection goals tracker: goals/checklist.json (from the owner's Pokemon.xlsx) priced
with PriceCharting, plus CardTrader for the Italian cards, which PriceCharting does not list.

Writes:
- goals/pc-map.json        which PriceCharting product each row is (kept in git, so a daily run
                           only looks up new rows; delete a row's entry to look it up again)
- data/raw_pricecharting.json  today's PriceCharting prices for the goals and the vintage binder
- site/goals.json          the goals pages' data
- site/pc-history.json     monthly PriceCharting history (Ungraded from the chart; Grade 6 and Grade 5
                           from the recent sales on each card page) plus one Ungraded point a day
- data/pc_album.json, data/pc_vintage.json  the PriceCharting guide for build.py and vintage.py

Run: python3 scripts/goals.py            (map new rows, pull prices, build)
     python3 scripts/goals.py --build    (build from the last pull)
     python3 scripts/goals.py --history N   (also refresh N card pages for monthly history, default 150)
Never stops the daily job: on a PriceCharting failure it keeps yesterday's files.
"""
import collections, datetime, json, os, pathlib, re, sys, time

import build, cardtrader, pricecharting as pc

ROOT, DATA, SITE = build.ROOT, build.DATA, build.SITE
CHECKLIST = ROOT / "goals" / "checklist.json"
EXTRA = ROOT / "goals" / "extra.json"      # rows added on the site's side, kept apart from the owner's sheet
HIDDEN = {"Neo Shining • English", "Neo Shining • Japan"}   # owner, 6 Dec: off for now
MAP = ROOT / "goals" / "pc-map.json"
RAW = DATA / "raw_pricecharting.json"
CT_RAW = DATA / "raw_cardtrader_goals.json"
HIST = SITE / "pc-history.json"
HIST_PREV = DATA / "pc_history_prev.json"

# PriceCharting set (console) for each set name in the checklist and in the vintage binder.
# Keys are pricecharting.norm(set name). "search" = a big promo set, looked up card by card.
SETS = {
    "team rocket": "pokemon-team-rocket", "gym heroes": "pokemon-gym-heroes", "gym challenge": "pokemon-gym-challenge",
    "neo genesis": "pokemon-neo-genesis", "neo discovery": "pokemon-neo-discovery", "neo revelation": "pokemon-neo-revelation",
    "neo destiny": "pokemon-neo-destiny", "base set": "pokemon-base-set", "jungle": "pokemon-jungle", "fossil": "pokemon-fossil",
    "base set 2": "pokemon-base-set-2", "expedition": "pokemon-expedition", "aquapolis": "pokemon-aquapolis",
    "skyridge": "pokemon-skyridge", "ex ruby and sapphire": "pokemon-ruby-&-sapphire", "ex sandstorm": "pokemon-sandstorm",
    "ex dragon": "pokemon-dragon", "ex team magma vs team aqua": "pokemon-team-magma-&-team-aqua",
    "ex hidden legends": "pokemon-hidden-legends", "ex firered and leafgreen": "pokemon-fire-red-&-leaf-green",
    "ex team rocket returns": "pokemon-team-rocket-returns", "ex deoxys": "pokemon-deoxys", "ex emerald": "pokemon-emerald",
    "ex unseen forces": "pokemon-unseen-forces", "ex delta species": "pokemon-delta-species",
    "ex legend maker": "pokemon-legend-maker", "ex holon phantoms": "pokemon-holon-phantoms",
    "ex crystal guardians": "pokemon-crystal-guardians", "ex dragon frontiers": "pokemon-dragon-frontiers",
    "ex power keepers": "pokemon-power-keepers", "pop series 1": "pokemon-pop-series-1", "pop series 2": "pokemon-pop-series-2",
    "pop series 3": "pokemon-pop-series-3", "pop series 4": "pokemon-pop-series-4", "pop series 5": "pokemon-pop-series-5",
    "nintendo promos": "search:pokemon-promo", "xy black star promos": "search:pokemon-promo",
    "sv black star promo": "search:pokemon-promo", "great encounters": "pokemon-great-encounters",
    "rising rivals": "pokemon-rising-rivals", "heartgold and soulsilver": "pokemon-heartgold-&-soulsilver",
    "call of legends": "pokemon-call-of-legends", "plasma storm": "pokemon-plasma-storm", "fates collide": "pokemon-fates-collide",
    "evolutions": "pokemon-evolutions", "unbroken bonds": "pokemon-unbroken-bonds", "hidden fates": "pokemon-hidden-fates",
    "cosmic eclipse": "pokemon-cosmic-eclipse", "rebel clash": "pokemon-rebel-clash", "shining fates": "pokemon-shining-fates",
    "chilling reign": "pokemon-chilling-reign",
    "diamond and pearl": "pokemon-diamond-&-pearl", "mysterious treasures": "pokemon-mysterious-treasures",
    "secret wonders": "pokemon-secret-wonders", "majestic dawn": "pokemon-majestic-dawn",
    "legends awakened": "pokemon-legends-awakened", "stormfront": "pokemon-stormfront", "platinum": "pokemon-platinum",
    "supreme victors": "pokemon-supreme-victors", "arceus": "pokemon-arceus",
    "diamond and pearl promos": "search:pokemon-promo", "crown zenith": "pokemon-crown-zenith", "151": "pokemon-scarlet-&-violet-151",
    "journey together": "pokemon-journey-together", "destined rivals": "pokemon-destined-rivals",
    "awakening legends": "pokemon-japanese-awakening-legends", "darkness and to light": "pokemon-japanese-darkness-and-to-light",
    "corocoro promo": "search:pokemon-japanese-promo", "sm p promo": "search:pokemon-japanese-promo",
    "communication evolution": "search:pokemon-japanese-vending", "mega dream ex": "pokemon-japanese-mega-dream-ex",
    "pokemon web": "pokemon-japanese-web", "pokemon vs": "pokemon-japanese-vs", "bulbasaur deck": "pokemon-japanese-bulbasaur-deck",
    "sample set": "pokemon-japanese-e-card-sample", "chikorita half deck": "search:pokemon-japanese-promo",
}
# Vintage binder groups priced on PriceCharting (the owner asked for ex and Gold Star; Crystal comes free).
VINTAGE_GROUPS = ("EX", "STAR", "CRYSTAL", "LVX")   # decks: see deck_rows()
SERIES = ("u", "g6", "g5")   # what the site draws: Ungraded, Grade 6, Grade 5
# Themes the vintage binder or the Japanese album already tracks: the goals pages use those cards.
VINTAGE_THEMES = {"Original Pokémon ex": "EX", "Gold Star": "STAR", "Crystal": "CRYSTAL"}
# CardTrader expansions for the Italian rows (PriceCharting has no Italian cards).
CT_EXPANSIONS = {"Team Rocket": 1479, "Neo Genesis": 1482, "Neo Discovery": 1483, "Neo Revelation": 1485,
                 "Neo Destiny": 1486}
# Promo sets with thousands of products: priced card by card, never pulled whole.
BIG = {"pokemon-promo", "pokemon-japanese-promo", "pokemon-japanese-vending"}
ALBUM_SETS = ROOT / "goals" / "pc-album-sets.json"   # TCGplayer Japanese set name -> PriceCharting set


def set_key(name):
    return pc.norm((name or "").replace("…", " ").replace("...", " ").replace("-", " "))


def clean_name(name):
    """Checklist and TCGplayer names to the words PriceCharting uses."""
    n = re.sub(r"\s*\((\d+|holo|non-holo)\)", "", name or "", flags=re.I)
    return n.replace("★", " ").replace("δ", " ")


def load_json(path, default):
    try:
        return json.loads(path.read_text())
    except (FileNotFoundError, ValueError):
        return default


# ---- 1. which PriceCharting product is each row ----------------------------------------------

def search_one(slug, name, number):
    """For the big promo sets: PriceCharting's own search, then the same name and number check."""
    import urllib.parse
    q = "%s %s" % (clean_name(name), pc.norm_num(number) if number and not number.lower().startswith("dex") else "")
    html = pc.get("/search-products?q=%s&type=prices" % urllib.parse.quote(q.strip()))
    canon = re.findall(r'<link rel="canonical" href="https://www\.pricecharting\.com/game/([^/"]+)/([^/"]+)"', html)
    links = canon or re.findall(r'href="(?:https://www\.pricecharting\.com)?/game/([^/"]+)/([^/"]+)"', html)
    want_num = pc.norm_num(number) if number and not number.lower().startswith("dex") else ""
    words = [w for w in pc.name_key(clean_name(name)).replace("'", "").split() if len(w) > 2]
    best = None
    for c, uri in links:
        if c.replace("&amp;", "&") != slug:
            continue
        uri = uri.replace("&amp;", "&").replace("%27", "'")
        flat = uri.replace("-", "")
        if words and not all(w.replace("'", "") in flat for w in words):
            continue
        if want_num and re.sub(r"[a-z]", "", want_num) not in re.findall(r"\d+", uri):
            continue
        best = uri
        break
    if not best:
        return None
    return {"c": slug, "u": best, "id": None, "n": re.sub(r"-", " ", best)}


def map_rows(rows, cache):
    """rows: [{key, name, set, num, edition, want}] -> fills cache[key] with {c, u, id, n} or {miss}."""
    consoles = {}
    for r in rows:
        if r["key"] in cache:
            continue
        if r.get("pc"):   # extra rows name their product
            c, _, u = r["pc"].partition("/")
            cache[r["key"]] = {"c": c, "u": u, "id": None, "n": r["name"]}
            continue
        slug = r.get("slug") or SETS.get(set_key(r["set"]))
        if not slug:
            cache[r["key"]] = {"miss": "no PriceCharting set for %s" % r["set"]}
            continue
        try:
            if slug.startswith("search:"):
                hit = search_one(slug[7:], r["name"], r["num"])
                cache[r["key"]] = hit or {"miss": "not found by search"}
                continue
            if slug not in consoles:
                consoles[slug] = pc.console(slug)
                print("PriceCharting set", slug, len(consoles[slug]), flush=True)
            p, why = pc.match(consoles[slug], clean_name(r["name"]), r["num"], r.get("edition", ""), r.get("want", ()))
            cache[r["key"]] = {"c": slug, "u": p["uri"], "id": p["id"], "n": p["name"]} if p else {"miss": why}
        except pc.Error as e:
            print("PriceCharting:", e)
    return consoles


# ---- 2. today's prices ------------------------------------------------------------------------

def pull(rows, cache, history_n):
    """Today's guide for every mapped row: a set's JSON when it has 6+ rows, else the card page.
    Also refreshes up to history_n card pages (rows with no history first) for monthly history."""
    hist = load_history()
    by_console = collections.defaultdict(list)
    for k, it in hist["items"].items():  # keep the file small: only the series the site draws
        hist["items"][k] = {s: v for s, v in it.items() if s in SERIES}
    for r in rows:
        m = cache.get(r["key"]) or {}
        if m.get("u"):
            by_console[m["c"]].append(m)
    prices = {}   # "console/uri" -> {u, g9, p10, id, img, name}
    for slug, ms in by_console.items():
        try:
            if len(ms) >= 6 and slug not in BIG:
                for p in pc.console(slug):
                    prices["%s/%s" % (slug, p["uri"])] = p
        except pc.Error as e:
            print("PriceCharting set failed:", slug, e)
    # card pages: the rows a set page did not price, then the stalest monthly history
    pages = [m for ms in by_console.values() for m in ms if "%s/%s" % (m["c"], m["u"]) not in prices]
    seen = hist.setdefault("fetched", {})
    stale = sorted({(m["c"], m["u"]) for ms in by_console.values() for m in ms},
                   key=lambda cu: seen.get("%s/%s" % cu, ""))
    want = list(dict.fromkeys([(m["c"], m["u"]) for m in pages] + stale[:history_n]))
    today = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
    for slug, uri in want:
        k = "%s/%s" % (slug, uri)
        try:
            page = pc.card_page(slug, uri)
        except pc.Error as e:
            print("PriceCharting card failed:", k, e)
            continue
        full = page["full"]
        old = prices.get(k, {})
        prices[k] = dict(old, u=full.get("Ungraded", old.get("u")), g9=full.get("Grade 9", old.get("g9")),
                         p10=full.get("PSA 10", old.get("p10")), full=full,
                         img=old.get("img") or page.get("img", ""), name=old.get("name") or page.get("name", ""))
        months = {s: v for s, v in page["months"].items() if s in SERIES}
        month = today[:7]
        for s, label in (("g6", "Grade 6"), ("g5", "Grade 5")):   # this month's point is today's guide
            if full.get(label):
                pts = [p for p in months.get(s, []) if p[0] != month]
                months[s] = pts + [[month, full[label]]]
        hist["items"][k] = months
        hist.setdefault("guide", {})[k] = [full.get("Grade 6"), full.get("Grade 5"), today]
        seen[k] = today
    return prices, hist


def load_history():
    """Yesterday's history from the data branch, plus any card the repo's copy has fresher
    (a full local refresh is committed to site/pc-history.json)."""
    empty = {"items": {}, "days": [], "d": {}, "fetched": {}}
    h = load_json(HIST_PREV, None) or load_json(HIST, empty)
    other = load_json(HIST, empty) if HIST_PREV.exists() else empty
    seen, oseen = h.setdefault("fetched", {}), other.get("fetched", {})
    guide, oguide = h.setdefault("guide", {}), other.get("guide", {})
    for k, it in other.get("items", {}).items():
        if k not in h["items"] or oseen.get(k, "") > seen.get(k, ""):
            h["items"][k] = it
            seen[k] = oseen.get(k, "")
    for k, g in oguide.items():   # the Grade 6 and Grade 5 guide: keep the newer read
        if k not in guide or (g[2] or "") > (guide[k][2] or ""):
            guide[k] = g
    h.setdefault("days", []); h.setdefault("d", {})
    return h


# ---- 3. the site files ------------------------------------------------------------------------

def vintage_cards():
    return load_json(SITE / "vintage.json", {"cards": []})["cards"] + load_json(SITE / "wcd.json", {"cards": []})["cards"]


def vintage_rows():
    """The vintage binder's cards, as rows to price."""
    return [{"key": "v%d" % c["id"], "name": c["name"], "set": c["set"], "num": c["num"], "edition": "",
             "want": ("holo",) if "(Holo)" in c["name"] else ()}
            for c in vintage_cards() if c["rarity"] in VINTAGE_GROUPS]


def deck_rows(cache):
    """World Championship Decks: PriceCharting files some as sealed products, e.g.
    pokemon-world-championships-2018/world-championship-deck-pedro-eugenio-torres. Found by search."""
    import urllib.parse
    rows = []
    for c in vintage_cards():
        if c["rarity"] != "WCD":
            continue
        k = "v%d" % c["id"]
        rows.append({"key": k, "name": c["name"], "set": c["set"], "num": "", "deck": True})
        if k in cache:
            continue
        year = c["set"][:4]
        last = pc.norm(c["name"]).split()[-1]
        try:
            html = pc.get("/search-products?q=%s&type=prices" % urllib.parse.quote("%s world championship deck %s" % (year, c["name"])))
        except pc.Error as e:
            print("PriceCharting deck search failed:", e)
            continue
        hit = None
        for slug, uri in re.findall(r'(?:https://www\.pricecharting\.com)?/game/([^/"]+)/([^/"]+)"', html):
            slug, uri = slug.replace("&amp;", "&"), uri.replace("&amp;", "&")
            if "world-championship" in slug and year in slug and "deck" in uri and last in uri.replace("-", " "):
                hit = {"c": slug, "u": uri, "id": None, "n": "%s World Championship Deck: %s" % (year, c["name"])}
                break
        cache[k] = hit or {"miss": "no deck product on PriceCharting"}
    return rows


def album_rows(cache):
    """The Japanese album's cards. Each TCGplayer set is matched to one PriceCharting set once
    (goals/pc-album-sets.json), found by searching for two of its cards."""
    import urllib.parse
    sets = load_json(ALBUM_SETS, {})
    cards = load_json(SITE / "cards.json", {"cards": []})["cards"]
    by_set = collections.defaultdict(list)
    for c in cards:
        by_set[c["set"]].append(c)
    for name, cs in by_set.items():
        if name in sets:
            continue
        votes = collections.Counter()
        for c in sorted(cs, key=lambda c: -(c.get("market") or 0))[:3]:
            q = "%s %s japanese" % (clean_name(c["name"]), pc.norm_num(c["num"]))
            try:
                html = pc.get("/search-products?q=%s&type=prices" % urllib.parse.quote(q))
            except pc.Error:
                continue
            canon = re.findall(r'<link rel="canonical" href="https://www\.pricecharting\.com/game/([^/"]+)/', html)
            found = canon or re.findall(r'href="(?:https://www\.pricecharting\.com)?/game/(pokemon-japanese-[^/"]+)/', html)
            for slug in dict.fromkeys(found):
                if slug.startswith("pokemon-japanese-"):
                    votes[slug.replace("&amp;", "&")] += 1
        sets[name] = votes.most_common(1)[0][0] if votes else ""
        print("album set", name, "->", sets[name] or "not found", flush=True)
    ALBUM_SETS.write_text(json.dumps(sets, ensure_ascii=False, indent=0, sort_keys=True) + "\n")
    return [{"key": "j%d" % c["id"], "name": c["name"], "set": c["set"], "num": c["num"], "edition": "",
             "slug": ("search:" + sets[c["set"]]) if sets.get(c["set"]) in BIG else sets.get(c["set"]) or None}
            for c in cards]


def extra_rows():
    return [dict(r, lang=r.get("lang", ""), edition=r.get("edition", "")) for r in load_json(EXTRA, [])]


def link_vintage(cards):
    """Checklist rows the vintage binder already has: {row key: vintage card id}."""
    by, by_num = collections.defaultdict(list), collections.defaultdict(list)
    for c in vintage_cards():
        if c["rarity"] in VINTAGE_GROUPS:
            by[(set_key(c["set"]), pricecharting_key(c["name"]))].append(c)
            by_num[(set_key(c["set"]), pc.norm_num(c["num"]))].append(c)
    out = {}
    for r in cards:
        if r["theme"] not in VINTAGE_THEMES:
            continue
        hits = by.get((set_key(r["set"]), pricecharting_key(r["name"])), [])
        if not hits:  # "Deoxys ex" is "Deoxys ex (Speed Forme)", "Kyogre ex" is "Kyogre ex (Nintendo Power Magazine)"
            hits = [c for c in by_num.get((set_key(r["set"]), pc.norm_num(r["num"])), [])
                    if pricecharting_key(r["name"]) in pricecharting_key(c["name"])]
        if len(hits) > 1:  # POP holo and non-holo, or two Deoxys forms: the number decides
            hits = [c for c in hits if pc.norm_num(c["num"]) == pc.norm_num(r["num"])] or hits[:1]
        if hits:
            out[r["key"]] = hits[0]["id"]
    return out


def pricecharting_key(name):
    return pc.name_key(clean_name(name))


def month_change(months, back):
    u = (months or {}).get("u") or []
    if len(u) <= back or not u[-1 - back][1]:
        return None
    return round((u[-1][1] - u[-1 - back][1]) / u[-1 - back][1] * 100, 1)


def pc_fields(m, prices, hist):
    if not m or not m.get("u"):
        return None
    k = "%s/%s" % (m["c"], m["u"])
    p = prices.get(k, {})
    months = hist["items"].get(k)
    full = p.get("full") or {}
    g6, g5, _ = (hist.get("guide") or {}).get(k) or [None, None, None]   # last card page read
    return {"k": k, "url": "%s/game/%s/%s" % (pc.BASE, m["c"], m["u"]), "name": m.get("n") or p.get("name"),
            "img": (p.get("img") or "").replace("/60.jpg", "/240.jpg"), "u": p.get("u"), "g9": p.get("g9"), "p10": p.get("p10"),
            "g5": full.get("Grade 5", g5), "g6": full.get("Grade 6", g6),
            "t30": month_change(months, 1), "t365": month_change(months, 12)}


def build_site(prices, hist, fetched):
    chk = json.loads(CHECKLIST.read_text())
    cache = load_json(MAP, {})
    vlink = link_vintage(chk["cards"])
    jp = {c["id"]: c for c in load_json(SITE / "cards.json", {"cards": []})["cards"]}
    ct = load_json(CT_RAW, None)
    rows = []
    for r in chk["cards"] + extra_rows():
        if r["theme"] in HIDDEN:
            continue
        row = dict(r)
        if r["key"] in vlink:
            row["v"] = vlink[r["key"]]
        jp_hit = [c for c in jp.values() if r["theme"] == "Japanese alternate art"
                  and pricecharting_key(c["name"]) == pricecharting_key(r["name"]) and pc.norm_num(c["num"]) == pc.norm_num(r["num"])]
        if jp_hit:
            row["j"] = jp_hit[0]["id"]
        row["pc"] = pc_fields(cache.get(r["key"]), prices, hist)
        if not row["pc"]:
            row["miss"] = (cache.get(r["key"]) or {}).get("miss", "not looked up yet")
        if ct and r["lang"] == "Italian":
            row["ct"] = cardtrader.site_fields(ct["cards"].get(r["key"]))
        rows.append(row)
    sealed = []
    for s in chk["sealed"]:
        row = dict(s)
        row["pc"] = pc_fields(cache.get(s["key"]), prices, hist)
        sealed.append(row)
    vpc, apc = {}, {}
    for c in vintage_cards():
        f = pc_fields(cache.get("v%d" % c["id"]), prices, hist)
        if f:
            vpc[c["id"]] = f
    for c in load_json(SITE / "cards.json", {"cards": []})["cards"]:
        f = pc_fields(cache.get("j%d" % c["id"]), prices, hist)
        if f:
            apc[c["id"]] = f
    (DATA / "pc_album.json").write_text(json.dumps(apc, separators=(",", ":")))
    meta = {"fetched": fetched, "source": chk.get("source"), "notes": chk.get("notes", {}),
            "priced": sum(1 for r in rows if r["pc"] and r["pc"]["u"] is not None),
            "ct": ct["meta"]["fetched"] if ct else None}
    (SITE / "goals.json").write_text(json.dumps({"meta": meta, "cards": rows, "sealed": sealed}, ensure_ascii=False,
                                                separators=(",", ":")))
    (DATA / "pc_vintage.json").write_text(json.dumps(vpc, separators=(",", ":")))
    # one point a day for every priced product, next to the monthly history
    today = (fetched or "")[:10]
    if today:
        days = hist.setdefault("days", [])
        if not days or days[-1] != today:
            days.append(today)
        n = len(days)
        d = hist.setdefault("d", {})
        used = {"%s/%s" % (m["c"], m["u"]) for m in cache.values() if m.get("u")}
        for k in [k for k in d if k not in used]:
            del d[k]
        for k, p in prices.items():
            if k not in used:
                continue
            arr = d.setdefault(k, [])
            arr.extend([None] * (n - len(arr)))
            arr[n - 1] = p.get("u")
    HIST.write_text(json.dumps(hist, separators=(",", ":")))
    print("goals: %d cards, %d with a PriceCharting price, %d sealed; vintage priced %d; album priced %d" % (
        len(rows), meta["priced"], len(sealed), len(vpc), len(apc)))


def fetch_cardtrader(cards):
    it = [{"id": r["key"], "name": r["name"], "num": r["num"], "set": r["set"], "code": "",
           "first_edition": "1st" in r["edition"]}
          for r in cards if r["lang"] == "Italian" and r["set"] in CT_EXPANSIONS]
    try:
        cardtrader.run(it, CT_RAW, "it", CT_EXPANSIONS, budget=240)
    except Exception as e:  # never break the daily job over the extra source
        print("CardTrader goals: unexpected %s (%s); skipped, file unchanged." % (type(e).__name__, e))


def main():
    chk = json.loads(CHECKLIST.read_text())
    if "--build" in sys.argv:
        raw = load_json(RAW, {"prices": {}, "fetched": None})
        return build_site(raw["prices"], load_history(), raw["fetched"])
    n = int(sys.argv[sys.argv.index("--history") + 1]) if "--history" in sys.argv else 150
    cache = load_json(MAP, {})
    rows = [r for r in chk["cards"] + extra_rows() if r["theme"] not in VINTAGE_THEMES and r["theme"] not in HIDDEN]
    rows += vintage_rows() + album_rows(cache)
    rows += [{"key": s["key"], "name": "Booster Pack", "set": s["expansion"], "num": "", "sealed": s}
             for s in chk["sealed"] if s["lang"] == "English"]
    map_rows([r for r in rows if not r.get("sealed")], cache)
    map_sealed([r for r in rows if r.get("sealed")], cache)
    rows += deck_rows(cache)
    MAP.write_text(json.dumps(cache, ensure_ascii=False, indent=0, sort_keys=True) + "\n")
    if "--map-only" in sys.argv:
        miss = collections.Counter(v.get("miss", "")[:40] for v in cache.values() if "miss" in v)
        print("mapped %d of %d" % (sum(1 for v in cache.values() if v.get("u")), len(cache)), dict(miss))
        return
    prices, hist = pull(rows, cache, n)
    mapped = {"%s/%s" % (m["c"], m["u"]) for m in cache.values() if m.get("u")}
    if len(mapped & set(prices)) < 0.6 * len(mapped):  # PriceCharting blocked or down: keep yesterday's files
        raise SystemExit("goals: only %d of %d PriceCharting prices; site files unchanged." % (len(mapped & set(prices)), len(mapped)))
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    RAW.write_text(json.dumps({"fetched": stamp, "prices": prices}, separators=(",", ":")))
    if "--no-ct" not in sys.argv:
        fetch_cardtrader(chk["cards"])
    build_site(prices, hist, stamp)


def map_sealed(rows, cache):
    """English booster packs: the set's 'Booster Pack' product, Unlimited first, the named artwork if any."""
    consoles = {}
    for r in rows:
        if r["key"] in cache:
            continue
        slug = SETS.get(set_key(r["set"]))
        if not slug or slug.startswith("search:"):
            cache[r["key"]] = {"miss": "no PriceCharting set"}
            continue
        if slug not in consoles:
            consoles[slug] = pc.console(slug)
        art = (r["sealed"]["art"] or "").lower()
        packs = [p for p in consoles[slug] if "booster pack" in p["name"].lower() and "box" not in p["name"].lower()]
        if art and art != "any":
            packs = [p for p in packs if art in p["name"].lower()] or packs
        packs.sort(key=lambda p: ("1st edition" in p["name"].lower(), "unlimited" not in p["name"].lower(), len(p["name"])))
        cache[r["key"]] = {"c": slug, "u": packs[0]["uri"], "id": packs[0]["id"], "n": packs[0]["name"]} if packs \
            else {"miss": "no booster pack on PriceCharting"}


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # never break the daily job; yesterday's files stay
        print("goals: unexpected %s (%s); site files unchanged." % (type(e).__name__, e))
        raise SystemExit(1)
