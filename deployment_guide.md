# Deployment Guide

Hyperion Editor is structured so the **static frontend** (`dist/`) and the **API server** (`server.ts`) can either be deployed separately (CDN + API service) or served together from a single Node.js process.

---

## Architecture Overview

- **Static Frontend (`dist/`)**: Built by Vite (`npm run build`). Includes the Studio (`/`), Documentation (`/docs/`), Community Forum (`/forum/`), client-side FFmpeg WebAssembly (`/vendor/ffmpeg/`), local IndexedDB storage, and Firebase client SDK (`src/scripts/firebase-client.ts`).
- **API Server (`server.ts`)**: Single-file Express server providing `/api/health` and `/api/ai/agent` (Gemini edit planning with Firebase ID token verification). Runs directly on **Node.js 22+** with no build step or Vite dependency in production.

---

## Option A: Split Deployment (CDN Frontend + Standalone API Server)

### 1. Deploy the Standalone API Server

Deploy `server.ts` with `package.json` (and `package-lock.json` / `bun.lock`) to any Node.js 22+ host (Cloud Run, Railway, Fly.io, Render, or a VM/container).

**Start command:**
```bash
npm run start:api
```
This runs:
```bash
API_ONLY=true NODE_ENV=production node server.ts
```

**Environment variables:**

| Variable | Required | Description |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Google Gemini API key for `/api/ai/agent` |
| `FIREBASE_PROJECT_ID` | Yes* | Firebase project ID used to verify user ID tokens (*falls back to `firebase-applet-config.json` if present) |
| `CORS_ORIGIN` | Recommended | Comma-separated CDN origin(s), e.g. `https://app.example.com` (defaults to `*` when `API_ONLY=true`) |
| `API_ONLY` | Yes | Set to `true` to run only `/api/*` endpoints without serving `dist/` |
| `PORT` | No | Listening port (defaults to `3000`) |

**Verify the server:**
```bash
curl https://api.example.com/api/health
# Expected: {"ok":true}
```

---

### 2. Build and Push the Static Frontend to a CDN

Set `VITE_API_BASE_URL` to your deployed API server origin before building:

```bash
VITE_API_BASE_URL=https://api.example.com npm run build
```

Because `firebase-applet-config.json` is gitignored, set your Firebase web client config in your CDN/CI build environment (e.g. Netlify Environment Variables) if you want Google Sign-In and Firestore enabled:
- Either `VITE_FIREBASE_CONFIG` (paste the JSON contents of `firebase-applet-config.json`), **or**
- Individual variables: `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_DATABASE_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, and `VITE_FIREBASE_MESSAGING_SENDER_ID`.

Upload the entire `dist/` directory to your CDN or static host (Cloudflare Pages, Vercel, Netlify, Amazon S3 + CloudFront, or Firebase Hosting).

**Alternatively (runtime edge config):** If you build `dist/` without `VITE_API_BASE_URL`, you can inject the API URL at the CDN/HTML level using either:
- `<meta name="hyperion-api-base" content="https://api.example.com">`
- `<script>window.__HYPERION_API_BASE__ = 'https://api.example.com';</script>`

**CDN static routing notes:**
- `dist/` is a multi-page static bundle with `index.html`, `docs/index.html`, and `forum/index.html`—standard static directory indexing (`/` → `index.html`, `/docs/` → `docs/index.html`, `/forum/` → `forum/index.html`) works out of the box.
- Set `Cache-Control: no-store, max-age=0` on `/coi-serviceworker.js` and `/coi-service-worker.js` if your CDN overrides cache headers, so legacy service workers deregister cleanly for Google Sign-In popups.
- Long-term immutable caching (`Cache-Control: public, max-age=31536000, immutable`) is safe for `dist/assets/*`.

---

### 3. Configure Firebase for Your CDN Domain

1. In the **Firebase Console**, go to **Authentication → Settings → Authorized domains** and add your CDN hostname (e.g. `app.example.com`) so Google Sign-In popups work.
2. Ensure your Firestore security rules (`firestore.rules`) are deployed to your Firebase project.

---

## Option B: Single-Origin Full-Stack Deployment

If you want one Node.js service to serve both the static frontend and the API on the same domain (no `CORS_ORIGIN` or `VITE_API_BASE_URL` needed):

1. Build the static frontend:
   ```bash
   npm run build
   ```
2. Set environment variables (`GEMINI_API_KEY`, `PORT`, and optionally `FIREBASE_PROJECT_ID`).
3. Start the server in production mode:
   ```bash
   NODE_ENV=production npm start
   ```
   When `dist/` exists and `API_ONLY` is not `true`, `server.ts` serves `dist/` for `/`, `/docs`, `/forum`, and handles `/api/*`.

---

## Local Development & Verification

```bash
# Install dependencies
npm install

# Run full-stack dev server (Express + Vite middleware on port 3000)
npm run dev

# Build static production bundle into dist/
npm run build

# Lint Firestore security rules
npm run lint
```
