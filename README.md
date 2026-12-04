# 🏠 Dirati (דירתי)

Upload an apartment floor plan (PDF or image) → AI turns it into a 3D model → redesign it together:
take down / add walls, doors and windows, paint walls, change floors, furnish rooms and the kitchen —
by **drag & drop** or by **typing/speaking** ("paint the bedroom sage green", "צבע את הסלון בבז׳").

Private: Google sign-in, and only people you add can get in.

```
Browser (GitHub Pages, free)                   Cloudflare Worker (free)         Claude API
React + three.js 3D editor  ── ID token ──▶    verifies sign-in + guest list ─▶ (or Groq / Grok)
        │                                      holds the API key
        └── Google sign-in + designs ──▶ Firebase (free Spark plan: Auth + Firestore)
```

**Why these services:** all have free tiers that **don't go to sleep** when nobody uses them.
(Supabase free projects pause after 7 days of inactivity, so it's not used here.)
No Blaze/credit card needed on Firebase — the app does **not** use Firebase Storage (which now
requires Blaze); the floor-plan image is compressed and kept in Firestore.

**No Blender needed.** Walls, doors, windows and ~40 furniture pieces are generated in code from
simple shapes, so there are no 3D model files to make or license.

---

## Try it right now (no accounts needed)

```bash
npm install
npm run dev        # → http://localhost:5173
```

Without configuration it runs in **local mode**: no login, designs saved in your browser, a sample
apartment to play with. Everything works except the AI features.

---

## One-time setup (≈30 min)

### 1. GitHub repo
```bash
cd ~/dev/dirati
git init -b main && git add -A && git commit -m "Dirati: first version"
gh repo create dirati --public --source=. --push      # or create it on github.com and `git push`
```
GitHub Pages on a free account needs a **public** repo. That's fine: there are no secrets in the
code (the AI key lives only in Cloudflare, and Firebase is locked by `firestore.rules`).

Then on GitHub: **Settings → Pages → Build and deployment → Source: "GitHub Actions"**.

### 2. Firebase (login + database)
1. https://console.firebase.google.com → **Add project** → name `dirati` (Analytics: off). Stay on the free **Spark** plan.
2. **Build → Authentication → Get started → Google → Enable** (pick your support email).
3. **Authentication → Settings → Authorized domains → Add domain:** `alexyershov1.github.io`
4. **Build → Firestore Database → Create database** → production mode → location `eur3` (Europe).
5. **Firestore → Rules** → paste the contents of [`firestore.rules`](firestore.rules) → Publish.
6. **Firestore → Data → Start collection** `allowlist` → Document ID = **your Gmail address in lower case**
   → field `role` (string) = `admin` → Save. *(After this you add everyone else from the app's 👥 People button.)*
7. **Project settings (⚙️) → General → Your apps → Web app `</>`** → register "dirati" (no Hosting) →
   copy `apiKey`, `authDomain`, `projectId`, `appId`.

### 3. AI key
You need an **API key** from https://console.anthropic.com (Settings → API keys), with a little prepaid credit.
A Claude Pro subscription doesn't include API access, so the API is billed separately (pay as you go). Each request
usually costs cents. **Set a monthly spend limit** in the Console (Settings → Limits) so it can't surprise you.

Prefer free? The worker also speaks **Groq** (the free key Alechki uses — set `AI_PROVIDER = "groq"`)
or **xAI Grok** (`AI_PROVIDER = "xai"`). Claude is noticeably better at reading floor plans.

**Never paste API keys into chats, code or GitHub.** They go only into Cloudflare via the command below.

### 4. Cloudflare Worker (the AI middleman)
```bash
cd worker
npm install
npx wrangler login                     # free Cloudflare account
# edit wrangler.toml → FIREBASE_PROJECT_ID = "<your firebase project id>"
npx wrangler secret put GROQ_API_KEY          # paste the key when asked
npx wrangler deploy                    # prints https://dirati-ai.<you>.workers.dev
```

### 5. Tell the website where everything is
GitHub repo → **Settings → Secrets and variables → Actions → Variables tab → New repository variable**:

| Variable | Value |
|---|---|
| `VITE_FIREBASE_API_KEY` | from step 2.7 |
| `VITE_FIREBASE_AUTH_DOMAIN` | `<project>.firebaseapp.com` |
| `VITE_FIREBASE_PROJECT_ID` | `<project>` |
| `VITE_FIREBASE_APP_ID` | from step 2.7 |
| `VITE_AI_WORKER_URL` | `https://dirati-ai.<you>.workers.dev` |

Then **Actions → Deploy to GitHub Pages → Run workflow** (or just push).
The site will be at **https://alexyershov1.github.io/dirati/**.

For local dev with login + AI: copy `.env.example` to `.env.local` and fill the same values.

### 6. Invite people
Open the site → sign in → **👥 People** → add your wife's / family's Gmail addresses.
Anyone else who signs in sees "not on the guest list" — and the database and AI refuse them too.

---

## Using it
- **📄 Upload floor plan** → *Build 3D with AI* (20–60 s). Check the result with the **Plan image** overlay;
  fix with the tools or just tell the AI ("the bathroom wall should be 40cm further left").
  Or choose *Trace it myself* and draw walls over the image in top view.
- **Select / move**: click anything. Drag furniture. `R` rotates 90° (`Shift+R` 15°), `Delete` removes, `Ctrl/⌘+Z` undo.
- **Draw walls**: click, click, click… right-click / `Esc` to stop. Snaps to corners and straight lines.
- **Add door / window**: choose the tool, click a wall.
- **Cut walls** lowers walls to see inside; **Top** gives a plan view; 📷 saves a picture.
- **Ask AI** tab: type or 🎙️ speak (Hebrew / English / Russian).
- Designs autosave and are shared with everyone on the guest list (📁 Designs).

## Project layout
```
src/
  types.ts           data model (walls, openings, rooms, items) + the Op language
  lib/ops.ts         applyOps(): every edit (UI or AI) goes through here → uniform undo/redo
  catalog.ts         furniture built from primitives (add new items here)
  three/             3D scene: walls with cut-outs, floors, furniture, camera
  components/        panels, chat, dialogs, auth gate
  lib/projects.ts    Firestore persistence (or localStorage in local mode)
worker/src/index.ts  Cloudflare Worker: auth check + AI prompts
firestore.rules      who can read/write what
```

## Free-tier limits (plenty for a family)
- Firestore Spark: 1 GiB stored, 50k reads / 20k writes per day.
- Cloudflare Workers Free: 100k requests/day, 10 ms CPU per request (waiting on the AI doesn't count).
- GitHub Pages: public repo, ~100 GB/month bandwidth.
