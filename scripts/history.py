"""Price history for the album.

history.json keeps two kinds of rows per card:
- weekly, from TCGplayer's sales history (backfilled once from a browser):
  w = market price, q = copies sold, l = lowest sale, per week
- daily, from this project's own daily pull:
  d = cheapest Near Mint / Lightly Played copy, m = market price, per day
Prices are stored in cents to keep the file small.
"""
import json

LOW_PCT = 0.03    # a new low must beat the old low by 3% ...
LOW_MIN = 0.50    # ... and by at least 50 cents


def cents(x):
    return None if x is None else int(round(x * 100))


def load(path):
    try:
        h = json.loads(path.read_text())
        h.setdefault("weeks", []); h.setdefault("days", []); h.setdefault("cards", {})
        return h
    except (FileNotFoundError, ValueError):
        return {"weeks": [], "days": [], "cards": {}}


def merge_backfill(h, backfill):
    """Put TCGplayer's weekly sales history (oldest week first) into h."""
    weeks = sorted({b[0] for v in backfill["cards"].values() for b in v["b"]})
    idx = {d: i for i, d in enumerate(weeks)}
    h["weeks"] = weeks
    for cid, v in backfill["cards"].items():
        row = h["cards"].setdefault(str(cid), {})
        w, q, l = [None] * len(weeks), [0] * len(weeks), [None] * len(weeks)
        for date, market, sold, low, _high in v["b"]:
            i = idx[date]
            w[i], q[i], l[i] = cents(market), int(sold or 0), cents(low)
        row["w"], row["q"], row["l"] = w, q, l
    h["backfilled"] = backfill.get("fetched")


def merge_weekly(h, backfill):
    """Add TCGplayer weekly sales history for cards that have none yet.
    Keeps every week already in h: the week list becomes the union, and all
    rows are re-aligned to it, so older and newer backfills can be mixed."""
    new_weeks = {b[0] for v in backfill["cards"].values() for b in v["b"]}
    weeks = sorted(set(h["weeks"]) | new_weeks)
    if weeks != h["weeks"]:
        old = h["weeks"]
        for row in h["cards"].values():
            for key, empty in (("w", None), ("q", 0), ("l", None)):
                if key in row:
                    by_date = dict(zip(old, row[key]))
                    row[key] = [by_date.get(wk, empty) for wk in weeks]
        h["weeks"] = weeks
    idx = {d: i for i, d in enumerate(weeks)}
    added = 0
    for cid, v in backfill["cards"].items():
        row = h["cards"].setdefault(str(cid), {})
        if any(x is not None for x in row.get("w", [])) or not v["b"]:
            continue
        w, q, l = [None] * len(weeks), [0] * len(weeks), [None] * len(weeks)
        for date, market, sold, low, _high in v["b"]:
            i = idx[date]
            w[i], q[i], l[i] = cents(market), int(sold or 0), cents(low)
        row["w"], row["q"], row["l"] = w, q, l
        added += 1
    return added


def add_day(h, today, cards):
    """Add (or, on a re-run the same day, replace) today's daily prices."""
    days = h["days"]
    if days and days[-1] == today:
        pos = len(days) - 1
    else:
        days.append(today)
        pos = len(days) - 1
    n = len(days)
    seen = set()
    for c in cards:
        row = h["cards"].setdefault(str(c["id"]), {})
        for key, val in (("d", cents(c["buy"]["price"]) if c["buy"] else None), ("m", cents(c["market"]))):
            arr = row.setdefault(key, [])
            arr.extend([None] * (n - len(arr)))
            arr[pos] = val
        seen.add(str(c["id"]))
    for cid, row in h["cards"].items():  # cards gone today still line up with the dates
        if cid not in seen:
            for key in ("d", "m"):
                arr = row.setdefault(key, [])
                arr.extend([None] * (n - len(arr)))
                arr[pos] = None


def _pct(now, then):
    return None if not now or not then else round((now - then) / then * 100, 1)


def derive(h, cards):
    """Add trend fields to each card and return today's new lows."""
    lows = []
    for c in cards:
        row = h["cards"].get(str(c["id"]), {})
        w = [x for x in row.get("w", []) if x is not None]
        past_days = [x for x in row.get("d", [])[:-1] if x is not None]
        past_low_sales = [x for x in row.get("l", []) if x]
        now = cents(c["market"])
        # market trend against the weekly history (4 weeks is about 30 days)
        c["t30"] = _pct(now, w[-5]) if len(w) >= 5 else None
        c["t90"] = _pct(now, w[-14]) if len(w) >= 14 else None
        c["t365"] = _pct(now, w[0]) if len(w) >= 40 else None
        q = row.get("q", [])
        c["sold4w"] = sum(q[-4:]) if q else None
        c["low1y"] = min(past_low_sales) / 100 if past_low_sales else None
        if not c["buy"]:
            continue
        price = c["buy"]["price"]
        old = min(past_days + past_low_sales) / 100 if (past_days or past_low_sales) else None
        if old is not None and price < old * (1 - LOW_PCT) and old - price >= LOW_MIN:
            c["newLow"] = round(old, 2)
            lows.append(c)
    lows.sort(key=lambda c: c["newLow"] - c["buy"]["price"], reverse=True)
    return lows


def lows_markdown(lows, site, owner, today):
    if not lows:
        return ""
    lines = ["@%s %d new low price%s on %s." % (owner, len(lows), "" if len(lows) == 1 else "s", today), "",
             "| Card | Set | Now | Grade | Old low | Drop |", "|---|---|---|---|---|---|"]
    grade = {"Near Mint": "NM", "Lightly Played": "LP"}
    for c in lows[:25]:
        p = c["buy"]["price"]
        lines.append("| [%s %s](%salbum.html?card=%d) | %s | [$%.2f](%s) | %s | $%.2f | %d%% |" % (
            c["name"], c["num"], site, c["id"], c["set"], p, c["url"], grade.get(c["buy"]["cond"], c["buy"]["cond"]),
            c["newLow"], round((c["newLow"] - p) / c["newLow"] * 100)))
    if len(lows) > 25:
        lines += ["", "And %d more on the [home page](%s)." % (len(lows) - 25, site)]
    lines += ["", "Old low = lowest cheapest copy on any earlier day, or lowest sale in the last year."]
    return "\n".join(lines) + "\n"
