# BabuEat

An Android app that plans 1 to 7 days of meals within a peso budget, using official Philippine prices.

The full design is in [docs/BLUEPRINT.md](docs/BLUEPRINT.md). The app itself is not built yet; this repository currently holds the design, the price data, and the budget and allergy code.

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

The script stops if an ingredient matches no row or several rows. Fix `data/ingredients.csv`, never the price.

## Run the tests

You need Node 24 or newer.

```
node --test "supabase/functions/_shared/*.test.ts"
```

## Files

| Path | Purpose |
|---|---|
| `data/ingredients.csv` | Each ingredient, how it is sold, its allergens, and its row in the PDF |
| `data/prices/sources.csv` | The reports in use |
| `data/prices/raw/` | Everything read from each PDF |
| `data/prices/official_prices.csv` | The prices the app will use |
| `supabase/functions/_shared/budget.ts` | Price order, allergy checks and plan cost |

Allergen tags on packaged food are deliberately broad and were not read from labels. Always check the package.
