"""Turn the owner's Pokemon.xlsx checklist into goals/checklist.json.

Run on the Mac when the owner sends a new workbook:  python3 scripts/goals_import.py <Pokemon.xlsx>
The Status column is left out on purpose: the repo and the site are public, and what the
owner owns stays in his browser. Each row gets a stable key from its own fields.
"""
import hashlib, json, pathlib, re, sys

import openpyxl

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "goals" / "checklist.json"


def key(*parts):
    return hashlib.sha1("|".join(str(p or "") for p in parts).encode()).hexdigest()[:10]


def main(path):
    wb = openpyxl.load_workbook(path, data_only=True)
    cards, sealed, seen = [], [], set()
    for theme, name, set_, num, lang, edition, _status in list(wb["Cards"].iter_rows(values_only=True))[1:]:
        if not theme:
            continue
        k = key(theme, name, set_, num, lang, edition)
        if k in seen:
            raise SystemExit("duplicate row: %s %s %s %s" % (theme, name, set_, num))
        seen.add(k)
        cards.append({"key": k, "theme": theme, "name": name, "set": set_, "num": str(num or ""),
                      "lang": lang or "", "edition": edition or ""})
    for theme, expansion, art, lang, edition, _status in list(wb["Sealed"].iter_rows(values_only=True))[1:]:
        if not theme:
            continue
        k = key(theme, expansion, art, lang, edition)
        seen.add(k)
        sealed.append({"key": k, "theme": theme, "expansion": expansion, "art": art or "Any",
                       "lang": lang or "", "edition": edition or ""})
    notes = {t: n for t, n in list(wb["Scope"].iter_rows(values_only=True))[1:] if t}
    OUT.parent.mkdir(exist_ok=True)
    source = re.sub(r"^[0-9a-f]{32}_", "", pathlib.Path(path).name)   # uploads carry a hash prefix
    OUT.write_text(json.dumps({"source": source, "cards": cards, "sealed": sealed, "notes": notes},
                              ensure_ascii=False, indent=1) + "\n")
    print("wrote", OUT, len(cards), "cards,", len(sealed), "sealed rows")


if __name__ == "__main__":
    main(sys.argv[1])
