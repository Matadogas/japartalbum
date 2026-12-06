"""PriceCharting price guide and price history, for the goals tracker and the vintage binder.

PriceCharting has no free API, so this reads its public pages, about one request a second
(robots.txt allows /console and /game):
- a set page as JSON (?format=json, 150 products, then &cursor=N for 50 more each):
  price1 = Ungraded, price2 = PSA 10, price3 = Grade 9, for every card in the set;
- a card page (about 50 KB compressed): the full price guide (Ungraded, Grade 1 to 10, PSA 10 ...)
  and VGPC.chart_data, one point a month for six years:
  used = Ungraded, cib = Grade 7, new = Grade 8, graded = Grade 9, boxonly = Grade 9.5, manualonly = PSA 10.
PriceCharting lists English, Japanese, Chinese and Korean cards. It has no Italian cards.
"""
import json, re, subprocess, time, unicodedata, urllib.parse

BASE = "https://www.pricecharting.com"
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36"
GAP = 1.0            # seconds between requests
_last = [0.0]


class Error(Exception):
    pass


def get(path, tries=4):
    """GET a PriceCharting path (or full URL). Retries 429 and 5xx with a growing wait."""
    url = path if path.startswith("http") else BASE + path
    for attempt in range(tries):
        wait = GAP - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()
        r = subprocess.run(["curl", "-s", "-L", "--compressed", "-A", UA, "--max-time", "40", "-w", "\n%{http_code}", url],
                           capture_output=True, text=True)
        body, _, code = r.stdout.rpartition("\n")
        if code == "200":
            return body
        if code in ("404", "400"):
            raise Error("%s %s" % (code, url))
        time.sleep(5 * (attempt + 1))
    raise Error("no answer from %s" % url)


def money(s):
    """'$1,234.56' -> 1234.56; '' or '-' -> None."""
    s = (s or "").replace("$", "").replace(",", "").strip()
    try:
        return round(float(s), 2) if s else None
    except ValueError:
        return None


def console(slug):
    """Every product in one PriceCharting set: [{id, uri, name, img, u, g9, p10}]."""
    q = urllib.parse.quote(slug, safe="-")
    found, cursor = {}, 0
    while True:
        page = json.loads(get("/console/%s?format=json%s" % (q, "&cursor=%d" % cursor if cursor else "")))
        new = [p for p in page.get("products") or [] if p["id"] not in found]
        for p in new:
            found[p["id"]] = {"id": int(p["id"]), "uri": p["productUri"], "name": p["productName"],
                              "img": p.get("imageUri") or "", "u": money(p.get("price1")),
                              "p10": money(p.get("price2")), "g9": money(p.get("price3"))}
        if not new or len(page.get("products") or []) < 50:
            break
        cursor = len(found)
    return list(found.values())


CHART_KEYS = {"used": "u", "cib": "g7", "new": "g8", "graded": "g9", "boxonly": "g95", "manualonly": "p10"}


def card_page(slug, uri):
    """{'full': {'Ungraded': 675.0, 'Grade 5': ..., 'PSA 10': ...}, 'months': {'u': [[YYYY-MM, dollars]], ...}}"""
    html = get("/game/%s/%s" % (urllib.parse.quote(slug, safe="-"), urllib.parse.quote(uri, safe="-")))
    full = {}
    m = re.search(r'id="full-prices"(.*?)</table>', html, re.S)
    if m:
        for label, price in re.findall(r"<td>\s*([^<]+?)\s*</td>\s*<td[^>]*>\s*([^<]*?)\s*</td>", m.group(1)):
            full[label.strip()] = money(price)
    months = {}
    m = re.search(r"VGPC\.chart_data = (\{.*?\});", html, re.S)
    if m:
        for k, pts in json.loads(m.group(1)).items():
            if k in CHART_KEYS:
                months[CHART_KEYS[k]] = [[time.strftime("%Y-%m", time.gmtime(ms / 1000)), round(c / 100, 2)]
                                         for ms, c in pts if c]
    # Grade 5 and Grade 6 have no chart: build monthly points from the page's recent sales (about 30 each).
    for key, cls in (("g5", "completed-auctions-grade-five"), ("g6", "completed-auctions-grade-six")):
        i = html.find('class="%s' % cls)
        if i < 0:
            continue
        table = html[i:html.find("</table>", i)]
        sales = re.findall(r'class="date"[^>]*>\s*(\d{4}-\d{2})-\d{2}.*?class="js-price"[^>]*>\s*([^<]+)<', table, re.S)
        by_month = {}
        for month, price in sales:
            v = money(price)
            if v:
                by_month.setdefault(month, []).append(v)
        if by_month:
            months[key] = [[m, round(sorted(v)[len(v) // 2], 2)] for m, v in sorted(by_month.items())]
    img = re.search(r'https://storage\.googleapis\.com/images\.pricecharting\.com/[^"/]+/\d+\.jpg', html)
    name = re.search(r'<h1[^>]*id="product_name"[^>]*>\s*([^<]+)', html)
    return {"full": full, "months": months, "img": img.group(0) if img else "",
            "name": " ".join(name.group(1).split()) if name else ""}


# ---- matching a card to a PriceCharting product ---------------------------------------------

# Brackets that name the normal print of a card on PriceCharting ("Dark Dragonite [Holo] #5").
PLAIN_TAGS = {"holo", "gold star", "delta species", "crystal", "shining", "corocoro", "ex"}


def norm(s):
    s = unicodedata.normalize("NFKD", (s or "").replace("\u2019", "'")).encode("ascii", "ignore").decode().lower()
    s = s.replace("&", " and ").replace("\u2605", " star ")
    return " ".join(re.sub(r"[^a-z0-9' ]", " ", s).split())


def parse_name(name):
    """'Dark Charizard [1st Edition] #4' -> ('dark charizard', ['1st edition'], '4')."""
    num = ""
    m = re.search(r"\s#\s*([^\s#]+)\s*$", name)
    if m:
        num, name = m.group(1), name[:m.start()]
    tags = [t.strip().lower() for t in re.findall(r"\[([^\]]+)\]", name)]
    base = norm(re.sub(r"\[[^\]]*\]", " ", name))
    return base, tags, num


def norm_num(n):
    """'51/102' -> '51', 'SV076/SV122' -> 'sv76', 'XY163' -> 'xy163', 'Dex 130' -> '130', '286/SM-P' -> '286'."""
    s = str(n or "").strip().lower().replace("dex", "").strip()
    s = s.split("/")[0].strip()
    m = re.match(r"([a-z]*)0*(\d+)([a-z]*)$", s)
    return (m.group(1) + m.group(2) + m.group(3)) if m else s


def name_key(s):
    """Name words that must agree: drops 'ex', 'star', 'delta', the star and delta signs, and 'pokemon'."""
    s = norm(s).replace("'s", "s").replace("imposter", "impostor")   # PriceCharting spells it both ways
    s = re.sub(r"\be4\b", "4", s)   # TCGplayer "Alakazam E4 Lv.X" is PriceCharting "Alakazam 4 LV.X"
    words = [w for w in s.split() if w not in ("ex", "star", "delta", "species", "d", "pokemon")]
    return " ".join(words)


def match(products, name, number, edition="", want_tags=()):
    """Best PriceCharting product for one card, or (None, why)."""
    num = norm_num(number)
    first = "1st" in (edition or "").lower()
    cands = []
    for p in products:
        base, tags, pnum = parse_name(p["name"])
        a, b = name_key(name), name_key(base)
        if num and pnum and norm_num(pnum) != num:
            continue
        if num and not pnum and a != b:   # old Japanese sets: some products carry no number, so the name decides
            continue
        if not (a == b or (a and b and (a in b or b in a))):
            continue
        if first != ("1st edition" in tags):
            continue
        extra = [t for t in tags if t not in PLAIN_TAGS and t != "1st edition" and t not in want_tags]
        cands.append((len(extra), 0 if a == b else 1, -(p["u"] or 0), p))
    if not cands:
        return None, "no product #%s named %s%s" % (number, name, " (1st Edition)" if first else "")
    cands.sort(key=lambda c: c[:3])
    return cands[0][3], None
