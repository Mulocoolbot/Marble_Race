# Marble Race Championship (Phase 1)

Aplikasi web manajemen kejuaraan balap kelereng antar-negara dengan 195 negara berdaulat, 4 region kualifikasi, format musim penuh 70 balapan (*Regional Group Stage*, *Regional Finals*, *Play-off*, dan *World Championship*), event *Random Group Draw*, 3 *Cloud Save Slots* per akun Google via Cloud Firestore, serta kontrak bersih `RaceEngineAdapter` yang siap diintegrasikan dengan *Physics Race Engine* pada Phase 2.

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

# Jalankan seluruh automated test (Sprint 1–4)
npm test

# Build produksi
npm run build
```
