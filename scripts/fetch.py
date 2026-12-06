"""Pull every Japanese Special Art Rare and Art Rare card from TCGplayer search,
with the cheapest Near Mint / Lightly Played Japanese listings for each card.
Also pulls Character Super Rare, Character Rare, Ultra Rare (gold cards), and
Super Rare and Hyper Rare (where the Sword & Shield alt arts are filed).

Writes data/raw_sar.json, raw_ar.json, raw_csr.json, raw_chr.json, raw_ur.json,
raw_sr.json and raw_hr.json. Exits non-zero on any failure,
so the daily job keeps yesterday's prices instead of publishing a broken file.
"""
import json, time, subprocess, pathlib, datetime, urllib.parse

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
URL = "https://mp-search-api.tcgplayer.com/v1/search/request?q=%s&isList=false"


def post(url, body):
    """POST with curl (Python's urllib gets a 403 from the TCGplayer edge)."""
    for attempt in range(5):
        r = subprocess.run(["curl", "-s", "-m", "40", "-X", "POST", url,
                            "-H", "Content-Type: application/json", "-H", "User-Agent: Mozilla/5.0",
                            "-H", "Origin: https://www.tcgplayer.com", "-H", "Referer: https://www.tcgplayer.com/",
                            "-d", json.dumps(body)], capture_output=True, text=True)
        try:
            return json.loads(r.stdout)
        except Exception:
            print("retry", attempt, r.stdout[:200])
            time.sleep(10 * (attempt + 1))
    raise SystemExit("TCGplayer did not answer: " + url)


NAME_ASC = {"field": "product-sorting-name", "order": "asc"}
NAME_DESC = {"field": "product-sorting-name", "order": "desc"}


def search(q, rarity=None, sort=None, set_url=None):
    """One full pass over the result pages (the API returns at most 50 per page)."""
    items, start = [], 0
    while True:
        term = {"productLineName": ["pokemon-japan"]}
        if rarity:
            term["rarityName"] = [rarity]
        if set_url:
            term["setName"] = [set_url]
        body = {"algorithm": "sales_dismax", "from": start, "size": 50,
                "filters": {"term": term, "range": {}, "match": {}},
                "listingSearch": {"context": {"cart": {}},
                                  # Standard listings only: "custom" photo listings are often
                                  # misfiled (e.g. a Chinese print under the Japanese card) and
                                  # can't be added to the cart by SKU.
                                  "filters": {"term": {"sellerStatus": "Live", "channelId": 0,
                                                       "condition": ["Near Mint", "Lightly Played"],
                                                       "language": ["Japanese"], "listingType": ["standard"]},
                                              "range": {"quantity": {"gte": 1}},
                                              "exclude": {"channelExclusion": 0}}},
                "context": {"cart": {}, "shippingCountry": "US", "userProfile": {}},
                "settings": {"useFuzzySearch": True, "didYouMean": {}}, "sort": sort or {}}
        r = post(URL % q, body)["results"][0]
        page = r["results"]
        items += page
        start += 50
        print(q or rarity, min(start, r["totalResults"]), "/", r["totalResults"])
        if not page or start >= r["totalResults"]:
            return items, r["totalResults"]
        time.sleep(1)


def save(name, total, products):
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    DATA.mkdir(exist_ok=True)
    (DATA / name).write_text(json.dumps({"fetched": stamp, "total": total, "products": products}))
    print("saved", name, len(products), "of", total, stamp)


def pull(rarity, extra=()):
    """Every card of one rarity. Page order can shift between requests, so a
    single pass may skip a card; repeat with other sort orders until none is missing."""
    found, total = {}, 0
    for sort in (NAME_ASC, NAME_DESC, None, NAME_ASC):
        items, total = search("", rarity, sort)
        found.update({int(p["productId"]): p for p in items + list(extra) if p.get("rarityName") == rarity})
        if len(found) >= total:
            break
    if len(found) < total:
        raise SystemExit("%s: got %d of %d cards" % (rarity, len(found), total))
    return total, list(found.values())


if __name__ == "__main__":
    # Scarlet & Violet era (and VSTAR Universe): Special Art Rare and Art Rare.
    # Special Art Rare also merges the text search from the original link.
    by_query, _ = search("special%20art%20rare", None, NAME_ASC)
    save("raw_sar.json", *pull("Special Art Rare", by_query))
    save("raw_ar.json", *pull("Art Rare"))
    # Sword & Shield era: the trainer-and-Pokemon art cards (CSR and CHR).
    save("raw_csr.json", *pull("Character Super Rare"))
    save("raw_chr.json", *pull("Character Rare"))
    # Gold cards (Ultra Rare) are not pulled: they are not art cards.
    # Sword & Shield alt arts have no rarity of their own: TCGplayer files V alt arts
    # as Super Rare and VMAX alt arts as Hyper Rare, next to the regular full arts
    # and rainbows. build.py picks the alt arts out of these two pulls.
    save("raw_sr.json", *pull("Super Rare"))
    save("raw_hr.json", *pull("Hyper Rare"))
    # Alt arts filed as promos (build.PROMO_ALT_ARTS), found by name.
    import build
    promos = {}
    for pid, name in build.PROMO_ALT_ARTS.items():
        items, _ = search(urllib.parse.quote(name))
        promos.update({int(p["productId"]): p for p in items if int(p["productId"]) == pid})
    if len(promos) < len(build.PROMO_ALT_ARTS):
        raise SystemExit("promo alt arts: got %d of %d" % (len(promos), len(build.PROMO_ALT_ARTS)))
    save("raw_promo_sa.json", len(promos), list(promos.values()))
    # Secret arts TCGplayer files as Common: Start Deck 100 Battle Collection 743/742 to 766/742
    # (Mega Feraligatr ex, Mega Meganium ex...). build.SECRET_SETS says where each set's main list ends.
    secrets = {}
    for set_url, last in build.SECRET_SETS.items():
        for sort in (NAME_ASC, NAME_DESC):
            items, _ = search("", None, sort, set_url)
            secrets.update({int(p["productId"]): p for p in items if build.secret_number(p, last)})
    if len(secrets) < build.SECRET_MIN:
        raise SystemExit("secret arts: got %d, expected %d+" % (len(secrets), build.SECRET_MIN))
    save("raw_secret.json", len(secrets), list(secrets.values()))
