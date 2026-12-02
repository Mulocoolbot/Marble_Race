# Marble GP — 70-Race World Championship

**Marble GP** adalah aplikasi web kejuaraan balap kelereng 3D internasional bertema siaran **MotoGP World Feed** dengan **195 negara berdaulat**, **4 region kualifikasi**, format musim penuh **70 balapan**, serta sinkronisasi **3 Cloud Save Slots** per akun Google melalui **Cloud Firestore**.

---

## Ringkasan Fitur (Phase 1 – Phase 3)

### Phase 1 — Championship Engine, 195 Negara & Cloud Save Slots
- **195 Negara Berdaulat & 4 Region Kualifikasi (`src/data/`)**:
  - **Africa** (54 negara • 3 grup: `18/18/18` • 18 lolos)
  - **Americas & Oceania** (49 negara • 3 grup: `17/16/16` • 16 lolos)
  - **Asia** (48 negara • 3 grup: `16/16/16` • 16 lolos)
  - **Europe** (44 negara • 2 grup: `22/22` • 14 direct + 1 bonus *Fastest Lap* regional)
- **Struktur Kejuaraan 4 Tahap (70 Balapan)**:
  1. **Group Stage** (33 balapan)
  2. **Regional Finals** (20 balapan — Top 5 direct ke World Championship, #6–#10 ke Play-off)
  3. **Elimination Play-off** (5 balapan — 20 negara memperebutkan 2 tiket terakhir)
  4. **World Championship** (12 balapan — 22 finalis memperebutkan gelar Juara Dunia)
- **Random Group Draw Event (`src/pages/GroupDrawPage.tsx`)**: pengundian grup acak interaktif per region sebelum mengunci jadwal musim.
- **3 Cloud Save Slots (`src/services/saveSlotService.ts`, `firestore.rules`)**: autentikasi Google Sign-In dengan validasi kepemilikan `uid` dan maksimum 3 slot penyimpanan per akun.

### Phase 2 — 3D Rapier Physics, Dual-Viewport PiP & Broadcast Arena
- **Physics 3D & 70 Lintasan Unik (`src/racing3d/`)**:
  - Simulasi fisika **Rapier3D** (`@dimforge/rapier3d-compat`) + renderer **Three.js** dengan 70 blueprint sirkuit berbeda (*hairpin*, *S-chicane*, *banked sweeper*, *split path*, *steep chute*) dan 6 tema stadion.
  - **Conveyor Belt Lift**: sabuk konveyor bermotor (*cleat* fisik tersinkronisasi antara Rapier dan Three.js) yang mengangkat kelereng kembali ke puncak lintasan setiap lap.
  - **Weather System**: *Clear*, *Cloudy*, *Rain*, *Heavy Rain*, *Storm*, dan *Windy* dengan dampak fisika gesekan & angin lintang serta atmosfer 3D.
  - **Qualifying Sprint, Yellow Flag + Emergency Marble, & Red Flag**: sprint kualifikasi 1 lap untuk Grid Start, deteksi kelereng macet dengan *Emergency Marble* fisik, dan aturan *Red Flag* (`extreme_weather` / `mass_crash` dengan skala poin `0x` / `0.5x` / `1x`).
- **Dual-Viewport Incident Replay (`src/racing3d/cameraManager.ts`, `src/racing3d/replayBuffer.ts`)**:
  - Ring-buffer 300 frame (5 detik pada 60fps) memutar ulang insiden secara *slow-motion* `0.6x` di layar utama sementara layar kecil **Live Race (PiP)** di pojok viewport tetap menayangkan jalannya balapan live via Three.js `setViewport` + `setScissor`.
- **Broadcast HUD (`src/components/race/BroadcastHud.tsx`)**:
  - **Live Timing Tower (`P1–P22`)** dengan gap berbasis timestamp, indikator *Fastest Lap* ungu, dan *Live Broadcast Banners* ter-throttle (~8 Hz).

### Phase 3 — MotoGP Broadcast Experience, Pure Spectator AI & Dual Video Recorder
- **Branding Marble GP & Animasi Transisi (`src/components/brand/`, `src/components/cinematic/`)**:
  - Tema karbon gelap (`#0A0C10`) & aksen merah balap (`#E10600`) dengan **Marble GP SVG Logo**, **Looping Logo Loader** (orbit ring animasi + progres deterministik), dan **Logo Wipe Transition** antar halaman/fase balapan.
  - **Menu Anthem & 128-BPM Beat-Synced Opening (`src/audio/anthemEngine.ts`)**: musik tema prosedural Web Audio API dan sekuens pembukaan kejuaraan 24-beat sinkronisasi visual.
- **Broadcast Round Flow (`PreRoundStandingsView` & `PostRaceResultFlow`)**:
  - Transisi **Pre-Round Overall Standings** sebelum masuk 3D Track Opening, serta **Post-Race Result Flow** dengan pergerakan peringkat `▲`/`▼`/`—` pada klasemen terbaru.
- **Pure Spectator Mode & Autonomous AI Camera Director (`src/racing3d/cameraDirector.ts`)**:
  - Siaran murni tanpa tombol *Pause*, *1x*, *2x*, *Skip*, atau *manual camera switcher*; **AI Camera Director** otomatis memilih POV terbaik (`Follow Leader`, `Onboard`, `Trackside`, `Drone`, `Grandstand`, `Instant Replay`) dan menampilkannya pada badge POV read-only.
- **Duo Neural Commentators (`src/audio/commentatorEngine.ts`, `src/audio/neuralTtsEngine.ts`)**:
  - **Alex Mercer** (*Lead Commentator*) & **Elena Vance** (*Trackside Analyst*) ditenagai **Kokoro-82M** (`kokoro-js` WebGPU/WASM Web Worker dengan fallback *Web Speech API* + *Live Subtitle Bar* beridentitas pembicara).
- **Master Audio Bus & Dual Video Recorder (`src/audio/audioMasterBus.ts`, `src/services/videoRecorder.ts`, `src/components/RecordingControls.tsx`)**:
  - Menyatukan output `anthemEngine`, `raceAudioEngine` (keramaian penonton `65%` + SFX gesekan/benturan `10–20%`, default `15%`), dan `neuralTtsEngine` (`100%`) ke satu `AudioContext` master bus dengan `MediaStreamAudioDestinationNode`.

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

## Prasyarat

- **Node.js** LTS (v20+ direkomendasikan)
- Project **Firebase** dengan **Authentication (Google Sign-In)** dan **Cloud Firestore** aktif (untuk mode cloud production/dev non-mock)

---

## Setup `.env.local`

File `.env` dan `.env.local` sudah terdaftar di `.gitignore` agar kredensial lokal tidak ikut ter-commit.

1. Salin `.env.example` menjadi `.env.local`:

   ```bash
   cp .env.example .env.local
   ```

2. Isi 6 variabel wajib Firebase Web Config di `.env.local`:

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

3. Deploy aturan keamanan `firestore.rules` ke project Firebase Anda agar validasi kepemilikan `uid` dan batas 3 slot penyimpanan aktif.

---

## Menjalankan & Verifikasi Aplikasi

```bash
# 1. Instal dependensi
npm install

# 2. Instal browser Chromium untuk Playwright E2E (sekali saja)
npx playwright install chromium

# 3. Jalankan server pengembangan lokal
npm run dev

# 4. Pemeriksaan tipe TypeScript
npm run typecheck

# 5. Linter (Oxlint)
npm run lint

# 6. Jalankan seluruh unit & integration test (Vitest)
npm test

# 7. Jalankan full blackbox E2E test (Playwright headless Chromium)
npm run test:e2e

# 8. Build produksi
npm run build
```

> **Catatan E2E Testing:** `npm run test:e2e` otomatis menyalakan Vite dev server di `http://127.0.0.1:4173` dengan `VITE_E2E_MOCK_AUTH=true` sehingga alur Google Sign-In, 3 Save Slots, Random Group Draw, Pre-Round Standings, 3D Live Race WebGL, dan 1-Click REC auto-download berjalan deterministik tanpa popup OAuth eksternal maupun unduhan model 80MB.
