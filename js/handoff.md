# Handoff: Comfort Score app (as of 22 December 2026)

Paste this into the new chat. Attach the current files you want worked on (see section 9), because the new chat can't see the old one's working folder.

---

## 1. Who and what

Josh, in Paracombe (Adelaide Hills, about 390 m), builds **Comfort Score** (comfortscore.joshburton.au). It's a weather comfort and climate liveability PWA in vanilla JS on Cloudflare Pages, auto-deployed from GitHub.

- **Personal and non-commercial,** not for sale. Free and non-commercial data terms are fine.
- **Josh's devices:** an iPhone 16 Pro Max, with the app opened from a home-screen icon, and a MacBook Air. His home is a Weather Underground (WU) station set as the default location.

**Site files**
- **Top folder:** `index.html`, `app.css`, `lp-au.bin`
- **`js/` folder:** `core.js`, `sync.js`, `hazards.js`, `app.js`, `forecast.js`, `climate.js`, `indoors.js`, `sky.js`, `init.js`, `learn.js`, and `climatology-core.js` (generated).
- **Script order** (all `defer`): core, sync, hazards, app, forecast, climate, indoors, sky, init. The map library (Leaflet) loads `async` and draws the Climate map when it arrives (`window._leafletReady`).

**Cloudflare**
- **Worker `comfort-score`:** route `comfortscore.joshburton.au/api/*`, with routes `om`, `met`, `gdacs` and `drivers`.
- **Worker `comfortscore-sync`:** route `comfortscore.joshburton.au/api/sync*`, with a KV binding `SYNC` to the namespace `comfortscore-sync`. Its code is `sync-worker.js`, pasted into the dashboard editor; it isn't in GitHub.

**Climate data and profiles**
- **Data:** comes from `climate_summaries.xlsx`. `build_climatology_js.py` turns it into `climatology-core.js`. Josh runs it on his Mac from `~/Documents/Climate Suite`.
- **Dew-point offsets:** `fetch_dp_offsets.py` fetches the ERA5 hot-day dew-point offsets. The commands are `cd ~/Documents/"Climate Suite"`, then `caffeinate -i python3 fetch_dp_offsets.py` (optionally `--all`), then `python3 build_climatology_js.py`.
- **Profiles:** made in a separate climate-profile project, following Josh's scope document. A separate scope chat maintains the scope.

## 2. Working rules (keep to these)

**Process**
- **Discuss the approach and design choices with Josh before building** any feature or design change (his standing preference). Bugs he reports can be fixed directly, but explain the fix.
- Ask about wording and look for anything user-facing, e.g. the loading screen.

**Code delivery**
- **Deliver whole files, never find/replace pairs** (Josh's request from 14 Dec).
- Josh uploads through the GitHub website, then purges the Cloudflare cache.
- Always say which folder each file goes in.
- **Bump `?v=N`** in `index.html` for every changed file. Bump `learn.js` in `app.js`.
- **No git commits or pull requests.**

**Testing**
- Use a headless browser (Playwright) before sending: °C and °F, light and dark, and check for console errors.
- Mock Open-Meteo, WU, NOAA and `/api/sync`, the last with a local copy of the Worker in Node with an in-memory KV.

**Writing and units**
- Australian spelling. Rainfall always in **mm**.
- Temperatures in app text use the `{t:}` / `{d:}` tokens, or `indDeg` / `toDisp` in code, so the °C/°F toggle works.
- **Never show a "feels like" temperature.**

**Privacy**
- Josh's tokens and keys stay on his machine. Never ask for them in chat. The WU key lives in the app and syncs, which Josh agreed to.

## 3. Current versions (after the 21 Dec delivery)

`app.css?v=18`, `js/core.js?v=9`, `js/sync.js?v=4`, `js/hazards.js?v=6`, `js/app.js?v=10`, `js/forecast.js?v=5`, `js/climate.js?v=8`, `js/indoors.js?v=11`, `js/sky.js?v=4`, `js/init.js?v=7`, `learn.js?v=3` (set in `app.js`). The atlas file is fetched as `lp-au.bin?v=1`.

**Last delivery (21 Dec):** `index.html`, `core.js`, `sky.js`, `hazards.js`, `app.js`, `forecast.js`. Earlier Sky files: `app.css`, `lp-au.bin`, `init.js`, `sync.js`, and `sync-worker.js` pasted into Cloudflare. Check with Josh that everything is uploaded and the sync Worker is redeployed.

## 4. Built in this chat (14–21 Dec)

### Settings
- **Settings cog** in the top bar (`#set-btn`, sheet `#set-ov`). It contains:
  - °C/°F;
  - Theme (Auto/Light/Dark), applied by switching the `prefers-color-scheme` rules on or off;
  - Preferences;
  - advanced settings;
  - **Sync between devices**;
  - **Back up and restore** (a `CS1:` base64 code; caches excluded).
- A one-off "preferences are now here" bubble.

### Liveability preferences
- **Bug fixed:** preferences changed by themselves. They're now saved as **values**, not slider positions, under `liv_prefs_v3`. Nothing re-saves on load, JSON reads are safe, and storage is marked persistent.
- The old key `liv_prefs` is left untouched.

### Action buttons
- Two columns: Washing, What to wear, Indoors, Sky, with World full width.

### Loading screen
- Inline in `index.html`: **"Getting comfy…"** with animated dots, in the aero style. It shows a glass bubble with the app icon, a spinning aqua–mint ring, glows and rising bubbles.
- It hides on the first `renderScore` for `live-score-area`, on an error, when search opens, or after 8 s. After 4 s it reads "Still getting comfy, slow connection…".
- **Speed fixes:** Google Fonts and the map CSS load in the background (`media=print` trick), and the map library loads `async`.
- **Pending:** Josh may send a **new logo and a handwritten font** to replace the icon and title on the loading screen. Questions asked: should the logo also replace the home-screen icon? Should the font be used only on the loading screen or in the title bar too?

### Sync (`sync.js` + `sync-worker.js`)
- **Sync code:** 20 base32 characters (`XXXX-XXXX-XXXX-XXXX-XXXX`). The Worker stores data under a SHA-256 hash of the code. The newest version of each key wins.
- **Change tracking:** `Storage.prototype.setItem` and `removeItem` are patched to note when keys change (`sync_meta`).
- **Push:** about 1.2 s after a change, and straight away on `pagehide` or when the app is hidden (`keepalive`).
- **Pull:** on load, on focus, on becoming visible, and every 60 s while visible. The page reloads if something changed, unless a pop-up is open (Indoors redraws instead), and at most once per 30 s.
- **Keys synced:** only those on an **allow-list** in both files (`SYNC_ALLOW` and `ALLOW`): `default_loc`, `wu_api_key`, `sliders_locked`, `sleep_*`, `pref_*`, `liv_prefs(_v3)`, `liv_sort`, `comfort_(unit|theme|stars|settings|onboarded|liv_feature_v1|set_hint)`, `indoor_rooms`, `indoor_deleted` and `sky_bortle`.
  - **Adding a synced key needs both files updated and the Worker redeployed.**
- **Indoors rooms merge:** rooms are matched by id or by name and type, readings from both devices are kept, and deleted rooms are remembered (`indoor_deleted`, with `alias` ids).
- **Worker:** always replies with JSON errors and drops keys that aren't on the allow-list. Limits are 1 MB per request and 2 MB per code.
- **Status:** the laptop synced. The phone showed Safari's "The string did not match the expected pattern" (a reply that wasn't JSON). The allow-list and Worker hardening were sent as the fix. **Not yet confirmed on the phone.** The sync card now shows the real error.

### Indoors (`indoors.js`): aircon, heater and window advice from hand-entered room readings
**Rooms**
- Stored in `indoor_rooms`: name, type, window, facing, equipment, day and sleep ranges, readings (up to 200), plus:
  - `fanFirst` (default on);
  - `acSet` and `heatSet` (optional usual settings);
  - `nights {on, from, to}` (day sleep on night shift; default 8am–3pm).
- **Defaults: WHO 18–24°** for day and sleep, with a "Use 18–24°" button.
- **Josh's bedroom:** a portable reverse-cycle aircon venting out the window, and a large wood heater with a fan. An open fireplace is available as an option.

**Outside temperature**
- Uses Josh's **WU station**: hourly/7-day history blended into the model forecast, with an hour-of-day bias and a decaying current error.

**Room model**
- A first-order lag, with ridge fits for level, outside-temperature response and a **sun term** by window facing.
- The **last 12 h of closed readings** shift the model's level for the next half day (`m.recent`, after at least 4 readings).
- It learns how far the aircon falls behind its setting on hot afternoons (`m.lag`).

**Plan:** an hour-by-hour simulation over 36 h. Rules:
- **Continues from the latest reading:** if it was logged with aircon or heating on in the last 3 h, the plan treats it as still running.
- **No window changes while asleep:** at bedtime it picks windows open all night or shut all night. Windows are chosen if the room stays comfortable, allowing up to 1° over the limit for at most 2 hours. A short open spell just before bed is joined onto the night.
- **Timers for anything mid-sleep:** e.g. "set its timer to turn off in N hours, at T", for aircon or electric heat. A wood fire or open fireplace is lit before bed, or loaded to burn down.
- **Aircon on/off test:** it stays on, or starts, only while the room would rebound above **the higher of your limit and the aircon's setting**. This fixed the aircon running for 30 hours.
- **Fan first:** used when the room is at most 2° over and not muggy (dew point below 18); otherwise the aircon. A **fan runs with open windows** while the room is still warm.
- **Windows stay open** through a lull while they're about as good as shutting. Spells up to 3 h apart are joined.
- **Advice text:** suggested settings ("Set it to 23°, then 21° at bedtime"), blinds for west-facing windows, and wording for keeping something on that's already running.

**Night-shift switch**
- "🌙 On nights" in Indoors adds day-sleep hours for that room only. The app's own sleep hours, which cover Erin's nights, stay as they are.
- Setting the app's sleep hours to 24 h doesn't work: a start equal to the end means no sleep hours at all.

**Chart**
- **Scrolls sideways:** 24 h of history to the left of "Now", 36 h ahead, with the temperature axis fixed on the left.
- **Top strip:** what to do and when, labelled.
- **Lines and shading:** room with the advice, room doing nothing, outside, your readings as dots coloured by state, sleep hours shaded, the day's name at midnight.
- **Tap any hour** to read it off.

**Other:** text fields are 16 px on touch screens, so iPhone doesn't zoom in.

### Sky (`sky.js`, the new Sky button)
**Sunset and sunrise**
- Scored 0–10 with a word: Poor (below 3), Fair (below 5), Good (below 7.5), Vivid (7.5 and above).
- Based on high and mid cloud overhead (best at about half cover), low cloud overhead, and **cloud 80 and 150 km toward the sun**. Haze (aerosol optical depth), rain and air washed clean by rain nudge it.
- One Open-Meteo request covers all the points.

**Stars**
- Based on cloud, the moon (altitude and how much is lit), darkness and transparency.
- **Dark stretches** are found from the sun's position: below −18°, or below −12° where it never gets that dark.
- Each card gives the best window, the moon, when the Milky Way core is up, and a dew warning.

**Darker spots within 100 km**
- Suggested when home scores below 7. They're small towns, scored with their own forecast and darkness, with a Maps link.

**Sky darkness**
- From the **atlas**: `lp-au.bin`, which is David Lorenz's Light Pollution Atlas 2025 (2024 VIIRS satellite data), Australian section, at 1/120°, run-length packed (453 KB).
  - The atlas zone (from the 3 × 3 pixels around the point) gives a sky brightness, converted to an approximate Bortle class.
  - The darkness score is 10 minus the Bortle class, and is **shown as darkness out of 9 (higher = darker)** with "about Bortle x" in small print.
- **Fallbacks:** outside Australia, a town model (Walker's law with a town list); with no data at all, a guess.
- **Josh's own setting** is stored in `sky_bortle` (by rounded lat/lon) and syncs.
- **Lorenz's request:** don't present his maps as the Bortle scale. The Sky footer credits him and says "approximate".
- **Paracombe:** zone 5a (20.02–20.49 mag/arcsec²), about Bortle 4.7, darkness 5/9. lightpollutionmap.info says Bortle 4. Josh can override.

**Aurora**
- **How often:** from geomagnetic latitude (2025 IGRF pole) and NOAA storm-scale frequencies. Kp needed = (85 − |magnetic latitude|) / 5.
- **Tonight:** from NOAA's 3-day Kp forecast (`services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json`). **It's now an array of objects** (`time_tag`, `kp`); the parser reads both formats. Clear messages if it can't be reached.
- **If NOAA is blocked from the browser,** add a Worker route. Not yet confirmed working on Josh's phone.

**Main screen**
- The existing sky-condition pill gains the cloud amount ("· 55% high") and opens Sky.
- The **Sunset/Sunrise tile** shows the next event with its rating and opens Sky.
- Pills for **"🌅 Vivid sunset/sunrise likely"** and **"🌌 Aurora possible/likely tonight"**.

### Polar days and nights
- **`fcFixSun(fc)`** in `core.js` runs on every forecast. Above 60° latitude it recomputes sunrise and sunset from the sun's position and sets `daily.sun_state`: normal, polarNight, midnightSun, riseOnly or setOnly.
  - Polar night has a zero-length day; midnight sun has the whole day.
- **Helpers:** `sunPolarNext` (when polar night or midnight sun ends) and `sunTwilight` (civil twilight on a polar-night day).
- **Sun maths** (`skySun` and friends) now live in **`core.js`**.
- **Sun tile:** "Polar night · No sunrise · sun returns 16 Jan" / "Midnight sun · No sunset · sets again 26 July".
- **Sky:** a Polar night card (twilight times), a **Midnight sun** card (the low sun rated), and "Too light for stars until …".
- **Day or night:** `isCurrentlyDaytime` now uses the sun's position.

### Overnight lows
- **`fcNightLows(fc)`** sets `daily.low_after`: the coldest hour between that day's high and the next day's high. The last day is flagged `low_after_part` ("so far").
- **Used in:** the day cards, the day pop-up ("High X, low that night Y"), the temperature tile ("↓ tonight"), and the heat and cold-wave checks.
- **Not used in:** the "much warmer than usual" anomaly check, which keeps calendar-day lows to match climatology.

## 5. Data work done in this chat
- **climate_summaries.xlsx:**
  - Tropical-floor profiles re-checked; none needed a floor below 2°C.
  - **Chiquinquirá** rainfall replaced: 958.8 mm, Cfb, borderline Csb.
  - **Ibagué** rainfall replaced: 1,838.4 mm, Af.
  - Both in the N & Andean S America sheet, rows 75 and 150. No Provisional marker in the sheet.

## 6. Open items and ideas
- **Check on Josh's phone:**
  - sync after the Worker update;
  - the NOAA aurora feed;
  - the atlas loading;
  - the overall start-up speed.
- **Heatwave pop-up "Warmer than usual" comparison** (`anomCompareHtml`, from the previous chat's heatwave-popup-pairs). **Never applied:** no uploaded `hazards.js` has it. Rebuild it into the current whole `hazards.js` if Josh still wants it.
- **Logo and handwritten font** for the loading screen (see section 4).
- **Ideas mentioned but not agreed:**
  - an iPhone startup image, to cover the blank moment before the page arrives;
  - service-worker caching of versioned files for faster starts (the service worker currently caches nothing);
  - a customisable activity score (Josh's idea from 14 Dec, parked).

## 7. Carried over from the previous handoff (not touched in this chat)
- **Offered and not built:**
  - a "how abnormal" section for the coldwave pop-up;
  - a build-script reminder listing places without dew-point offsets.
- **Hot-day dew points (ERA5):** check whether the full overnight run finished, and look for "still more than 2.0 C off" lines.
- **xlsx flags:** Yuzawa Apr Avg Min; Kirov Nov DP −61.0 → −6.1; São Luís and Andapa placeholders and Ambanja re-profiling; Kingscote June record low; Georgetown and Two Boats Provisional. Plus the sea-distance check, which needs the `global-land-mask` install.
- **Scope questions:** Aw vs As (rule 3 recommended; 13 As rows unchecked); confirm A9 Methods A, B and D were added; the 4.16 constant's source; whether the −0.5°C calibration is universal.
- **Growing zones** (paused): a 3-part zone (winter band, summer band, water letter). Draft doc: https://claude.ai/artifact/WwdgeHbBXoGfUsajShxGkz
- **Scheduled reminders** fire into the old chat on 19 Jan, 30 Mar and 22 Jun 2027, to update the `LEARN_FACTS` yearly figures.

## 8. Testing notes for the new chat
- Serve a copy of the site locally and mock with Playwright routes:
  - `api.open-meteo.com/v1/forecast`: multi-coordinate requests return an array;
  - `air-quality-api`;
  - `api.weather.com` (`hourly/7day` and `current`);
  - `services.swpc.noaa.gov`;
  - `/api/sync`: route to a local Node server running `sync-worker.js` with a Map-backed KV.
- **Polar tests:** use `page.clock.install(time=…)` with `timezone_id` set to Europe/Oslo and a Tromsø forecast.

## 9. Files to attach in the new chat (as needed)
- **For app work:** the current `index.html`, `app.css` and the relevant `js/*.js` files. Add `sync-worker.js` for sync changes. Add `lp-au.bin` only if the atlas needs changing; it's rebuilt from Lorenz's `Australia2025.png` (`djlorenz.github.io/astronomy/lp2025/`) with the packing script described in section 4.
- **For data work:** `climate_summaries.xlsx`, the scope document, `build_climatology_js.py`, `fetch_dp_offsets.py` and `dp_offsets.json`.
