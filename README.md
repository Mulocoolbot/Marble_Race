# Marble GP — 70-Race World Championship

**Marble GP** adalah aplikasi web kejuaraan balap kelereng 3D internasional bertema siaran **MotoGP World Feed** dengan **195 negara berdaulat**, **4 region kualifikasi**, format musim penuh **70 balapan**, arsip karier lintas-musim (**Hall of Fame** & **70-Track Records**), serta sinkronisasi **3 Cloud Save Slots** per akun Google melalui **Cloud Firestore**.

---

## Arsitektur & Ringkasan Fitur (Phase 1 – Phase 4)

### Phase 1 — Championship Engine, 195 Negara & Cloud Save Slots
- **195 Negara Berdaulat & 4 Region Kualifikasi (`src/data/`)**:
  - **Africa** (54 negara • 3 grup: `18/18/18` • 18 lolos)
  - **Americas & Oceania** (49 negara • 3 grup: `17/16/16` • 16 lolos)
  - **Asia** (48 negara • 3 grup: `16/16/16` • 16 lolos)
  - **Europe** (44 negara • 2 grup: `22/22` • 14 direct + 1 bonus *Fastest Lap* regional)
  - Setiap negara memiliki pool **10 pembalap unik** (`src/data/racerPools/`) yang diundi pada awal musim.
- **Struktur Kejuaraan 4 Tahap — 70 Balapan (`src/engine/`)**:
  1. **Group Stage** (33 balapan)
  2. **Regional Finals** (20 balapan — Top 5 direct ke World Championship, #6–#10 ke Play-off)
  3. **Elimination Play-off** (5 balapan — 20 negara memperebutkan 2 tiket terakhir)
  4. **World Championship** (12 balapan — 22 finalis memperebutkan gelar Juara Dunia)
- **Random Group Draw Event (`src/pages/GroupDrawPage.tsx`)**: pengundian grup acak interaktif per region sebelum mengunci jadwal musim.
- **State Management & 3 Cloud Save Slots (`src/store/`, `src/services/saveSlotService.ts`, `firestore.rules`)**: Zustand store modular per slice (`auth`, `slot`, `season`, `career`, `ui`) dengan Google Sign-In, validasi kepemilikan `uid`, skema ketat Zod + Firestore rules, dan maksimum 3 slot penyimpanan per akun.

### Phase 2 — 3D Rapier Physics, Dual-Viewport PiP & Broadcast Arena
- **Physics 3D & 70 Lintasan Unik (`src/racing3d/`)**:
  - Simulasi fisika **Rapier3D WASM** (`@dimforge/rapier3d-compat`) + renderer **Three.js** dengan 70 blueprint sirkuit berbeda (*steep_straight*, *banked_sweeper*, *s_chicane*, *hairpin*, *split_path*, *tactical_gentle*) dan 6 tema stadion (`src/racing3d/tracks/`, `src/racing3d/stadiumThemes.ts`).
  - **Conveyor Belt Lift (`src/racing3d/conveyorPhysics.ts`)**: sabuk konveyor bermotor dengan *cleat* fisik tersinkronisasi antara Rapier dan Three.js untuk mengangkat kelereng kembali ke puncak lintasan setiap lap.
  - **Weather System (`src/racing3d/weatherSystem.ts`)**: *Clear*, *Cloudy*, *Rain*, *Heavy Rain*, *Storm*, dan *Windy* dengan dampak fisika gesekan/angin lintang serta atmosfer 3D.
  - **Qualifying Sprint, Yellow Flag + Emergency Marble, & Red Flag (`src/racing3d/raceController.ts`)**: sprint kualifikasi 1 lap untuk Grid Start, deteksi kelereng macet dengan *Emergency Marble* fisik, dan aturan *Red Flag* (`extreme_weather` / `mass_crash` dengan skala poin `0x` / `0.5x` / `1x`).
- **Dual-Viewport Incident Replay (`src/racing3d/cameraManager.ts`, `src/racing3d/replayBuffer.ts`)**:
  - Ring-buffer 300 frame (5 detik pada 60fps) memutar ulang insiden secara *slow-motion* `0.6x` di layar utama sementara layar kecil **Live Race (PiP)** di pojok viewport tetap menayangkan jalannya balapan live via Three.js `setViewport` + `setScissor`.
- **Broadcast HUD (`src/components/race/BroadcastHud.tsx`, `src/components/LiveTimingTower.tsx`)**:
  - **Live Timing Tower (`P1–P22`)** dengan gap berbasis timestamp, indikator *Fastest Lap* ungu, dan *Live Broadcast Banners* ter-throttle (~8 Hz).

### Phase 3 — MotoGP Broadcast Experience, Pure Spectator AI & Dual Video Recorder
- **Branding Marble GP & Animasi Transisi (`src/components/brand/`, `src/components/cinematic/`)**:
  - Tema karbon gelap (`#0A0C10`) & aksen merah balap (`#E10600`) dengan **Marble GP SVG Logo**, **Looping Logo Loader** (orbit ring animasi + progres deterministik), dan **Logo Wipe Transition** antar halaman/fase balapan.
  - **Menu Anthem & 128-BPM Beat-Synced Opening (`src/audio/anthemEngine.ts`)**: musik tema prosedural Web Audio API dan sekuens pembukaan kejuaraan 24-beat sinkronisasi visual.
- **Broadcast Round Flow (`PreRoundStandingsView` & `PostRaceResultFlow`)**:
  - Transisi **Pre-Round Overall Standings** sebelum masuk 3D Track Opening, serta **Post-Race Result Flow** dengan pergerakan peringkat `▲`/`▼`/`—` pada klasemen terbaru.
- **Pure Spectator Mode & Autonomous AI Camera Director (`src/racing3d/cameraDirector.ts`)**:
  - Siaran murni tanpa tombol *Pause*, *1x*, *2x*, *Skip*, atau *manual camera switcher*; **AI Camera Director** otomatis memilih POV terbaik (`Follow Leader`, `Onboard`, `Trackside`, `Drone`, `Grandstand`, `Instant Replay`) dan menampilkannya pada badge POV read-only.
- **Duo Neural Commentators (`src/audio/commentatorEngine.ts`, `src/audio/neuralTtsEngine.ts`, `src/audio/kokoroTtsWorker.ts`)**:
  - **Alex Mercer** (*Lead Commentator*) & **Elena Vance** (*Trackside Analyst*) ditenagai **Kokoro-82M** (`kokoro-js` WebGPU/WASM Web Worker dengan fallback *Web Speech API* + *Live Subtitle Bar* beridentitas pembicara).
- **Master Audio Bus & Dual Video Recorder (`src/audio/audioMasterBus.ts`, `src/services/videoRecorder.ts`, `src/components/RecordingControls.tsx`)**:
  - Menyatukan output `anthemEngine`, `raceAudioEngine` (keramaian penonton `65%` + SFX gesekan/benturan `10–20%`, default `15%`), dan `neuralTtsEngine` (`100%`) ke satu `AudioContext` master bus dengan `MediaStreamAudioDestinationNode`.

### Phase 4 — Career Hall of Fame, Physics & FX Polish, 3D Podium, CI & Hosting
- **Cross-Season Hall of Fame & 70-Track Records (`src/pages/HallOfFamePage.tsx`, `src/components/career/`, `src/services/careerService.ts`)**:
  - Tersinkron ke `users/{uid}/career/hallOfFame` di Cloud Firestore dengan 3 tab: **World Champions** (podium historis tiap musim), **Nation Medal Tally** (akumulasi medali Emas/Perak/Perunggu & total gelar per negara), dan **70-Track Records** (filter per tahap, region/tier, serta pencarian sirkuit/pemegang rekor tercepat).
  - Deteksi real-time **`NEW TRACK RECORD`** saat balapan 3D mencetak *fastest lap* baru.
- **Centralized Physics Tuning, 3D Visual FX & 3D Champion Podium (`src/racing3d/physicsTuning.ts`, `src/racing3d/visualEffects.ts`, `src/racing3d/podiumScene.ts`, `src/components/WorldChampionPodium.tsx`)**:
  - Kalibrasi fisika terpusat (gravitasi, gesekan, koefisien *bounciness*, kecepatan sabuk konveyor, dan profil cuaca), partikel/jejak visual 3D saat balapan, serta adegan **3D World Champion Podium** interaktif dengan konfeti perayaan saat musim ke-70 selesai.
- **Responsive Mobile/Tablet UI, Automated CI & Firebase Hosting**:
  - Audit responsif untuk viewport mobile (`390x844`) dan tablet (`768x1024`) tanpa *horizontal overflow*, ekspansi 5 suite blackbox **Playwright E2E**, pipeline **GitHub Actions CI** (`.github/workflows/ci.yml`), serta konfigurasi produksi **Firebase Hosting** (`firebase.json` + `.firebaserc`).

---

## Kontrol Audio & Perekaman Video (Dual Video Recorder)

### 1. Mode 1 — Record Race 1-Click (Canvas 3D 60fps + Audio Master Bus)
- Tersedia tombol **`REC`** di pojok kanan atas HUD balapan (`LiveRacePage`).
- Merekam `canvas.captureStream(60)` dari renderer Three.js yang digabung langsung dengan stream audio dari `audioMasterBus.getAudioStream()` (komentator Kokoro-JS + penonton + SFX gesekan 10–20%) **tanpa dialog browser**.
- Opsi **`Auto`** (*Auto-Save*) aktif secara default: saat balapan selesai (`FINISHED` / `RED_FLAGGED`) atau tombol Stop diklik, file video otomatis diunduh ke perangkat dengan format `MarbleGP_<event>_<timestamp>.mp4` atau `.webm`.

### 2. Mode 2 — Record Full Event (Header `REC Event`)
- Tersedia tombol **`REC Event`** di header aplikasi (`AppHeader`) untuk merekam seluruh rangkaian DOM event dalam satu file video utuh (Opening Sinematik, Random Group Draw, Pre-Round Standings, Logo Wipe Transition, hingga 3D Live Race).
- Menggunakan `navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 60 }, audio: true, preferCurrentTab: true })` dengan fallback audio dari `audioMasterBus` apabila tab audio tidak disertakan, serta penanganan ramah jika izin ditolak atau dibatalkan.
- Prioritas codec `MediaRecorder`: `video/mp4` (jika didukung browser) → `video/webm;codecs=vp9,opus` → `video/webm;codecs=vp8,opus` → `video/webm`. Setelah unduhan dipicu, object URL dan seluruh track stream lokal langsung dibersihkan (`URL.revokeObjectURL()`).

### 3. Kontrol Audio Spectator
- **`Audio On` / `Muted`**: mute/unmute global seluruh channel Web Audio dan suara komentator.
- **`Voice` / `Text Only`**: mengaktifkan atau mematikan sintesis suara komentator (subtitle tetap tampil secara real-time di **Live Subtitle Bar**).
- **`Mixer`**: mengatur slider **Master** (`100%`), **Commentator** (`100%`), **Crowd Ambience** (`65%`), dan **Marble SFX** (`10–20%`, default `15%`).

---

## Prasyarat & Setup Lokal

- **Node.js 22 LTS** (atau v20+) dan `npm`
- Project **Firebase** dengan **Authentication (Google Sign-In)** dan **Cloud Firestore** aktif (untuk mode cloud production/dev non-mock)

File `.env` dan `.env.local` sudah terdaftar di `.gitignore` agar kredensial lokal tidak ikut ter-commit.

1. Instal dependensi:

   ```bash
   npm install
   ```

2. Salin `.env.example` menjadi `.env.local` dan isi 6 variabel wajib Firebase Web Config:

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

   # Opsional
   VITE_FIREBASE_MEASUREMENT_ID=
   VITE_FIREBASE_USE_EMULATORS=false
   ```

3. Jalankan server pengembangan lokal:

   ```bash
   npm run dev
   ```

---

## Menjalankan Unit Test & Playwright E2E Test

```bash
# Pemeriksaan tipe TypeScript
npm run typecheck

# Linter (Oxlint)
npm run lint

# Seluruh unit & integration test (Vitest)
npm test

# Instal browser Chromium untuk Playwright E2E (sekali saja)
npx playwright install chromium

# Full automated blackbox E2E test (Playwright headless Chromium — 5 spec)
npm run test:e2e

# Build produksi ke folder dist/
npm run build
```

Cakupan 5 spec Playwright di `e2e/`:
1. `01-branding-and-home.spec.ts` — branding Marble GP, tema karbon/merah, distribusi 4 region (195 negara), tombol `REC Event`, dan audit bahasa Inggris.
2. `02-auth-slots-and-draw.spec.ts` — alur `Start` → Google Sign-In → 3 Save Slots → 128-BPM Opening → Random Group Draw 195 negara (`54/49/48/44`) → Save ke Slot 1.
3. `03-standings-and-transitions.spec.ts` — Logo Wipe Transition, tab klasemen 4 tahap, dan transisi Pre-Round Overall Standings.
4. `04-pure-spectator-live-race.spec.ts` — Looping Logo Loader, canvas WebGL aktif, audit Pure Spectator tanpa tombol kontrol manual, badge AI POV & komentator, serta 1-Click Race `REC` auto-download.
5. `05-hall-of-fame-and-responsive.spec.ts` — navigasi 3 tab Hall of Fame (World Champions, Nation Medal Tally, 70-Track Records + filter tahap/region/pencarian) serta audit responsif viewport mobile (`390x844`) dan tablet (`768x1024`) tanpa horizontal overflow.

> **Catatan E2E Testing:** `npm run test:e2e` otomatis menyalakan Vite dev server di `http://127.0.0.1:4173` dengan `VITE_E2E_MOCK_AUTH=true` sehingga seluruh alur Auth, 3 Save Slots, Hall of Fame, 3D Live Race WebGL, dan 1-Click REC berjalan deterministik tanpa popup OAuth eksternal maupun unduhan model 80MB.

---

## GitHub Actions CI Pipeline

Workflow `.github/workflows/ci.yml` berjalan otomatis pada setiap `push` dan `pull_request` ke branch `main` menggunakan Node.js 22 (`ubuntu-latest`) dengan variabel environment dummy/emulator aman (`VITE_FIREBASE_USE_EMULATORS=true` dan `VITE_E2E_MOCK_AUTH=true` pada tahap E2E):
1. `npm ci`
2. `npm run typecheck`
3. `npm run lint`
4. `npm test`
5. `npm run build`
6. `npx playwright install --with-deps chromium`
7. `npm run test:e2e`

---

## Deploy Produksi ke Firebase Hosting

Konfigurasi hosting dan target proyek telah disiapkan di `firebase.json` dan `.firebaserc` (project default: `marble-gp-c7e83`):
- **SPA Rewrite**: semua route (`**`) diarahkan ke `/index.html`.
- **Immutable Cache**: aset bundle di `/assets/**` di-cache dengan `public, max-age=31536000, immutable`.
- **WASM MIME Header**: file `**/*.wasm` (termasuk Rapier3D) disajikan dengan header `Content-Type: application/wasm`.
- **Firestore Security Rules**: aturan ketat kepemilikan `uid`, validasi 3 save slot (`users/{uid}/saveSlots`), dan career archive (`users/{uid}/career/hallOfFame`) berada di `firestore.rules`.

Langkah deploy ke produksi:

```bash
# 1. Pastikan Firebase CLI terpasang dan login ke akun Google project Firebase Anda
npm install -g firebase-tools
firebase login

# 2. Verifikasi seluruh test & build bundle produksi terbaru ke dist/
npm run typecheck && npm run lint && npm test && npm run build

# 3. Deploy Hosting & Firestore Security Rules ke project default (.firebaserc: marble-gp-c7e83)
firebase deploy
```

Atau deploy secara terpisah:

```bash
firebase deploy --only hosting
firebase deploy --only firestore:rules
```
