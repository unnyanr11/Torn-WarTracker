# Warclock — Torn War Tracker

A responsive, read-only personal dashboard for monitoring the hospital timers and status of selected Torn faction members. No gameplay automation, application backend, database, build step, or dependency installation is required. A static host serves HTML, CSS and JavaScript only; the browser talks directly to Torn.

## Run it

1. Clone this repository.
2. Run `python -m http.server 8000` in the repository directory.
3. Open `http://localhost:8000`.

Alternatively, deploy the repository as a static website with GitHub Pages or Vercel (no framework or build command).

## Connect

The dashboard first opens with explicitly labelled fictional demo data. Select **Connect Torn API**, enter a Public Access API key and optionally provide the opponent's faction ID. Warclock attempts to detect the current ranked war and loads its opponent's member roster. Switch to All members to select players for your watchlist.

The page uses a Content Security Policy to limit scripts, styles and outbound requests. Torn API v2 requests go only to `api.torn.com` using the Authorization header. The API key is held in memory while the page is open, never committed or stored in localStorage. Watched player IDs and settings are stored in your browser. Disconnecting returns to the demo. Reloading requires reconnecting.

## Priority rules

| Remaining hospital time | Priority |
|---|---|
| API reports Okay | Ready |
| 1–15 seconds | Critical |
| 16–60 seconds | Very high |
| 61–300 seconds | High |
| 301–900 seconds | Medium |
| More than 900 seconds | Low |
| Timer expired, API still reports Hospital | Check status |
| Traveling, unavailable, or missing timer | Other |

Rows automatically sort by the shortest hospital time. Sorting is cached for each immutable roster snapshot; local timer updates preserve row DOM nodes. A compact density preference and Ready filter make large rosters easier to scan. Ready and other-status players have separate sections. Timers are calculated from Unix timestamps and updated once per second locally; an expired live timer does not falsely mark a player as available.

## Refresh and alerts

- Roster refresh: selectable 15, 30 or 60 seconds while the tab is open.
- War score refresh: approximately once per minute during roster updates.
- The live status strip shows the last update, next scheduled refresh, offline state and retry delays.
- Offline polling pauses until the browser reconnects; hidden tabs skip visual updates.
- Toggle sound and set a countdown threshold in Settings.
- Motion respects the browser's reduced-motion preference.
- Failed API requests show a warning and retry with bounded exponential backoff; the previous data is retained.

## Project structure

- `index.html` — accessible dashboard markup
- `assets/styles.css` — responsive design and animation
- `src/model.mjs` — pure countdown, priority, sorting and demo logic
- `src/api.mjs` — Torn API client and response normalization
- `src/view.mjs` — keyed DOM updates and row animations
- `src/preferences.mjs` — local preferences only (never API keys)
- `src/alerts.mjs` — sound alerts
- `src/app.mjs` — session, polling and event orchestration
- `tests/countdowns.cjs` — dependency-free regression tests

Serve over HTTP (rather than opening the HTML as a file) so browser ES modules load correctly.

## Test

Run `node tests/countdowns.cjs` to verify threshold boundaries, timer formatting and sample API response normalization, sorting and a mocked API connection.

No real API key was used during development. The sample data and pure countdown logic are tested, but a real connection depends on Torn API access, responses, CORS support, and the browser. Background tabs may throttle timers and alerts. No claim of sub-second accuracy is made. The application is read-only and does not initiate any in-game actions.

Official API documentation: https://www.torn.com/api.html
