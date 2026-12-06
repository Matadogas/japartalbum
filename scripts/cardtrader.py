"""Cheapest Japanese CardTrader copy of every card in the album.

Reads the album cards from data/raw_*.json (the TCGplayer pull), finds each
card's CardTrader blueprint, keeps only Japanese copies in Slightly Played or
better, and writes data/raw_cardtrader.json keyed by TCGplayer product id.

CardTrader is an extra source. When the token is missing or the API fails,
this prints why and exits 0 without touching the file, so the daily job goes on.
The token comes from CARDTRADER_TOKEN or .secrets/cardtrader_token and is
never printed.
"""
import collections, datetime, json, os, re, sys, time, unicodedata, urllib.error, urllib.request

import build

DATA = build.DATA
API = "https://api.cardtrader.com/api/v2"
FX_URL = "https://api.frankfurter.app/latest?from=EUR"
TOKEN_FILE = build.ROOT / ".secrets" / "cardtrader_token"
OUT = DATA / "raw_cardtrader.json"
POKEMON = 5            # CardTrader game id
GAP = 0.6              # seconds between calls, so under 2 calls a second
BUDGET = 300           # stop after 5 minutes so the daily job keeps its time
MIN_MATCHED = 0.5      # fewer matched cards than this share means the pull is broken
JAPANESE = "jp"        # CardTrader's pokemon_language value for Japanese prints
ENGLISH = "en"         # ... and for English prints (the vintage binder, scripts/vintage.py)
KEEP_COND = ("Mint", "Near Mint", "Slightly Played")   # Excellent or better
# Seller notes that contradict the listing's own fields.
NOTE_LANG = re.compile(r"chinese|chinois|cinese|chino\b|simplified|traditional|korea|corean|cor[ée]en|\bkor\b|\bkr\b"
                       r"|\bzh\b|\bcn\b|\btw\b|taiwan|中文|简体|繁體|繁体|韓|한국|한글", re.I)
NOTE_NOT_EN = re.compile(r"japan|\bjpn?\b|giappon|japonais|japon[eé]s|日本", re.I)   # English listing, Japanese card
NOTE_GRADED = re.compile(r"\b(psa|bgs|cgc|graad|beckett|sgc|pca|ags|ace)\s*[-:]?\s*(gem\s*m(in)?t\s*)?\d|\bgraded\b|\bslab", re.I)
NOTE_FAKE = re.compile(r"misprint|miscut|proxy|fake|replica|custom|orica|fan.?art|altered", re.I)
NOTE_WEAR = re.compile(r"(?<!slightly )(?<!lightly )(?<!never )played|poor|damag|crease|bent\b|indent|\bdent|scratch", re.I)


class ApiError(Exception):
    pass


def token():
    t = os.environ.get("CARDTRADER_TOKEN", "").strip()
    if not t and TOKEN_FILE.exists():
        t = TOKEN_FILE.read_text().strip()
    return t or None


def get(url, headers, deadline):
    """GET JSON, retrying rate limits and busy answers. Errors name the path, never the token."""
    path = url.replace(API, "")
    for attempt in range(4):
        if time.time() > deadline:
            raise ApiError("time budget of %ds used up at %s" % (BUDGET, path))
        time.sleep(GAP)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=90) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code in (429, 502, 503, 504):  # 503 = expansion still being computed
                time.sleep(min(int(e.headers.get("Retry-After") or 0) or 5 * (attempt + 1), 60))
                continue
            raise ApiError("HTTP %d on %s" % (e.code, path))
        except (urllib.error.URLError, OSError, ValueError) as e:
            print("retry", attempt, path, type(e).__name__)
            time.sleep(5 * (attempt + 1))
    raise ApiError("no answer from %s" % path)


def norm_num(n):
    """'202/184', '202', ' 0202' -> '202'."""
    s = str(n or "").split("/")[0].strip().lower()
    return s.lstrip("0") or ("0" if s else "")


def norm_name(s):
    s = unicodedata.normalize("NFKD", (s or "").replace("\u2019", "'")).encode("ascii", "ignore").decode()
    return " ".join(s.lower().split())


def our_cards():
    """The album cards exactly as build.py makes them."""
    cards = []
    for code, _name, path, _floor in build.RARITIES:
        cards += build.load_group(code, path)[0]
    return cards + build.secret_cards()


def match(cards, blueprints):
    """Pair our cards with blueprints: TCGplayer id first, else collector number.
    Returns ({card id: (blueprint, how)}, [(card, why) left unmatched])."""
    singles = [b for b in blueprints if (b.get("fixed_properties") or {}).get("collector_number")]
    by_tcg, by_num = collections.defaultdict(list), collections.defaultdict(list)
    for b in singles:
        if b.get("tcg_player_id"):
            by_tcg[int(b["tcg_player_id"])].append(b)
        by_num[norm_num(b["fixed_properties"]["collector_number"])].append(b)
    found, left, pending = {}, [], collections.defaultdict(list)
    for c in cards:
        hits = by_tcg.get(c["id"], []) if isinstance(c["id"], int) else []
        if len(hits) == 1:
            found[c["id"]] = (hits[0], "tcgplayer id")
        elif hits:
            left.append((c, "ambiguous: blueprints %s carry this TCGplayer id" % [b["id"] for b in hits]))
    taken = {b["id"] for b, _ in found.values()}
    for c in cards:
        if c["id"] in found or any(x is c for x, _ in left):
            continue
        base, _, variant = c["name"].partition(" (")
        mine = norm_name(base)
        cands = [b for b in by_num.get(norm_num(c["num"]), []) if b["id"] not in taken]
        # A blueprint linked to another TCGplayer product is a different card, unless this card has no
        # TCGplayer id at all (the goals checklist), where only the set, number and name count.
        tcg = isinstance(c["id"], int)
        other = [b for b in cands if b.get("tcg_player_id")] if tcg else []
        cands = [b for b in cands if (not tcg or not b.get("tcg_player_id"))
                 and (mine.startswith(norm_name(b["name"])) or norm_name(b["name"]).startswith(mine))]
        if variant:  # e.g. "(Jumbo)": only a blueprint that names the variant counts
            v = norm_name(variant.rstrip(")"))
            cands = [b for b in cands if v in norm_name("%s %s" % (b["name"], b.get("version") or ""))]
        if len(cands) == 1:
            pending[cands[0]["id"]].append((c, cands[0]))
        elif cands:
            left.append((c, "ambiguous: blueprints %s share number %s" % ([b["id"] for b in cands], c["num"])))
        elif variant:
            left.append((c, "variant (%s not found on CardTrader" % variant))
        elif other:
            left.append((c, "conflict: blueprint %s has number %s but another TCGplayer id" % ([b["id"] for b in other], c["num"])))
        else:
            left.append((c, "no blueprint with number %s" % c["num"]))
    for bid, claims in pending.items():
        if len(claims) == 1:
            found[claims[0][0]["id"]] = (claims[0][1], "set code + number")
        else:
            left += [(c, "ambiguous: blueprint %d also fits %s" % (bid, [x["id"] for x, _ in claims if x is not c]))
                     for c, _ in claims]
    return found, left


def why_dropped(p, lang=JAPANESE):
    """None when the product counts, else the reason it does not."""
    ph = p.get("properties_hash") or {}
    note = p.get("description") or ""
    if ph.get("pokemon_language") != lang:
        return "language"
    if NOTE_LANG.search(note) or (lang == ENGLISH and NOTE_NOT_EN.search(note)):
        return "seller note says another language"
    if ph.get("condition") not in KEEP_COND:
        return "condition"
    if p.get("graded") or NOTE_GRADED.search(note):
        return "graded"
    if ph.get("signed") or ph.get("altered") or NOTE_FAKE.search(note):
        return "signed, altered or misprint"
    if NOTE_WEAR.search(note):
        return "seller note mentions wear"
    if (p.get("quantity") or 0) < 1 or (p.get("bundle_size") or 1) > 1:
        return "quantity"
    return None


def site_fields(e):
    """The c.ct object the site reads, from one entry of raw_cardtrader*.json.
    None when the card has no copy for sale (the site reads c.ct as "has a price")."""
    b = (e or {}).get("best") or {}
    if not b:
        return None
    z = (e.get("zero") or [{}])[0]
    top = e.get("top") or [b]
    return {"price": b.get("price_usd"), "cond": b.get("condition"), "seller": b.get("seller"),
            "country": b.get("country"), "zero": bool(b.get("ct_zero")), "n": e["n"], "url": e["url"],
            # cheapest CardTrader Zero copy and how many there are, for a Zero basket
            "z": z.get("price_usd"), "zn": e.get("n_zero"), "zp": z.get("product_id"),
            # [seller, country, condition, price, CT Zero] for the 3 cheapest copies
            "top": [[k.get("seller"), k.get("country"), k.get("condition"), k.get("price_usd"), bool(k.get("ct_zero"))]
                    for k in top[:3]]}


def to_usd(cents, currency, fx):
    if currency == "USD":
        return round(cents / 100, 2)
    if not fx:
        return None
    rates = fx["rates"]
    if currency == "EUR":
        return round(cents / 100 * rates["USD"], 2)
    if currency in rates:
        return round(cents / 100 / rates[currency] * rates["USD"], 2)
    return None


def run(cards=None, out_file=OUT, lang=JAPANESE, expansions_by_set=None, budget=BUDGET):
    """Japanese album by default. The vintage binder passes its own cards, English,
    and a {TCGplayer set name: CardTrader expansion id} map, since its set codes repeat
    (RR is both Team Rocket Returns and Rising Rivals)."""
    word = {ENGLISH: "English", JAPANESE: "Japanese", "it": "Italian"}.get(lang, lang)
    tok = token()
    if not tok:
        print("CardTrader: no token (CARDTRADER_TOKEN or .secrets/cardtrader_token); skipped, file unchanged.")
        return
    try:
        cards = our_cards() if cards is None else cards
    except (FileNotFoundError, ValueError, KeyError) as e:
        print("CardTrader: no TCGplayer pull to match against (%s); skipped, file unchanged." % e)
        return
    deadline = time.time() + budget
    head = {"Authorization": "Bearer " + tok, "User-Agent": "Mozilla/5.0 (japartalbum price album)",
            "Accept": "application/json"}
    try:
        fx_raw = get(FX_URL, {"User-Agent": "Mozilla/5.0 (japartalbum price album)"}, deadline)
        fx = {"source": "frankfurter.app", "date": fx_raw["date"], "base": "EUR", "rates": fx_raw["rates"]}
    except (ApiError, KeyError) as e:
        print("CardTrader: no exchange rates (%s); only USD prices will count." % e)
        fx = None

    try:
        get(API + "/info", head, deadline)
        expansions = get(API + "/expansions", head, deadline)
        by_code, by_id = collections.defaultdict(list), {}
        for x in expansions:
            if x.get("game_id") == POKEMON:
                by_code[(x.get("code") or "").lower()].append(x)
                by_id[x["id"]] = x
        sets = collections.OrderedDict()
        for c in cards:
            sets.setdefault(c["set"] if expansions_by_set else c["code"], []).append(c)
        found, left, unmatched_sets = {}, [], []
        products, used = {}, []
        for code, group in sets.items():
            if expansions_by_set:
                exp = [by_id[expansions_by_set[code]]] if expansions_by_set.get(code) in by_id else []
            else:
                exp = by_code.get(code.lower(), [])
            if len(exp) != 1:
                unmatched_sets.append({"code": code, "set": group[0]["set"], "cards": len(group),
                                       "why": "no CardTrader Pokemon expansion" if not exp else
                                       "several CardTrader expansions: %s" % [x["id"] for x in exp]})
                continue
            exp = exp[0]
            blueprints = get(API + "/blueprints/export?expansion_id=%d" % exp["id"], head, deadline)
            f, l = match(group, blueprints)
            found.update(f)
            left += l
            listing = get(API + "/marketplace/products?expansion_id=%d" % exp["id"], head, deadline)
            want = {b["id"] for b, _ in f.values()}
            products.update({int(k): v for k, v in listing.items() if int(k) in want})
            used.append({"id": exp["id"], "code": exp["code"], "name": exp["name"], "cards": len(group), "matched": len(f)})
            print("CardTrader", code, exp["name"], "matched %d/%d" % (len(f), len(group)))
    except ApiError as e:
        print("CardTrader: API failed (%s); skipped, file unchanged." % e)
        return

    langs = collections.defaultdict(lambda: {"kept": 0, "dropped": 0})
    dropped, currencies, out = collections.Counter(), collections.Counter(), {}
    for c in cards:
        if c["id"] not in found:
            continue
        b, how = found[c["id"]]
        kept = []
        for p in products.get(b["id"], []):
            plang = str((p.get("properties_hash") or {}).get("pokemon_language"))
            reason = why_dropped(p, lang)
            if reason is None and c.get("first_edition") and not (p.get("properties_hash") or {}).get("first_edition"):
                reason = "not 1st Edition"
            price = p.get("price") or {}
            cents, cur = price.get("cents", p.get("price_cents")), price.get("currency", p.get("price_currency"))
            usd = to_usd(cents, cur, fx) if reason is None and cents is not None else None
            if reason is None and usd is None:
                reason = "no exchange rate" if cents is not None else "no price"
            if reason:
                dropped[reason] += 1
                langs[plang]["dropped"] += 1
                continue
            langs[plang]["kept"] += 1
            currencies[cur] += 1
            u = p.get("user") or {}
            kept.append({"price_usd": usd, "price_orig": round(cents / 100, 2), "currency": cur,
                         "condition": p["properties_hash"]["condition"], "language": plang,
                         "seller": u.get("username"), "country": u.get("country_code"),
                         "ct_zero": bool(u.get("can_sell_via_hub")), "quantity": p.get("quantity"),
                         "product_id": p.get("id")})
        kept.sort(key=lambda k: (k["price_usd"], not k["ct_zero"]))
        zero = [k for k in kept if k["ct_zero"]]
        out[str(c["id"])] = {"blueprint_id": b["id"], "url": "https://www.cardtrader.com/en/cards/%d" % b["id"],
                             "match": how, "n": len(kept), "best": kept[0] if kept else None,
                             # cheapest CardTrader Zero copies: one shipment from the hub for the whole cart
                             "zero": zero[:5], "n_zero": len(zero),
                             # the 3 cheapest copies, so the site can say which seller to look for
                             "top": kept[:3]}

    offered = sum(1 for e in out.values() if e["best"])
    if len(out) < MIN_MATCHED * len(cards) or not offered:
        print("CardTrader: only %d of %d cards matched, %d with an offer; looks broken, file unchanged."
              % (len(out), len(cards), offered))
        return
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    if fx:  # keep only the rates this run could use; prices already in USD need none
        fx = {"source": fx["source"], "date": fx["date"], "base": "EUR", "eur_usd": fx["rates"].get("USD"),
              "rates": {k: fx["rates"][k] for k in sorted(set(currencies) | {"USD"}) if k in fx["rates"]},
              "converted": {k: v for k, v in currencies.items() if k != "USD"}}
    meta = {"fetched": stamp, "fx": fx, "cards": len(cards), "matched": len(out), "with_offer": offered,
            "unmatched_sets": unmatched_sets,
            "unmatched": [{"id": c["id"], "name": c["name"], "num": c["num"], "set": c["set"], "why": why}
                          for c, why in left],
            "match_by": dict(collections.Counter(e["match"] for e in out.values())),
            "languages": dict(sorted(langs.items())), "dropped": dict(dropped.most_common()),
            "currencies": dict(currencies), "expansions": used}
    DATA.mkdir(exist_ok=True)
    meta["language"] = lang
    tmp = out_file.with_suffix(".tmp")
    tmp.write_text(json.dumps({"meta": meta, "cards": out}, separators=(",", ":")))
    os.replace(tmp, out_file)
    print("CardTrader: saved %s, %d of %d cards matched, %d with a %s offer, %s"
          % (out_file.name, len(out), len(cards), offered, word, stamp))
    print("languages kept/dropped:", json.dumps(meta["languages"]))
    print("dropped:", json.dumps(meta["dropped"]))
    for s in unmatched_sets:
        print("unmatched set:", s)
    for u in meta["unmatched"]:
        print("unmatched card:", u)


if __name__ == "__main__":
    try:
        run()
    except Exception as e:  # never break the daily job over the extra source
        print("CardTrader: unexpected %s (%s); skipped, file unchanged." % (type(e).__name__, e))
    sys.exit(0)
