# Typeflow — Typing Test

A clean, focused typing test built with plain HTML, CSS and JavaScript on the frontend, and Node.js + Express on the backend. Locally it needs no database; on Vercel it uses a shared Redis store so every visitor sees the same leaderboard.

Live demo: **https://typeflow-ahsan.vercel.app/**

## About this project

Typeflow is a small, single-purpose web app: a timed typing speed test with one shared leaderboard. It is intentionally simple, dependency-light and easy to run locally.

**What it is**

- A browser typing test with 15 / 30 / 60 second modes, live WPM/accuracy, character highlighting and a results screen.
- A small serverless API example: Express routes run locally and as a Vercel function, with Upstash Redis providing shared state in production.
- A vanilla frontend — no React, no bundler, no external fonts, icons, images or media.
- Local-first: `npm start` works with a plain JSON file and needs no cloud account.
- Content-safe by design: neutral everyday English words and geometric CSS only.

**What it is not**

- Not a full gaming platform — there are no accounts, logins, profiles, friends, moderation or anti-cheat.
- Not a social network or CMS.
- Not using a database locally; the shared database exists only for the deployed version.
- Not dependent on paid services — free Vercel and free Upstash tiers are enough.
- Not verified against cheating: the browser calculates the result, and the API only checks that the submitted numbers are in range.

**Scope and limitations**

- Every submitted score is stored, but the leaderboard shows only the **top 10 per duration**, ordered by highest WPM (then accuracy, then earliest date).
- Nicknames are self-chosen; no identity is verified.
- There is no endpoint to edit or delete a single score. To clear the deployed leaderboard, delete the Redis key `typeflow:scores`.
- The rate limiter is in-memory and per server/function instance, so it is a basic safeguard rather than a strict global cap.
- No personal data is collected beyond the nickname and timestamp stored with each score.

## Features

- Random passages from a curated **English** word list (419 neutral, everyday words).
- Character-by-character colouring: green = correct, red = wrong, grey = not typed yet, with a blinking caret on the current character.
- Timed tests of **15**, **30** or **60** seconds. The timer starts on the first keypress.
- Result screen with WPM, accuracy, correct/incorrect character counts and a **Try again** button (or press **Tab** then **Enter**).
- Save your score with a 2–20 character nickname.
- Leaderboard with the top 10 scores per duration.
- Dark theme, monospace typing area, centred and responsive layout.
- Basic IP-based rate limiting on API requests.

## Content

The word list is deliberately kept clean and neutral: ordinary vocabulary only, with no religious, devotional, romantic, or inappropriate terms. The interface uses only CSS gradients and text — no images, icons, media or external assets.

## Requirements

- Node.js 18 or newer locally
- A free Vercel account + a free Upstash Redis database (via Vercel Marketplace or standalone) **only for deployment**

## Local setup

1. Open a terminal in this folder and install dependencies:

   ```bash
   npm install
   ```

   On Windows PowerShell, use `npm.cmd` if plain `npm` is blocked by the execution policy.

2. Start the app:

   ```bash
   npm start
   ```

   During development, `npm run dev` restarts the server automatically on file changes.

3. Open <http://localhost:3000> in your browser. The leaderboard is at `/leaderboard.html`.

To use a different port, set the environment variable before starting:

```powershell
$env:PORT = 3001
npm.cmd start
```

## Deploy to Vercel (shared leaderboard)

Vercel functions have an **ephemeral filesystem**: a written file does not survive between requests and is not shared between users. So the local `data/scores.json` cannot be used there. On Vercel the app automatically switches to **Upstash Redis**, which every visitor shares.

Steps:

1. Push this folder to a GitHub / GitLab / Bitbucket repository, **or** use the CLI from this folder (no repo needed):

   ```bash
   npm i -g vercel
   vercel login
   vercel
   ```

   The included `vercel.json` routes both the pages and the API through `server.js`.

2. Create a free Redis database in Upstash. Either install **Redis (Upstash)** from the Vercel project's **Storage / Marketplace** (Vercel adds the variables automatically), or create one directly at <https://console.upstash.com/redis> and add the variables yourself.

   Required environment variables:
   `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`.
   Select at least **Production**; Preview and Development are optional.
   (Legacy `KV_REST_API_URL` / `KV_REST_API_TOKEN` from old Vercel KV stores also work.)

3. Redeploy so the new variables take effect (`vercel --prod` from the CLI, or **Deployments → Redeploy** in the dashboard).

4. Open your deployed URL:
   - Typing test: `https://<your-project>.vercel.app/`
   - Leaderboard: `https://<your-project>.vercel.app/leaderboard.html`

5. Save a score from one device/browser, then open the leaderboard on another. The same top-10 list appears everywhere because all requests read/write the same KV list.

> Important: without a connected Redis store, the deployed app loads normally with an empty in-memory leaderboard, but saving a score returns `503` with a clear message. Connect Redis and redeploy to enable shared, persistent scores.

### How the switch works

`store/scores.js` checks for `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` (or the legacy `KV_REST_API_*` pair):

- **Present (Vercel):** scores are appended to the Redis list `typeflow:scores` with `LPUSH`, then read with `LRANGE` and sorted in the app. Appends are atomic, so concurrent users cannot overwrite each other.
- **Absent (local):** scores are written to `data/scores.json` as before. No config needed.

## Score storage (local)

Scores are saved to `data/scores.json`. The file and its parent directory are created automatically on first run. To clear the local leaderboard, stop the server and delete that file (or replace its contents with `[]`). The file is git-ignored and excluded from Vercel uploads.

## How it works

- Pick a duration on the test page and start typing. The caret follows along; wrong characters show what you actually typed. `Backspace` corrects the previous character.
- WPM uses the standard formula `(correct characters / 5) / minutes elapsed`. Accuracy is `correct / (correct + incorrect) * 100`.
- When the timer ends, enter a nickname and click **Save score**. Your nickname is remembered in the browser for next time.
- Click **Try again**, or press **Tab** then **Enter**, to restart immediately.

## API

### `POST /api/scores`

Save a score. JSON body:

```json
{
  "nickname": "FastFingers",
  "wpm": 87.4,
  "accuracy": 98.2,
  "duration": 30
}
```

Validation rules:

| Field | Rule |
| --- | --- |
| `nickname` | string, 2–20 characters (trimmed) |
| `wpm` | number, 0–300 |
| `accuracy` | number, 0–100 |
| `duration` | `15`, `30` or `60` |

Successful response (`201 Created`):

```json
{
  "score": {
    "id": "...",
    "nickname": "FastFingers",
    "wpm": 87.4,
    "accuracy": 98.2,
    "duration": 30,
    "createdAt": "2026-01-01T12:00:00.000Z"
  }
}
```

Invalid input returns `400` with `{ "errors": ["..."] }`.

### `GET /api/scores?duration=30`

Returns the top 10 scores for that duration, sorted by WPM descending (then accuracy, then earliest date):

```json
{
  "duration": 30,
  "scores": [ ]
}
```

The `duration` parameter is required and uses the same validation rule as above.

### Rate limiting

API requests are limited to **20 per IP per minute**. Further requests receive `429 Too Many Requests` with a `Retry-After` header. On Vercel this in-memory counter is per function instance; use a KV-based limiter if you need a strict global cap.

## Project structure

```
server.js                     Express app, static files, rate limiting, startup / Vercel handler
store/scores.js               Shared KV store on Vercel, JSON file locally
routes/scores.js              POST/GET score endpoints with validation
vercel.json                   Vercel build and route configuration
public/
  index.html                  Typing test page
  leaderboard.html            Leaderboard page
  css/style.css               Shared dark theme and responsive layout
  js/typing.js                Typing logic, timer, results and score saving
  js/leaderboard.js           Leaderboard filtering and rendering
  data/english.json           Curated English word list (419 words)
data/scores.json              Local saved scores (created automatically, git-ignored)
```

## License

Free to use and modify.
