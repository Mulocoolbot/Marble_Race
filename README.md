# Marble GP — 70-Race 3D Physics World Championship

[![CI](https://github.com/Mulocoolbot/Marble_Race/actions/workflows/ci.yml/badge.svg)](https://github.com/Mulocoolbot/Marble_Race/actions/workflows/ci.yml)

**Live Demo:** [https://marble-gp-c7e83.web.app](https://marble-gp-c7e83.web.app)

**Marble GP** is a **Pure Spectator 3D Physics Marble Championship** web application styled after a **MotoGP / F1 World Feed** broadcast. Every season pits **195 sovereign nations** (represented with official `flag-icons` textures and **1,950 unique drivers**—10 per nation) across **4 qualifying regions** and a **70-race championship calendar**, simulated in real time with **Rapier3D WASM** physics and **Three.js** arenas, accompanied by autonomous AI camera direction, dual neural commentators, post-race highlight reels, and per-race 3D podium ceremonies.

---

## Key Features (Phases 1 – 7 • Sprints 1 – 25)

### 1. 195 Sovereign Nations, 1,950 Drivers & 70-Race Championship Engine
- **195 Sovereign Countries (`src/data/countries.ts`, `src/data/flagAssets.ts`)**: Official `flag-icons` SVGs mapped to marble surface textures across **4 regional qualifiers**:
  - **Africa**: 54 nations (`18 / 18 / 18` groups • 18 advance)
  - **Americas & Oceania**: 49 nations (`17 / 16 / 16` groups • 16 advance)
  - **Asia**: 48 nations (`16 / 16 / 16` groups • 16 advance)
  - **Europe**: 44 nations (`22 / 22` groups • 14 direct + 1 regional *Fastest Lap* bonus)
- **1,950 Randomized Drivers (`src/data/racerPools/`)**: 10 unique driver names per country, drafted at the start of every season.
- **4-Stage, 70-Race Season Structure (`src/engine/`)**:
  1. **Group Stage** — 33 races across 11 regional groups
  2. **Regional Finals** — 20 races (Top 5 advance directly to the World Championship; #6–#10 enter the Play-off)
  3. **Elimination Play-off** — 5 races (20 nations competing for the final 2 World Championship seats)
  4. **World Championship** — 12 races (22 finalists competing for the World Title)
- **MotoGP Grid-Scaled Scoring & Red Flag Rules (`src/engine/scoring.ts`)**: Dynamic grid-size scoring tables plus `0x` (< 3 laps), `0.5x` (< 50% distance), and `1x` (≥ 50% distance) Red Flag scaling for `extreme_weather` or `mass_crash` stoppages.
- **Interactive Group Draw & 128-BPM Opening (`src/pages/GroupDrawPage.tsx`, `src/components/cinematic/ChampionshipOpeningModal.tsx`)**: Beat-synced opening ceremony leading into the live randomized draw across all 195 countries.

### 2. 70 Winding 3D Circuits, Grounded Biomes & Rapier3D Physics
- **70 Unique 3D Spline Circuits (`src/racing3d/tracks/`, `src/racing3d/trackBuilder.ts`, `src/racing3d/trackSpline.ts`)**: Custom downhill splines featuring *steep_straight*, *banked_sweeper*, *s_chicane*, *hairpin*, *split_path*, and *tactical_gentle* profiles, **apex entry wedges**, and synchronized **motorized conveyor belt lifts** (`src/racing3d/conveyorPhysics.ts`).
- **6 Grounded Terrain Biomes & 12 Landmark Packs (`src/racing3d/biomeCatalog.ts`, `src/racing3d/terrainBuilder.ts`, `src/racing3d/biomeScenery.ts`, `src/racing3d/stadiumDecor.ts`)**:
  - `urban_gp`, `forest_rainforest`, `desert_canyon`, `coastal_tropical`, `alpine_snow`, and `historic_colosseum`
  - Grounded terrain meshes with flora, fauna, animated stadium marble grandstands, pit-stop garages, and regional landmarks.
- **Centralized Physics & Weighted Weather (`src/racing3d/physicsTuning.ts`, `src/racing3d/weatherSystem.ts`, `src/racing3d/weatherWeights.ts`)**: *Clear*, *Cloudy*, *Rain*, *Heavy Rain*, *Storm*, and *Windy* conditions dynamically altering surface grip, wind gusts, lighting, and atmospheric fog.

### 3. Pure Spectator Broadcast Flow, Qualifying, VAR & Post-Race Highlights
- **Pre-Round Standings & Circuit Flyover**: Overall standings table with qualification cutoffs before transitioning via `LogoWipeTransition` into the 3D Track Opening flyover.
- **Staggered Sector-2 Solo Qualifying + 5s Launch Cam PiP (`src/racing3d/raceController.ts`, `src/components/race/QualifyingLeaderboardOverlay.tsx`, `src/components/race/StartingGridLineupView.tsx`)**: Marbles launch sequentially at Sector-2 intervals with a 5-second Launch Cam Picture-in-Picture feed, locking in the **Official Starting Grid Line-Up** before Lights Out.
- **10-Lap Main Race, Yellow Flag Emergency Marble & Delayed `-10s` Replay (`src/racing3d/cameraDirector.ts`, `src/racing3d/cameraManager.ts`, `src/racing3d/replayBuffer.ts`)**:
  - Zero manual race controls (no Pause, 1x/2x, Skip, or manual camera buttons). An autonomous **AI Camera Director** switches across `Follow Leader`, `3rd-Person Racer`, `Trackside`, `Drone`, `Grandstand`, `Finish Cam`, and `Instant Replay`.
  - Stuck marbles trigger a **Yellow Flag** and deploy a physical black-and-white **Emergency Marble** to clear track blockages; incidents trigger a **delayed `-10s` pre-incident replay (`0.6x` slow-mo)** alongside a live race **Picture-in-Picture** viewport.
- **Side-Angle Photo-Finish VAR (`< 0.050s`) (`src/components/race/PhotoFinishVarOverlay.tsx`, `src/racing3d/cameraSightlines.ts`)**: Finishes separated by `< 0.050s` automatically enter an undistorted side-angle `FINISH_CAM` VAR review (`0.2x` slow-mo → freeze-frame with red finish laser → official winner confirmation).
- **30–60s Post-Race Highlight Moments Reel (`src/racing3d/highlightRecorder.ts`, `src/components/race/RaceHighlightsOverlay.tsx`)**: Automatically captures 4–6 top moments during the race (Top-5 battles `< 0.35s`, Yellow/Red Flag causes, and `FINISH_CAM`), compiles a **30–60s broadcast highlight reel** with segment pills (`BATTLE FOR THE LEAD`, `YELLOW FLAG INCIDENT`, `FINISH LINE`), `Clip X / Y` progress, highlight music, and closing commentary—then calls `clear()` immediately to prevent memory growth.
- **Per-Race Cinematic 3D Podium Ceremony (`src/racing3d/podiumScene.ts`, `src/components/race/RacePodiumCeremonyView.tsx`)**: Plays after every Main Race before `PostRaceResultFlow`, featuring 3 `flag-icons` marble trophies (`#1` Gold, `#2` Silver, `#3` Bronze), *dolly-in → low-angle sweep → orbit showcase* camera choreography, rotating stadium spotlights, flag-tinted fireworks & confetti, fanfare audio, and F1/MotoGP lower-third classification before full WebGL/RAF cleanup.

### 4. Local WASM LLM + Kokoro-82M Neural Commentary & 2-Stage Asset Cache
- **Duo Neural Commentators (`src/audio/commentatorEngine.ts`, `src/audio/commentatorTemplates.ts`, `src/audio/neuralTtsEngine.ts`, `src/audio/kokoroTtsWorker.ts`)**: **Alex Mercer** (*Lead Commentator*) and **Elena Vance** (*Trackside Analyst*) powered by **Kokoro-82M** (`kokoro-js` WebGPU/WASM Web Worker) with *Web Speech API* fallback and live subtitles (`LiveSubtitleBar`).
- **Local WASM LLM Worker (`src/audio/llmCommentatorWorker.ts`, `src/audio/llmCommentatorEngine.ts`)**: Optional in-browser **SmolLM2-135M** (`@huggingface/transformers`) generator paired with a 120+ template anti-repeat phrase engine and toggleable in `SettingsModal`.
- **2-Stage Background Asset Cache (`src/services/assetPreloader.ts`)**: Preloads core 3D/WASM/TTS assets in the background on app entry and reports live cache status in `SettingsModal`.

### 5. Dual Video Recorder, Cloud Saves, Hall of Fame & Mobile Landscape Lock
- **Dual Video Recorder (`src/services/videoRecorder.ts`, `src/components/RecordingControls.tsx`)**:
  - **1-Click Race `REC`**: Captures `canvas.captureStream(60)` mixed with `AudioMasterBus` (commentators + crowd ambience `65%` + marble SFX `10–20%`) with auto-download at race completion.
  - **Full-Event `REC Event`**: Captures the entire browser tab across menus, draws, transitions, highlights, and podium ceremonies via `getDisplayMedia`.
- **Firebase Google Auth, 3 Cloud Save Slots & Hall of Fame (`src/services/authService.ts`, `src/services/saveSlotService.ts`, `src/services/careerService.ts`, `firestore.rules`)**: Strict Zod + Firestore security rules per `uid`, 3 save slots, cross-season **World Champions**, **Nation Medal Tally**, and **70-Track Records** (`ALL-TIME TRACK RECORD` detection).
- **Mobile Horizontal / Landscape Orientation Lock (`src/components/MobileOrientationGuard.tsx`)**: Safely requests `screen.orientation.lock('landscape')` on mobile touch interaction and enforces a fullscreen MotoGP rotate-to-landscape guard whenever a touch/mobile device is held in portrait (`< 900px`), without affecting desktop viewports.

---

## Tech Stack

- **Frontend & UI**: React 19, TypeScript 7, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide Icons, `flag-icons`
- **3D & Physics**: Three.js (`^0.187.0`), Rapier3D WASM (`@dimforge/rapier3d-compat ^0.21.0`)
- **AI & Audio**: `kokoro-js` (`^1.2.1`), `@huggingface/transformers` (`^4.3.2` — SmolLM2-135M), procedural Web Audio API (`AudioMasterBus`, `AnthemEngine`, `RaceAudioEngine`)
- **State, Validation & Cloud**: Zustand (`^5.1.0`), Zod (`^4.6.7`), Firebase Auth & Cloud Firestore (`^13.4.0`)
- **Tooling & Testing**: Vite 8, Oxlint, Vitest 5 (`jsdom` + `@testing-library/react`), Playwright E2E (`@playwright/test`)

---

## Project Structure

```text
src/
├── audio/          # AudioMasterBus, AnthemEngine, RaceAudioEngine, CommentatorEngine, Kokoro TTS & SmolLM2 workers
├── components/     # Brand UI, SettingsModal, AuthModal, MobileOrientationGuard, WorldChampionPodium
│   ├── brand/      # MarbleGpLogo, LogoLoadingScreen, LogoWipeTransition
│   ├── career/     # Cross-season Hall of Fame tabs & tables
│   ├── cinematic/  # 128-BPM ChampionshipOpeningModal
│   ├── draw/       # Random Group Draw visualizers
│   └── race/       # BroadcastHud, StartingGridLineupView, PhotoFinishVarOverlay, RaceHighlightsOverlay, RacePodiumCeremonyView, PostRaceResultFlow
├── data/           # 195 sovereign countries, 4 regions, flag assets, 10-racer pools per country
├── engine/         # Draw, scoring, qualification, seasonManager, standings, mock & live race adapters
├── pages/          # HomePage, MainMenuPage, SlotSelectPage, GroupDrawPage, ChampionshipHubPage, LiveRacePage, HallOfFamePage, CountryDirectoryPage
├── racing3d/       # Three.js + Rapier3D engine, 70 track blueprints, 6 biomes, conveyor physics, replayBuffer, highlightRecorder, podiumScene
├── services/       # Firebase config, authService, saveSlotService, careerService, assetPreloader, videoRecorder, e2eMockProvider
├── store/          # Modular Zustand slices (auth, slot, season, career, audioSettings, ui)
└── types/          # Domain TypeScript contracts & Zod validation schemas
e2e/                # Playwright blackbox E2E test suites (01–05 + helpers)
```

---

## Prerequisites & Local Setup

- **Node.js 22 LTS / 24** and `npm`
- A **Firebase** project with **Authentication (Google Sign-In)** and **Cloud Firestore** enabled (for cloud sync outside E2E mock mode)

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create `.env.local` from `.env.example` (`.env` and `.env.local` are gitignored):

   ```bash
   cp .env.example .env.local
   ```

   ```env
   VITE_FIREBASE_API_KEY=...
   VITE_FIREBASE_AUTH_DOMAIN=...
   VITE_FIREBASE_PROJECT_ID=...
   VITE_FIREBASE_STORAGE_BUCKET=...
   VITE_FIREBASE_MESSAGING_SENDER_ID=...
   VITE_FIREBASE_APP_ID=...

   # Optional
   VITE_FIREBASE_MEASUREMENT_ID=
   VITE_FIREBASE_USE_EMULATORS=false
   ```

3. Start the local dev server:

   ```bash
   npm run dev
   ```

---

## Available Scripts & Automated Testing

```bash
# TypeScript typecheck
npm run typecheck

# Oxlint static analysis
npm run lint

# Vitest unit, integration & 5-match WebGL/Rapier disposal stress tests
npm test

# Install Chromium for Playwright E2E (one-time setup)
npx playwright install chromium

# Full automated Playwright E2E suite (5 spec files)
npm run test:e2e

# Production build into dist/
npm run build
```

### Playwright E2E Coverage (`e2e/`)
1. `01-branding-and-home.spec.ts` — Marble GP branding, carbon/red theme, Settings persistence (including `Local AI Commentary` toggle & Persistent Cache status badge), Main Menu navigation, and English-only UI audit.
2. `02-auth-slots-and-draw.spec.ts` — `START` → Google Sign-In → 3 vertical Save Slots → 128-BPM Opening → Random Group Draw across 195 nations (`54/49/48/44`) → save to Slot 1.
3. `03-standings-and-transitions.spec.ts` — Logo Wipe Transition, 4-stage standings tabs, and Pre-Round Overall Standings flow.
4. `04-pure-spectator-live-race.spec.ts` — Fullscreen 3D WebGL arena, Pure Spectator controls audit, zero Subtitle/Tower overlap, 1-Click `REC` auto-download, plus verification of `StartingGridLineupView`, `PhotoFinishVarOverlay`, `RaceHighlightsOverlay`, and `RacePodiumCeremonyView`.
5. `05-hall-of-fame-and-responsive.spec.ts` — Hall of Fame 3 tabs + 70-track filters, Mobile Landscape Orientation Lock (`390x844` portrait guard → `844x390` landscape full UI), and responsive zero-overflow checks across mobile landscape and tablet (`768x1024`).

> **Note:** `npm run test:e2e` launches Vite on `http://127.0.0.1:4173` with `VITE_E2E_MOCK_AUTH=true` so Auth, 3 Save Slots, Hall of Fame, WebGL rendering, and `REC` download run deterministically without external OAuth popups.

---

## GitHub Actions CI & Firebase Hosting Deployment

The workflow in [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every `push` and `pull_request` to `main` on `ubuntu-latest` (Node.js 24):
`npm ci` → `npm run typecheck` → `npm run lint` → `npm test` → `npm run build` → `npx playwright install --with-deps chromium` → `npm run test:e2e`.

Production hosting is configured in [`firebase.json`](firebase.json) and [`.firebaserc`](.firebaserc) (project: `marble-gp-c7e83`) with SPA rewrites to `/index.html`, immutable `/assets/**` caching, `Content-Type: application/wasm` headers for Rapier3D, and strict Firestore rules in [`firestore.rules`](firestore.rules).

```bash
# Verify locally and build production bundle
npm run typecheck && npm run lint && npm test && npm run build

# Deploy Hosting & Firestore Security Rules
firebase login
firebase deploy
```

Or deploy targets individually:

```bash
firebase deploy --only hosting
firebase deploy --only firestore:rules
```
