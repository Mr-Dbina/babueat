# BabuEat blueprint

Filled from the project template and sized for a small app with one person per account. IDs are used in code reviews and tests.

| Field | Value |
|---|---|
| Product | BabuEat |
| Type | Android app |
| Version | 0.1 |
| Updated | 2026-12-27 |
| Status | Building |

## Assumptions and constraints

| # | Type | Item | If wrong |
|---|---|---|---|
| A1 | Constraint | A few users, all on Android, each with their own account | iPhone needs a paid Apple account |
| A2 | Constraint | No made-up prices. Every price has a source and date, or was typed by the user | The budget cannot be trusted |
| A3 | Constraint | Plans cover 1 to 7 days | Change CON-1 |
| A4 | Constraint | Stack: Expo, Supabase, Groq (chosen by the user) | |
| A5 | Assumption | The product name is "BabuEat"; the login design says "Syncore" | Rename in `app.json` and the login screen |
| A6 | Constraint | One person per app: each account has its own setup, plan and list (chosen by the user in phase 10) | Sharing must be built again |
| A7 | Assumption | Palette and font come from the supplied login page | Change the theme file |
| A8 | Assumption | The DTI bulletin of 11 May 2026 is the newest. None newer was found on 2026-12-25 | Import the newer one |
| A9 | Constraint | No regional price report is loaded. The DA Bicol site timed out on 2026-12-25 | Import one as a new source when available. Until then, every region uses Metro Manila and nationwide prices |
| A10 | Assumption | Allergen tags on packaged food are deliberately broad and were not read from labels | Tell users to read the label |

---

# 1. Product requirements

**Summary.** The user enters a peso budget and a number of days. The app returns meals, a grocery list and recipes that fit, using official Philippine prices.

**Problem.** It is hard to know what a small budget can buy. A chatbot will answer, but it guesses prices.

**Goal.** The total shown before shopping should match what the shopper pays closely enough to trust.

### User stories

| ID | Priority | Story | Done when |
|---|---|---|---|
| US-1 | P0 | Create an account and log in | Google and email both work; a forgotten password can be reset |
| US-2 | | Withdrawn in phase 10: share a household with an invite code | |
| US-3 | P0 | Save setup once: appliances, diet, allergies, dislikes | It is not asked again and can be edited |
| US-4 | P0 | Make a plan from a budget, 1 to 7 days, chosen meals and food at home | A plan shows the real total against the budget |
| US-5 | P0 | Be told honestly when the budget is too small | The shortfall is shown in pesos |
| US-6 | P0 | Swap one meal | Only that meal changes; the total is recalculated |
| US-7 | P0 | Tick off a grocery list split into Palengke and Supermarket | Ticks stay after the app is closed |
| US-8 | P0 | Read a recipe | Amounts and steps are shown |
| US-9 | P0 | See where a price came from and enter the price paid | The user's own price is used first |
| US-10 | P0 | Get prices for where the phone is | The region comes from the phone's location, and the app works without it |
| US-11 | P0 | Add a food that is not listed, and price any food without an official price | Only that account sees the food; new plans use it after it has a price |
| US-12 | P1 | Set daily calories, with protein, fat and carbs for gym users | Targets are saved and can be edited; New plan and Plan show them; 24 gym meals can be picked |
| US-13 | P1 | Get plans that match the targets, and tap Eaten | Portions are fitted to the daily targets, a day that misses them says why, and meals can be marked as eaten |

### Quality targets

| ID | Area | Target |
|---|---|---|
| NFR-1 | Speed | A plan returns within 30 seconds or shows a retry message |
| NFR-2 | Security | Row-level security on every table; the Groq key never reaches the phone |
| NFR-3 | Money | Whole centavos only; no floating-point money |
| NFR-4 | Safety | A declared allergen never appears in a saved plan |
| NFR-5 | Accessibility | Text contrast 4.5:1, touch targets at least 44 px, labels on every control |
| NFR-6 | Cost | Runs on free plans |

### Not in v1

Shared plans, world dishes, barcode scanner, weight history, dish photos, store logos, iPhone, Play Store, payments, notifications, automatic price updates.

---

# 2. Technical requirements

```
Android app (Expo) --HTTPS--> Supabase: login, Postgres
                                 |
                                 +--> Edge Functions --> Groq
```

| Layer | Choice | Why | Rejected |
|---|---|---|---|
| App | Expo, React Native, TypeScript, Expo Router | Installs free as an APK | PWA: feels less native |
| Database | Supabase Postgres | Prices, recipes and plans are linked data | Firestore: adding up linked prices is harder |
| Login | Supabase Auth, Google and email | Same service as the database | Separate login service: more setup |
| Server code | Supabase Edge Functions | Keeps the Groq key off the phone | Own server: one more thing to host |
| AI | Groq `openai/gpt-oss-120b` | Supports strict JSON output | Preview models: may be withdrawn at short notice |

### Making a plan

1. Load prices, allergies, dislikes, appliances and food at home.
2. Remove ingredients that are unsafe, disliked or have no price.
3. Groq picks dishes using only the remaining ingredient IDs.
4. Code rejects unknown IDs, checks allergens again and adds up the cost.
5. If over budget, ask Groq once more with the exact excess. If still over, show the shortfall. With daily targets, code then fits the portions to them within the budget.
6. Save the plan and grocery list together, or save nothing.

Groq never supplies a price or a total. Picking a gym meal does not use Groq: its ingredients and steps are fixed, and code checks them against the allergies, the dislikes and the equipment.

### Cost rules

| ID | Rule |
|---|---|
| COST-1 | Price order: own price for the region, official regional price, nationwide price (DTI), Metro Manila price with a label, then own price from another region with a label |
| COST-2 | Add up each ingredient across the whole plan before rounding |
| COST-3 | Round up to what can be bought: `buy_step` in `ingredients` (100 g, one egg, or one whole pack) |
| COST-4 | Food already at home costs nothing |
| COST-5 | An ingredient without a price is never offered to Groq |

### Server functions

| ID | Name | Input | Output | Errors |
|---|---|---|---|---|
| API-1 | `generate-plan` | budget, days, meals; or a meal to swap; or a meal to swap, a gym meal and its version | saved plan ID | not signed in, invalid input, not found, already running, setup changed, gym meal blocked by an allergy, a dislike or missing equipment, daily limit reached, Groq busy, bad reply, no usable ingredients |
| API-2 | `get-recipe` | plan meal ID | dish, servings, ingredients and steps; the steps are saved after the first request | not signed in, invalid input, not found, setup changed, meal changed, daily recipe limit reached, Groq busy, bad reply |
| API-3 | `save-price` | household, ingredient, price paid, amount bought | the plan's new total, or nothing without a plan | not signed in, invalid input, not found, already running, setup changed |

### Security

| ID | Risk | Control |
|---|---|---|
| SEC-1 | Reading another account's data | Row-level security by the account's own record in `households`, with one account per record. The server functions pass row-level security, so they leave out other accounts' own foods themselves. Realtime is not used |
| SEC-2 | Groq key leak | Supabase secret only |
| SEC-3 | Withdrawn in phase 10: guessing invite codes | There are no codes, and nobody can join another account's record |
| SEC-4 | Using up the Groq quota | 10 requests per account per Manila day, new plans and swaps together, and one at a time. Picking a gym meal does not use Groq or count. 30 new recipes per account per Manila day |
| SEC-5 | Instructions hidden in a dislike or dish name | Groq's answer must pass the ID, allergen and cost checks. Recipe steps must pass the allergen check. Groq gets the ID of an own food in a plan request, made only of letters, numbers and dashes, not its typed name. Only the server writes plans and prices; in a plan, the user can change nothing but `ticked`, and `eaten_at` in the current plan |
| SEC-6 | Location privacy | Approximate location only, while the app is open. The phone looks up the place name. Only the region is saved |

---

# 3. App flow and design

```
Login -> Setup -> Home
Home -> New plan -> Result -> Recipe
                         \-> Grocery list -> Price details
Home -> Setup, update location, log out
```

| ID | Screen | Stories |
|---|---|---|
| SCR-1 | Login, sign-up, password reset | US-1 |
| SCR-2 | Withdrawn in phase 10: create or join household | US-2 |
| SCR-3 | Setup | US-3, US-10, US-12 |
| SCR-4 | New plan | US-4, US-11, US-12 |
| SCR-5 | Plan result | US-4, US-5, US-6, US-12 |
| SCR-6 | Grocery list | US-7, US-9, US-11 |
| SCR-7 | Recipe | US-8 |
| SCR-8 | Settings. This is Home: Edit setup, prices near you and Log out. There is no separate screen | US-3, US-10 |

Every screen has loading, empty, error and offline states. Buttons are disabled while a request runs.

### Look

| Token | Hex | Use |
|---|---|---|
| bg | `#d3e8c2` | Page background |
| paper | `#fffefa` | Cards |
| ink | `#1f2d22` | Text |
| mute | `#43564a` | Secondary text |
| deep | `#1c5a35` | Main button, selected state |
| leaf | `#2f8f4e` | Awning, ticks |
| kraft | `#cf9f68` | Paper-bag details |
| line | `#e6e2d8` | Dividers |

Font: Nunito 500, 700, 900. Light theme only. Sentence case. Prices are written as `₱1,234.50`.

### Modern controls

No screen uses an unstyled system control. Each control is built once in `components/` and reused.

| ID | Instead of | Use |
|---|---|---|
| UI-1 | Default dropdown | Bottom sheet that slides up, with large rows, a tick on the choice, and search when there are more than 8 options |
| UI-2 | Checkbox list | Tappable chips or cards with an icon and a clear selected state |
| UI-3 | Number box for days | Day pills from 1 to 7 |
| UI-4 | Plain budget box | Large peso amount with a slider, also editable by typing |
| UI-5 | System alert | Styled sheet for a decision, short toast for a result |
| UI-6 | Spinner on a blank screen | Placeholder shapes in the layout of the coming content |
| UI-7 | Instant state changes | Short press, tick and sheet animations, turned off when the phone asks for reduced motion |

Custom controls must still meet NFR-5, including screen reader labels and the Android back button closing a sheet. The keyboard and Google's account chooser belong to the phone and cannot be restyled.

---

# 4. Data

Money columns end in `_centavos` and are integers.

| Table | Holds | Who can access |
|---|---|---|
| `households` | the private record of one account: region, appliances, diet, allergies, dislikes, goal, body weight and daily targets. `people` is always 1 | its account |
| `household_members` | which record belongs to which account, one each | its account |
| `ingredients` | unit, `price_qty`, `buy_step`, market, food group, allergens, calories, macros and fiber when known, with their source, `edible_pct`, `household_id` for an own food | shared foods: everyone signed in, read only; own foods: their account can add and delete |
| `dishes`, `dish_ingredients` | the 24 gym meals: steps, cut version, equipment, and amounts for one person | everyone signed in, read only |
| `price_sources` | name, area, report date, link | everyone signed in, read only |
| `official_prices` | ingredient, source, price | everyone signed in, read only |
| `household_prices` | ingredient, region, price paid, quantity it bought, date | members, read only |
| `pantry_items` | food at home | members |
| `plans` | budget, days, total, status | members, read only |
| `plan_meals` | day, meal, dish, servings, ingredients, steps, the gym meal it came from, and when it was eaten | members; they can change only `eaten_at`, and only in the current plan |
| `grocery_items` | ingredient, quantity, cost, price source, ticked | members; they can change only `ticked` |
| `plan_requests` | one row for each new plan, swap, new recipe or saved price or picked gym meal, for the daily limits and the lock | server only |

| ID | Rule |
|---|---|
| CON-1 | `days` is between 1 and 7 |
| CON-2 | Prices and budgets are greater than 0 |
| CON-3 | One price per ingredient per source |

### Price data on 2026-12-25

| Source | Area | Used for |
|---|---|---|
| DA Daily Price Index, 24 December 2026 | Average of 33 Metro Manila markets | Palengke items, sugar, oil |
| DTI Suggested Retail Prices, 11 May 2026 | Nationwide | Supermarket items |

139 of the 260 ingredients have an official price. The other 121 do not, such as ground pepper, coconut milk, ground pork and tofu. A plan uses them only after the user types a price.

DA prices are averages. DTI prices are suggestions. Neither promises what a given store charges.

---

# 5. Build plan

One phase at a time. Each phase ends with its check passing, a git commit and a stop for review.

| Phase | Name | Delivers | Covers | Done when | Needs from the user | Status |
|---|---|---|---|---|---|---|
| 1 | Plan and prices | Blueprint, 78 official prices, import script | A2, FAIL-4 | Every used price matches its PDF | | Done |
| 2 | Budget and allergy code | Cost, price order and allergen checks | COST-1 to COST-5, NFR-3, NFR-4 | TEST-1 and TEST-3 pass | | Done |
| 3 | App skeleton | Expo project, theme, app icon, login screen design, modern controls | SCR-1, A7, UI-1 to UI-7 | The app opens on an Android phone; the home-screen icon is checked in phase 13, because Expo Go shows its own | | Done |
| 4 | Database | Tables, security rules, prices loaded | Section 4, SEC-1 | TEST-2 passes: 110 of 110 on hosted project `hfgrwayzvkekjvaoqoxr`, 88 ingredients loaded (78 priced, 10 unpriced), 0 test rows left | Supabase account | Done |
| 5 | Accounts and household | Google and email login, password reset, invite code | US-1, US-2, SEC-3 | Two accounts share one household: checked on a Redmi Note 11 in Expo Go, with email login and password reset. Google login shows a "not ready yet" message until Google Cloud OAuth is set up | Google Cloud login (deferred) | Done, except Google login |
| 6 | Setup and new plan screens | Saved setup, budget, days, meals, food at home | US-3, US-4, SCR-3, SCR-4 | Answers are saved and can be edited: checked on a Redmi Note 11 in Expo Go, including sheets that stay above the keyboard and the navigation bar, scroll to the last item, and close by handle, down arrow, dimmed area and Android Back | | Done |
| 7 | AI meal plans | `generate-plan`, result screen, swap | API-1, US-4 to US-6, SEC-2, SEC-4, SEC-5 | Real plans for 1, 3 and 7 days; TEST-5 and TEST-6 pass: `generate-plan` version 5 is live on `hfgrwayzvkekjvaoqoxr`, TEST-2 passes 129 of 129, and 6 of 6 checks pass on a Redmi Note 11 in Expo Go | Groq API key | Done |
| 8 | Groceries, recipes, own prices | Shared list, `get-recipe`, price details | API-2, US-7 to US-9 | A tick reaches a second member; an own price changes the total: `generate-plan` version 6, `get-recipe` version 1 and `save-price` version 1 are live on `hfgrwayzvkekjvaoqoxr`, TEST-2 passes 159 of 159, and 7 of 7 checks pass on a Redmi Note 11 in Expo Go. The check with two real phones is in phase 10 | | Done |
| 9 | Full check | Security review, error and offline states, accessibility | NFR-1 to NFR-6, all TEST-x | All tests pass; no Critical or High item is open: `generate-plan` version 7, `get-recipe` version 2 and `save-price` version 2 are live on `hfgrwayzvkekjvaoqoxr`, `npm test` passes 143 of 143, TEST-2 passes 219 of 219, and the user confirmed all 13 phone checks on a Redmi Note 11 in Expo Go | | Done |
| 10 | One person, location, more foods | Private account, region from the phone, 256 foods, own foods | US-3, US-9 to US-11, SEC-1, SEC-6 | `npm test` passes 154 of 154, TEST-2 with the live Groq checks passes 238 of 238, `generate-plan` version 10, `get-recipe` version 4 and `save-price` version 4 are live on `hfgrwayzvkekjvaoqoxr`, and all 5 phone checks pass on a Redmi Note 11 | | Done |
| 11 | Gym meals, macros and daily targets | 24 research-backed bodybuilding meals, sourced macros for 247 of 260 foods, goal, weight and daily targets in Setup. The first scope, 307 Filipino dishes, is deferred until their licence is clear | US-12 | Targets are saved and can be edited: migration `20261230100000_dishes_macros_targets.sql` is applied, `generate-plan` version 11, `get-recipe` version 5 and `save-price` version 5 are live on `hfgrwayzvkekjvaoqoxr`, `npm test` passes 189 of 189, TEST-2 passes 265 of 265, and all 9 phone checks pass on a Redmi Note 11 | | Done |
| 12 | Matching plans and Eaten | Plans that meet the targets, a food log | US-13 | Calories within 5% when prices and budget allow it, and an honest shortfall when not: a live plan for 1 day was 1.4% under its calories. **A live plan for 7 days is not proven yet**, because Groq's daily limit was reached. Migration `20261231100000_eaten_and_equipment.sql` is applied, `generate-plan` version 13, `get-recipe` version 7 and `save-price` version 7 are live on `hfgrwayzvkekjvaoqoxr`, `npm test` passes 229 of 229, TEST-2 passes 286 of 286, and all 7 phone checks pass on a Redmi Note 11 | | Done, except the live 7-day check |
| 13 | Deployment | Live server settings, signed APK, backup and update guide | US-1 to US-13 | Installed on both phones; the full flow works on mobile data | Free Expo account, both phones; before this phase: Google Cloud OAuth and `babueat://auth-callback` in the Supabase redirect URLs | Planned |

Two defaults were approved in phase 6:

1. A household with no appliances counts as "setup not finished". There is no separate database column for it.
2. Budget, days and meals are saved on each phone. Food at home (`pantry_items`) is shared through Supabase.

Rules approved in phase 7:

1. A household gets 10 requests per Manila day. New plans, swaps and failed requests all count. A second request is refused while one runs; one that never finishes stops blocking after a minute. `plan_requests` and `start_plan_request` enforce this.
2. Members cannot write to `plans`, `plan_meals` or `grocery_items`, except `ticked`. The server saves through `save_plan`, which stores the plan and groceries together or nothing, and checks allergies again.
3. A new plan replaces the current one. A failed request leaves the current plan as it was.

Live results in phase 7, for 3 meals a day:

| Request | Meals | Total and budget | Time |
|---|---|---|---|
| 1 day | 3 | ₱202.00 of ₱400 | 7.0 s |
| 3 days | 9 | ₱412.46 of ₱1,200 | 5.0 s |
| 7 days | 21 | ₱1,132.75 of ₱2,800 | 8.8 s; all 4 runs passed, in 5.8, 8.8, 10.7 and 23.5 s |
| Swap | 1 | | 2 of 2 passed, in 4.3 and 4.6 s |

The phone checks on the Redmi Note 11 covered the empty plan screen, a double tap on Make plan, the new total after a swap, the shortfall for 7 days on ₱100, an egg allergy, and airplane mode keeping the old plan.

Known limits after phase 7:

- Groq's free plan allows 8,000 tokens a minute, so two large plans close together can wait or return "busy".
- When part of an answer is refused, only those meals are asked for again. This makes the request slower.
- The diet text only guides Groq. Allergies and dislikes are enforced by code.
- The Android navigation bar icons are faint.

Phase 8 delivered the grocery list (SCR-6) with its price sheet, and the recipe screen (SCR-7). Migration `20261228100000_groceries_recipes_prices.sql` is applied to the hosted project.

Rules approved in phase 8:

1. A household gets 30 new recipes per Manila day. Opening a saved recipe again is free.
2. Entering a price keeps the tick on that food, even when the amount to buy changes.
3. There is no "remove my price" button. A new price replaces the old one.
4. Saving a price waits its turn with new plans and swaps, but does not count toward the 10 daily requests.
5. Members cannot write to `household_prices`. The server saves through `save_price`, which stores the price and the plan's new costs together or nothing.

Live results in phase 8, 7 of 7 checks passed:

| Request | Result | Time |
|---|---|---|
| 1 day | 3 meals, ₱148.57 of ₱400 | 7.8 s |
| New recipe | 4 steps | 8.0 s |
| Same recipe again | Free; 1 request counted in total | 1.6 s |
| Swap | 1 meal | 4.1 s |

In TEST-2, a tick by one signed-in client reached a second one in 461 ms.

The phone checks on the Redmi Note 11 covered:

1. An old plan and View recipe.
2. Servings that scale the amounts, and a saved recipe that opens fast.
3. Ticks that stay after leaving the grocery list.
4. The price sheet: source, date, report link, and space above the keyboard and the 3-button navigation bar.
5. A higher price that raises the total, keeps the tick and matches Your plan.
6. "Add a price" on a food without a price.
7. Airplane mode: the tick goes back, and ticks are saved again after reconnecting.

Known limits after phase 8:

- A recipe that fails still counts toward the 30 for the day.
- Saving a price adds up the plan again with the food at home as it is now. The total can therefore also change because of food at home that was edited after the plan was made.
- Supabase CLI 3.7.0 needs `--remote` to push migrations to the hosted project: `supabase db push --remote`.
- The limits listed after phase 7 still apply, including the faint navigation bar icons. Phase 9 looks into those.

Phase 9 checked security, error and offline states, and accessibility. It also changed how equipment and allergies are chosen in Setup (SCR-3). Two migrations are applied to the hosted project:

- `20261229100000_realtime_without_deletes.sql` closes a leak in SEC-1: a deleted row could reach a member of another household over Realtime.
- `20261229110000_more_allergies.sql` adds `private.known_allergies`, which accepts 25 preset allergies and typed ones saved as `other:<name>`. `save_plan` now refuses a plan with `setup_changed` when an allergy was added after the server checked it.

Decisions approved in phase 9:

1. Home is SCR-8 (Settings). No separate Settings screen is built.
2. Database and login requests stop after 15 seconds. Edge Functions keep 30 seconds (NFR-1).
3. When a refresh fails, SCR-5 and SCR-6 keep the data on the screen and show "Not updated".
4. "What can you cook with?" and "Allergies of anyone eating" use the same dropdown and searchable sheet as "Food you dislike (optional)".
5. Equipment has 14 options. The saved value `oven` still means Oven toaster, and Oven has the new value `baking-oven`. Refrigerator is no longer offered, but a household that saved it still sees it and can remove it.
6. Allergies have 26 choices: the first 8, 17 new presets, and "Other (custom allergy)". A typed allergy blocks food with that word in its name, and the sheet tells the user to pick a preset when there is one.
7. `npm audit` reports 3 moderate `minimatch` advisories that come through Expo. They stay, because the forced fix installs Expo 52.

Accessibility (NFR-5): day pills are 44 px wide on a 360 px screen, buttons go under each other with a large font, TalkBack labels are clearer for price, amount, diet, chips and rows, and 25 colour pairs pass the contrast test in `src/theme.test.ts`.

The allergen tags of 26 foods were updated on the hosted project with a separate script. All 78 official prices are unchanged.

Results in phase 9:

| Check | Result |
|---|---|
| `npm test` | 143 of 143 |
| `npm run typecheck`, `npm run lint` | Pass |
| `deno check` | 3 of 3 functions |
| TEST-2, `npm run test:rls` | 219 of 219, including the Realtime delete leak, plan and grocery refresh, allergy rules and `setup_changed` |
| TEST-4, price import | 78 prices, data files unchanged |
| `npm run test:rls -- --live` | 7 of 7, in an earlier run of this phase |
| Live plan for 1 day without egg, garlic and a typed ginger | 4 of 4, 7.5 s |
| `npx expo export -p android` | Pass |
| Secret scan | 127 files, 0 found |
| Phone checks on the Redmi Note 11 | A1 to A4, B1 to B5 and C1 to C4 pass, confirmed by the user |

No test accounts remain on the hosted project.

Known limits after phase 9:

- In light mode, the Android navigation bar icons are white on white while a sheet is open. Phase 13 decides whether to add `expo-navigation-bar`.
- `supabase db push --remote --include-seed` does not load an edited `supabase/seed.sql` again. It only updates the saved hash, so changed rows need a separate script.
- The allergen tags on packaged food in `data/ingredients.csv` are broad estimates, not read from labels (A10).
- A typed allergy only matches words in names. It accepts Latin letters, including `ñ`, and does not know other names for the same food.
- Leaked-password protection is a setting in Supabase Auth, not in this repository, and still needs a decision.
- Groq's limit of 8,000 tokens a minute still applies, failed recipes still count toward the 30 for the day, and saving a price still uses the food at home as it is now.
- The grocery list is not saved on the phone, so it cannot be opened without a connection.

Phase 10 made the app private to one person, took the region from the phone and added foods. Two migrations are applied to the hosted project:

- `20261229120000_one_person.sql` gives each account one record and removes invite codes, joining and Realtime. The hosted project had 2 accounts, 2 households and 3 memberships. Each account kept the household it created. No household or plan was deleted.
- `20261229130000_regions_and_own_foods.sql` accepts all 18 regions, adds `open_my_household` and lets an account add its own foods.

Decisions in phase 10:

1. The table keeps the name `households`. It is the private record of one account.
2. `PH` as a region means that the location is not known. Such an account sees nationwide and Metro Manila prices.
3. The region is updated by the button in Setup and on Home, and before a new plan when location is already allowed. A saved plan does not change.
4. Groq gets at most 80 foods in one request, because of its limit of 8,000 tokens a minute. Food at home, staples and own-priced foods come first. The others change every time.
5. An own food can be deleted until a saved plan uses it.
6. An own food needs an answer about allergens. A preset allergen in its name is tagged even when it was not chosen.
7. "Garlic-Free" and "(No Egg)" are taken out of dish names before the allergy check. Groq added them against its instructions, and asking again went over its limit on a 7-day plan. The check itself did not change. Only one word is taken out: "(No Egg, With Garlic Sauce)" and "Garlic Free-Range Chicken" stay whole, so the check refuses them.
8. "Food not listed" adds an own food. The shared list has 256 foods, and 139 of them have an official price.

Results in phase 10:

| Check | Result |
|---|---|
| `npm test` | 154 of 154 |
| `npm run typecheck`, `npm run lint` | Pass |
| `deno check` | 3 of 3 functions |
| TEST-2 with the live Groq checks | 238 of 238, before the last change to dish names |
| Live plan for 7 days | 6.3 s, before the last change to dish names |
| `npm run test:rls -- --plan`, on `generate-plan` version 10 | 4 of 4: a plan for 1 day without egg, garlic and a typed ginger, in 7.2 s |
| `npx expo export -p android` | Pass, before the last change to dish names |
| Phone checks on the Redmi Note 11 | 5 of 5, confirmed by the user |

The data from before the two migrations is saved outside the repository, in `C:\Users\chris\babueat-backups\before-one-person-2026-12-27.json`. It holds account data, so it must never be committed.

Known limits after phase 10:

- No regional price report is loaded, so the region changes only the labels and the user's own prices for now (A9).
- The place name comes from the phone's own service, which can need a connection. When it fails, the last region stays.
- Plans made before phase 10 keep their amounts for more than one person until a new plan is made. A swapped meal is for 1 person.
- Google login does not work yet. The Google provider is off in Supabase, and `babueat://auth-callback` is not in its redirect URLs for the APK. Both are dashboard settings, and no code change is expected.
- The allergen tags on packaged food are still broad estimates (A10).

Phase 11 added macros, daily targets and 24 bodybuilding meals. Migration `20261230100000_dishes_macros_targets.sql` is applied to the hosted project. It adds the macro sources, `dishes`, `dish_ingredients`, and the goal, weight and targets in `households`, and lets `save_plan` save a gym meal.

The scope changed. The 307 Filipino dishes are deferred until the licence of their source is clear. The 24 meals come from the user's PDF, "Bodybuilding meals backed by research", which is not in the repository.

Macro coverage:

| Item | Count |
|---|---|
| Shared foods with calories, protein, carbs and fat | 247 of 260: 230 from USDA FoodData Central, 17 from product labels in USDA's branded database |
| Marked as an estimate, from a similar food | 57 of the 247 |
| Without fiber only | 16 of the 247 |
| Without macros, and in no gym meal | 13: pork skin, pork maskara, chicken isaw, goat skin, pork blood, chili leaves, dried gabi leaves, kamias, tamarind leaves, turmeric, pinipig, pork floss, nata de coco |

Decisions in phase 11:

1. Four foods without a price were added: plain nonfat Greek yogurt, salmon fillet, kangkong and skim milk. A gym meal can use a food without a price. The grocery list shows it under "Also buy, price not known".
2. Pork loin stands in for pork tenderloin, and annatto seeds for annatto powder. Sinigang uses tamarind, not a mix. Grilled bangus uses foil only.
3. The main protein follows the body weight, from amounts for 60, 70, 80, 90 and 100 kg. Without a weight, the amounts are for 80 kg. Meals already in a plan keep their amounts until they are picked or switched again.
4. 15 meals have a cut version: 14 labelled in the PDF, and less rice in Sinigang.
5. Rice is stored as raw rice. "To taste" items use small chosen amounts.
6. The allergy check covers the ingredients, the steps, typed allergies and dislikes. The app and the server use the same code.
7. Macros in a plan are shown against the targets. They do not change which meals Groq picks. That is phase 12.

Differences from the PDF: the pork meals are 51 to 76 kcal higher, because of pork loin; the tuna meals have 6 to 8 g less protein, because of USDA canned tuna; the beef meals are up to 42 kcal lower, because of USDA lean sirloin.

Results in phase 11:

| Check | Result |
|---|---|
| `npm test` | 189 of 189 |
| `npm run typecheck`, `npm run lint` | Pass |
| `deno check` | 3 of 3 functions |
| TEST-2, `npm run test:rls` | 265 of 265 |
| `npm run test:rls -- --plan` | 4 of 4: one live plan, ₱120.39 of ₱400, in 3.6 s |
| `npx expo export -p android` | Pass, 5.3 MB |
| Phone checks on the Redmi Note 11 | 9 of 9, confirmed by the user |

The phone checks covered:

1. Setup: goal, weight, suggested targets, the doctor and water warnings, saving and opening again.
2. New plan: the daily targets above the budget, and a plan for 1 day.
3. Plan: calories and macros of the day against the targets.
4. Picking a gym meal, with search and filters.
5. Groceries: salmon and kangkong under "Also buy, price not known", and macros in the details sheet.
6. Recipe: Lean chicken adobo with its own steps, and rice from 89 g to 53 g in the cut version.
7. Weight: 90 g of chicken in the adobo at 60 kg.
8. Allergy: Fish blocks Grilled bangus as "Not for you".
9. Checks 1, 4 and 6 with a large font and TalkBack.

No test accounts remain on the hosted project, and no package was added.

Known limits after phase 11:

- Gym meals are not checked against the cooking equipment.
- 13 foods have no macros and 16 have no fiber. PhilFCT may fill them.
- `edible_pct` rests on single sources for some fish: bangus 63% from one whole fish (clovegarden.com), and tilapia 36% from a fillet yield study (research.wur.nl). The yield of calamansi is unknown.
- Canned tuna uses USDA numbers, not a Philippine label.
- Google login still waits for the dashboard settings listed after phase 10.
- No regional price report is loaded (A9), and the allergen tags on packaged food are still broad estimates (A10).

Phase 12 fitted plans to the daily targets, added Eaten, and checks gym meals against the cooking equipment. Migration `20261231100000_eaten_and_equipment.sql` is applied to the hosted project, after all 9 migrations passed on a local Postgres. It adds `plan_meals.eaten_at`, which only the owner can change and only in the current plan, and `dishes.equipment`. `save_plan` now clears `eaten_at` when a meal is swapped. All three functions were deployed again, because all three contain `plan.ts`.

Decisions in phase 12:

1. Shares of the daily targets are 25% for breakfast, 35% for lunch, 30% for dinner and 10% for a snack. Three meals without a snack aim at 90%.
2. Code, not Groq, changes the portions. Calories come first, within 5%, then protein. Carbs and fat are a best effort. The budget is never passed to reach a target, and a day that misses its targets says why.
3. A 7-day request with targets offers Groq 50 foods, not 80, because of its limit of 8,000 tokens a minute.
4. Only `water`, `tap water`, `drinking water`, `ice` and `ice cubes` are dropped from Groq's answer. Coconut water and water spinach are still checked, and a meal of only water is refused.
5. `scripts/tag_equipment.ts` tagged all 24 gym meals. 18 need heat: a stove, an induction cooker or charcoal. Chicken inasal and Grilled bangus need something to grill on and a way to cook rice. Tortang talong with beef needs something to roast the eggplant on and something to fry on. Overnight oats, Milk oat banana shake and Greek yogurt night bowl need nothing. The Oven toaster (`oven`) is in no group, Oven is `baking-oven`, and an old saved `fridge` is ignored.
6. The 260 foods, 139 official prices and 182 dish ingredients did not change.

Size of a request to Groq for 3 meals a day, in tokens:

| Request | Estimated prompt | Measured prompt + answer |
|---|---|---|
| 1 day | 2,262 | 2,420 + 815; the retry 2,277 + 1,462 |
| 7 days | 2,064 | 3,257 + 2,520, so 5,777 in total. This fits the 8,000 a minute once. A retry in the same minute may not fit |

Live plans in phase 12:

| Request | Result | Time |
|---|---|---|
| 1 day, 3 meals, before the water fix | Saved, ₱396.38 of ₱400, no shortfall: 2,218 of 2,250 kcal (1.4% under), 140 of 140 g protein, 306 of 270 g carbs, 47 of 68 g fat | 5.8 s |
| 7 days, 3 meals | **Failed, nothing saved.** Groq's daily limit was reached: `Limit 200000, Used 196932, Requested 3719`. Not tested again | 6.9 s |

Still to do: run `npm run test:rls -- --week` after Groq's daily limit resets. Until it passes, a live 7-day plan with targets is not proven.

Results in phase 12:

| Check | Result |
|---|---|
| `npm test` | 229 of 229 |
| `npm run typecheck`, `npm run lint` | Pass |
| `deno check` | 3 of 3 functions |
| TEST-2, `npm run test:rls` | 286 of 286 in the last two full runs. An earlier run had 285 of 286, with one gateway error on "nobody picks" that was not explained |
| `npx expo export -p android` | Pass |
| Secret scan | 157 source files and 71 bundle files, 0 found |
| Phone checks on the Redmi Note 11 | 7 of 7, confirmed by the user |

The phone checks covered:

1. New plan: the share of the daily targets for the chosen meals.
2. Plans for 1 day, with the note about a shortfall.
3. Eaten: the button, the bar of the day, and the same state in the recipe.
4. Offline: Eaten goes back.
5. A swap clears Eaten.
6. Equipment: with only a rice cooker, Beef bistek is blocked and Overnight oats is allowed.
7. The new controls with a large font and TalkBack.

No test accounts remain on the hosted project, and no package was added.

Known limits after phase 12:

- A live 7-day plan with targets is not proven yet, as described above.
- The gateway error on "nobody picks" happened once and has no known cause. Check the function logs if it returns.
- A small budget, the largest portion of each food and the fixed amounts of gym meals can keep a day below its targets. The app then shows the shortfall.
- Switching a gym meal between Regular and Cut clears Eaten.
- Setup has no Blender option, so Milk oat banana shake is never blocked.
- Google login still waits for the dashboard settings listed after phase 10. It must work before the APK is checked in phase 13.
- Still open from earlier phases: PhilFCT for missing macros, Philippine labels for canned tuna, DA Region 5 prices for Bicol (A9), broad allergen tags (A10), and single sources for some `edible_pct` values.

Phase 13 installs the APK directly. The Play Store is not part of v1.

Some login settings exist only in the Supabase dashboard, not in this repository. These are already configured: custom SMTP, using a Gmail App Password; the Reset Password email template, which shows `{{ .Token }}`; and the email OTP length, 6 digits. Set them again if the project is recreated. Only Google OAuth and `babueat://auth-callback` remain. The user is setting them up, and Google login must then be tested again.

### What could go wrong

| ID | Severity | Failure | Prevention | Test |
|---|---|---|---|---|
| FAIL-1 | Critical | An allergen reaches a plan | Filter before Groq, check again after | TEST-1: Groq's reply contains an allergen |
| FAIL-2 | Critical | Another account's data is visible | SEC-1 | TEST-2: second account reads and writes the first one's rows |
| FAIL-3 | High | The total is lower than the real cost | COST-1 to COST-5 | TEST-3: packs, shared ingredients, missing price |
| FAIL-4 | High | A price is matched to the wrong PDF row | The import stops unless exactly one row matches; prices are compared with the PDF | TEST-4: run the import script |
| FAIL-5 | High | Groq is busy, slow or returns bad JSON | Retry message, nothing saved | TEST-5: simulate each case |
| FAIL-6 | High | A double tap makes two plans | Button disabled, daily limit | TEST-6: tap twice |
| FAIL-7 | Medium | Prices go stale | The date is shown beside each price | Manual check |
| FAIL-8 | Medium | The free Supabase project pauses | Restart steps in the README | Manual check |
