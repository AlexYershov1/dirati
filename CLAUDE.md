# Dirati — context for Claude

Family home-renovation/design app: floor plan (PDF/image) → AI → editable 3D model.

## Stack
- Frontend: Vite + React 19 + TypeScript, three.js via @react-three/fiber + drei, zustand. Hosted on GitHub Pages
  (`.github/workflows/deploy.yml`, base path `/<repo>/` via `VITE_BASE`). Build config comes from GitHub repo *variables*.
- Auth + DB: Firebase Spark (free, never pauses). Google sign-in. Firestore collections:
  `allowlist/{lowercase email}` {role: admin|member, name} and `projects/{id}` {name, plan, chat, underlayMeta, updatedAt, updatedBy}
  with the floor-plan JPEG in `projects/{id}/assets/underlay` {dataUrl} (Firestore docs are capped at 1MB).
  Do NOT use Firebase Storage or Cloud Functions — they require the Blaze plan.
- AI: Cloudflare Worker in `worker/` (free plan). Verifies the Firebase ID token itself (Google JWKs, WebCrypto), checks the
  allowlist by reading Firestore REST *as the user*, then calls Anthropic (default, tool-use for structured JSON) or
  an OpenAI-compatible provider (Groq / xAI). Key is a wrangler secret, never in the repo.
- No Firebase config → "local mode" (no login, localStorage). No `VITE_AI_WORKER_URL` → AI disabled, manual editing works.

## Core design rule
Every change to a design is an `Op` (src/types.ts) applied by `applyOps()` (src/lib/ops.ts). UI and AI use the same ops,
so undo/redo, validation and AI edits stay consistent. To add an AI capability: add an Op, handle it in applyOps,
document it in `EDIT_SYSTEM` in worker/src/index.ts.

## Units & conventions
Meters. Floor = X/Z plane, Y up. North = -Z (top of the plan image). Item rotation 0 = back faces north.
Opening.offset = distance from wall.a to the opening center.
Furniture lives in src/catalog.ts as primitive parts in size-fractions (so resizing works). No external 3D assets.

## Commands
`npm run dev` · `npm run build` · `cd worker && npx wrangler dev | npx wrangler deploy`
