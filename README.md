# Marble Race Championship

Aplikasi web kejuaraan balap kelereng 3D antar-negara dengan 195 negara berdaulat, 4 region kualifikasi, format musim penuh 70 balapan (*Regional Group Stage*, *Regional Finals*, *Play-off*, dan *World Championship*), event *Random Group Draw*, serta 3 *Cloud Save Slots* per akun Google via Cloud Firestore.

## Fitur Utama

- **Physics 3D & 70 Lintasan Unik (`src/racing3d/`)**:
  - Simulasi fisika **Rapier3D** (`@dimforge/rapier3d-compat`) dengan 70 blueprint lintasan berbeda (*hairpin*, *S-chicane*, *banked sweeper*, *split path*, *steep chute*) dan 6 tema stadion.
  - **Conveyor Belt Lift**: sabuk konveyor bermotor (*cleat* fisik tersinkronisasi antara Rapier dan Three.js) yang mengangkat kelereng kembali ke puncak lintasan tiap lap.
  - **Weather System**: *Clear*, *Cloudy*, *Rain*, *Heavy Rain*, *Storm*, dan *Windy* dengan dampak fisika gesekan & angin lintang serta atmosfer 3D.
  - **Qualifying Sprint, Yellow Flag & Emergency Marble, Red Flag**: sprint kualifikasi 1 lap untuk Grid Start, deteksi kelereng macet dengan Emergency Marble fisik, serta aturan Red Flag (`extreme_weather` / `mass_crash`).
- **6 POV Camera Manager & Dual-Viewport Incident Replay (`src/racing3d/cameraManager.ts`, `src/racing3d/replayBuffer.ts`)**:
  - 6 mode kamera: `Follow Leader`, `Racer 3rd-Person` (pilih kelereng langsung dari leaderboard), `Trackside` (per sektor otomatis), `Drone`, `Spectator` (grandstand), dan `Incident Replay`.
  - Ring-buffer ~300 frame (5 detik pada 60fps) memutar ulang insiden secara *slow-motion* di layar utama sementara layar kecil **PiP (Picture-in-Picture)** tetap menayangkan jalannya balapan live via Three.js `setViewport` + `setScissor`.
- **Broadcast HUD (`src/components/race/BroadcastHud.tsx`)**:
  - Live Leaderboard (`P1–P22`) dengan jarak waktu berbasis timestamp, indikator *Fastest Lap* (ungu), Live Broadcast Banners, Camera Switcher Bar, serta pembaruan HUD ter-throttle (~8 Hz) tanpa re-render React 60fps.
- **Procedural Audio Mixer & Camera-Aware English Commentator (`src/audio/`)**:
  - Web Audio API procedural crowd ambience, reaksi dinamis (*cheer*, *gasp*, *roar*), dan SFX gesekan/benturan kelereng (default **15%**, terkalibrasi di rentang **10–20%**) agar tidak menenggelamkan komentator (`100%`) dan sorakan penonton (`65%`).
  - Komentator bahasa Inggris otomatis berbasis `CameraFocusContext` dengan antrean prioritas P1–P3, cooldown anti-spam, integrasi statistik musim pembalap, output **Web Speech API** + **Live Subtitle Bar**.

## Kontrol Kamera & Audio (Phase 2 Live Arena)

- **Kontrol Kamera (6 POV + PiP Replay):**
  - Gunakan **Camera Switcher Bar** di bawah viewport 3D untuk beralih cepat antara `Follow Leader`, `3rd-Person`, `Trackside`, `Drone`, `Spectator`, dan `Incident Replay`.
  - Klik baris pembalap mana pun pada **Live Timing Tower** (atau pilih lewat dropdown saat di mode `3rd-Person`) untuk langsung mengikuti di belakang kelereng tersebut.
  - Saat **Instant Replay (0.6x)** aktif, layar kecil **Live Race (PiP)** di pojok viewport tetap menayangkan balapan live; gunakan **`Hide Live PiP` / `Show Live PiP`** untuk toggle atau **`Back to Live`** (maupun tombol tutup pada kotak PiP) untuk kembali ke siaran langsung.
- **Kontrol Audio & Komentator:**
  - Klik **`Audio On` / `Muted`** untuk mute/unmute global seluruh channel Web Audio dan suara TTS.
  - Klik **`Voice` / `Text Only`** untuk mengaktifkan atau mematikan pembacaan suara **Web Speech API** (ketika dimatikan atau browser tidak memiliki voice Inggris, narasi tetap tampil di **Live Subtitle Bar**).
  - Buka tombol **`Mixer`** untuk mengatur slider **Master** (`100%`), **Commentator** (`100%`), **Crowd Ambience** (`65%`), dan **Marble SFX** (`10–20%`, default `15%`), atau klik **`Defaults`** untuk kembali ke setelan awal.

## Prasyarat

- Node.js LTS (v20+ direkomendasikan)
- Project Firebase dengan **Authentication (Google Sign-In)** dan **Cloud Firestore** aktif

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

## Menjalankan & Verifikasi Aplikasi

```bash
# Instal dependensi
npm install

# Jalankan server pengembangan lokal
npm run dev

# Pemeriksaan tipe TypeScript
npm run typecheck

# Linter
npm run lint

# Jalankan seluruh automated test (Sprint 1–8)
npm test

# Build produksi
npm run build
```
