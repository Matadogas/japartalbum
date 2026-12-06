# japartalbum

Live: https://matadogas.github.io/japartalbum/

A collection tracker for Japanese Pokémon art cards on TCGplayer (Pokémon only, no
trainer cards):

- Scarlet & Violet era and VSTAR Universe: Special Art Rare (SAR), Art Rare (AR)
- Sword & Shield era: Character Super Rare (CSR), Character Rare (CHR); CHR also
  includes Sun & Moon's Dream League

Mark the cards you own and see what the rest would cost.

## How it updates

1. Every day a GitHub Action (`.github/workflows/daily.yml`) pulls the cards and the
   cheapest Near Mint or Lightly Played Japanese copy of each from TCGplayer's search.
   New sets show up on their own.
2. It writes `cards.json` to the `data` branch.
3. The page on Netlify reads that file, so Netlify does not redeploy each day.

If a pull looks broken (too few cards or prices), the run fails and yesterday's
prices stay up. GitHub emails you when a run fails.

## Cost

Free. GitHub Actions is free for public repos. Netlify's free plan gives 300 credits a
month and a deploy costs 15, so only page changes deploy there.

## Set up

1. The code lives in a **public** GitHub repo (raw files and Actions are free there).
2. For a refresh right now: Actions tab, "Daily prices", "Run workflow".
3. The `data-url` meta tag in `site/index.html` points at
   `https://raw.githubusercontent.com/Matadogas/japartalbum/data/cards.json`.
4. Netlify imports the repo from GitHub. `netlify.toml` sets everything else.

## Run it on your Mac

```
python3 scripts/fetch.py && python3 scripts/build.py
python3 -m http.server 8787 --bind 127.0.0.1 --directory site
```

Then open http://127.0.0.1:8787.

Your collection is saved in your browser. Use Export and Import to move it.
