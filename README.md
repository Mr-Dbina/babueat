# BabuEat

An Android app that plans 1 to 7 days of meals within a peso budget, using official Philippine prices.

The full design is in [docs/BLUEPRINT.md](docs/BLUEPRINT.md). This repository holds the design, the price data, the budget and allergy code, and the app with accounts and shared households.

## Open the app on an Android phone

You need Node 24 or newer and a phone with USB debugging turned on.

1. Run `npm install`.
2. Connect the phone by USB and allow debugging when it asks.
3. Run `npm run android`. It installs Expo Go if needed and opens the app.

If another project already uses port 8081, run `npm run android -- --port 8090`.

Expo Go shows its own icon on the home screen. The BabuEat icon appears only in a real build.

## Where prices come from

| Source | Covers |
|---|---|
| [DA Daily Price Index](https://www.da.gov.ph/price-monitoring/) | Metro Manila palengke averages |
| [DTI Suggested Retail Prices](https://www.dti.gov.ph/dti-consumer-space/dti-latest-srps-basic-necessities-prime-commodities) | Supermarket items, nationwide |

The original PDFs are in `data/prices/pdf`, so any price can be checked.

## Update the prices

You need [uv](https://docs.astral.sh/uv/).

1. Save the new PDF in `data/prices/pdf`.
2. Edit its row in `data/prices/sources.csv`: `id`, `report_date`, `pdf` and `url`. Keep `da-` or `dti-` at the start of the `id`.
3. Run the import:

   ```
   uv run --no-project --with pdfplumber python scripts/import_prices.py
   ```

4. Compare `data/prices/official_prices.csv` with the PDF. The `pdf_page` column says where to look.
5. Run `node scripts/build_seed.ts` to update `supabase/seed.sql`, which loads the database.

The script stops if an ingredient matches no row or several rows. Fix `data/ingredients.csv`, never the price.

## Run the tests

You need Node 24 or newer.

```
npm test
npm run typecheck
npm run lint
```

`npm run test:rls` checks that one household cannot reach another's data. It uses the live Supabase project, so copy `.env.example` to `.env.local` and fill it in first. It makes two test accounts and deletes them at the end.

## Files

| Path | Purpose |
|---|---|
| `data/ingredients.csv` | Each ingredient, how it is sold, its allergens, and its row in the PDF |
| `data/prices/sources.csv` | The reports in use |
| `data/prices/raw/` | Everything read from each PDF |
| `data/prices/official_prices.csv` | The prices the app will use |
| `supabase/functions/_shared/budget.ts` | Price order, allergy checks and plan cost |
| `supabase/migrations/` | Tables, security rules and invite codes |
| `supabase/seed.sql` | Loads the prices. Made by `scripts/build_seed.ts` |
| `src/app/` | Screens. `controls.tsx` shows every control and works only in development |
| `src/screens/` | Screens used by the routes in `src/app/`. `index.tsx` chooses between most of them, by account state |
| `src/components/` | The app's own controls, UI-1 to UI-7 in the blueprint |
| `src/theme.ts` | Colours and font names |
| `assets/` | App icon and login art |

Allergen tags on packaged food are deliberately broad and were not read from labels. Always check the package.
