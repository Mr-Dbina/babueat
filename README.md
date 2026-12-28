# BabuEat

An Android app that plans 1 to 7 days of meals within a peso budget, using official Philippine prices.

The full design is in [docs/BLUEPRINT.md](docs/BLUEPRINT.md). This repository holds the design, the price data, the budget and allergy code, and the app. Each account is private to one person.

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

The phone's location decides which region's prices come first. Only Metro Manila and nationwide reports are loaded now.

## Update the prices

You need [uv](https://docs.astral.sh/uv/).

1. Save the new PDF in `data/prices/pdf`.
2. Edit its row in `data/prices/sources.csv`: `id`, `report_date`, `pdf` and `url`. Keep `da-` or `dti-` at the start of the `id`.
3. Run the import:

   ```
   uv run --no-project --with pdfplumber python scripts/import_prices.py
   ```

4. Compare `data/prices/official_prices.csv` with the PDF. The `pdf_page` column says where to look.
5. Run `node scripts/build_seed.ts` to update `supabase/seed.sql`.
6. Load it into the live project: `supabase db query --remote -f supabase/seed.sql`.

The script stops if an ingredient matches no row or several rows. Fix `data/ingredients.csv`, never the price.

## Run the tests

You need Node 24 or newer.

```
npm test
npm run typecheck
npm run lint
```

`npm run test:rls` checks that one account cannot reach another's data. It uses the live Supabase project, so copy `.env.example` to `.env.local` and fill it in first. It needs all three functions on the server, makes a few test accounts and deletes them at the end. It does not use Groq.

Two options use Groq:

- `npm run test:rls -- --live` runs only one plan for 1 day, one recipe and one swap. It takes about 2 minutes, because it waits for Groq's limit for one minute.
- `npm run test:rls -- --plans` runs everything, with plans for 1, 3 and 7 days, a recipe and a swap. It takes about 5 minutes.

## Put the server code online

You need the Supabase account that owns the project. `GROQ_API_KEY` goes in the dashboard under Edge Functions > Secrets, never in a file here.

```
supabase login
supabase link --project-ref hfgrwayzvkekjvaoqoxr
supabase db push --remote
supabase functions deploy generate-plan get-recipe save-price
```

After a change to a food, a macro or a gym meal in `data/`, run `node scripts/build_seed.ts`, then `node --env-file=.env.local scripts/load_catalog.ts`. The second one updates the live project and never writes a price.

## Backup and update

The APK is built by EAS in the Expo account `nickhos`. EAS makes `android/` again from `app.json` for each build, so change `app.json` and never the local `android/` folder.

### Before the first build

The EAS environment `preview` holds these three variables and nothing else. Check with `eas env:list preview`.

- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`: the ID of the "Web application" client in Google Cloud, not the Android one

They end up inside the APK, where anyone can read them. Never add `SUPABASE_SECRET_KEY`, `GROQ_API_KEY` or Google's client secret to EAS.

### Build

```
eas build --platform android --profile preview
```

On the first build, let EAS make a new Android keystore. The free plan has a limited number of builds, so run the tests first.

### Back up the signing key, right after the first build

Android installs an update over the app only when both APKs are signed with the same key. If the key is lost, everyone must uninstall BabuEat first.

1. Run `eas credentials --platform android` and choose the `preview` profile.
2. Open the keystore menu and download the existing keystore.
3. Move the file out of this folder at once, to a private place such as `C:\Users\chris\babueat-backups\`, and keep a second copy on another device.
4. Save its passwords and key alias in a password manager.
5. Run `git status`. No keystore and no `credentials.json` may appear.

Never choose to remove or replace the keystore in EAS.

### Update the app

1. In `app.json`, add 1 to `android.versionCode`. Change `version` too when users should see a new number.
2. Run the tests, then the build command above.
3. Install the new APK over the old one. Do not uninstall the old one. The login must still be there.

An older APK, with a lower `versionCode`, does not install over a newer one.

## Files

| Path | Purpose |
|---|---|
| `data/ingredients.csv` | Each ingredient, how it is sold, its allergens, and its row in the PDF |
| `data/nutrition.csv` | Calories, macros and edible share of each food, with the USDA or label record they come from. `note` says how an estimate was made |
| `data/dishes.json` | The 24 gym meals. `pdf_80kg` is only for the tests |
| `data/prices/sources.csv` | The reports in use |
| `data/prices/raw/` | Everything read from each PDF |
| `data/prices/official_prices.csv` | The prices the app will use |
| `supabase/functions/_shared/budget.ts` | Price order, allergy checks and plan cost |
| `supabase/functions/_shared/dish.ts` | Amounts of a gym meal for a body weight, and its allergy check |
| `supabase/functions/_shared/plan.ts` | The question to Groq, and every check on its answer |
| `supabase/functions/_shared/recipe.ts` | The recipe question to Groq, and the allergy check on every opening |
| `supabase/functions/_shared/price.ts` | Saves a price the user paid and adds up the plan again |
| `supabase/functions/_shared/server.ts` | Login, database and error handling for all three functions |
| `supabase/functions/generate-plan/` | Makes a plan or swaps one meal. Reads and saves through the database |
| `supabase/functions/get-recipe/` | Returns a meal's steps. Groq writes them once, at most 30 new recipes a day for each account |
| `supabase/functions/save-price/` | Saves the price paid. Does not use Groq |
| `supabase/migrations/` | Tables, security rules, the daily limits, and saving a plan or a price |
| `supabase/seed.sql` | Loads the prices. Made by `scripts/build_seed.ts` |
| `src/app/` | Screens. `controls.tsx` shows every control and works only in development |
| `src/screens/` | Screens used by the routes in `src/app/`. `index.tsx` chooses between most of them, by account state |
| `src/components/` | The app's own controls, UI-1 to UI-7 in the blueprint |
| `src/theme.ts` | Colours and font names |
| `assets/` | App icon and login art |

Allergen tags on packaged food are deliberately broad and were not read from labels. Always check the package.
