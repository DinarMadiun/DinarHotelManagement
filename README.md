# Hotel Din.Ar — Sistem Manajemen Hotel

Aplikasi operasional harian dan pelaporan kas untuk **Hotel Din.Ar**, dibangun dengan **Next.js 16 (App Router)**, **React 19**, **Prisma 5**, **PostgreSQL (Supabase)**, dan **Tailwind CSS 4**.

Semua validasi bisnis, perhitungan tarif/kas, pembatasan data, dan otorisasi **Kunci Keuangan** dijalankan di server. Keadaan UI di browser bukan pengendali akses.

---

## Fitur Utama

- **Reservasi & Front Desk (`/reservasi`):** buat reservasi atau walk-in cepat dalam 1 form responsif (pencarian tamu langganan, alamat wajib 1 baris maks. 200 karakter, multi-kamar per kunjungan, preview harga dari server, potongan harga dengan audit Kunci Keuangan > 20%), check-in, pindah kamar, perpanjangan menginap, dan check-out dengan perhitungan biaya late check-out 10% (`CHARGE` atau `WAIVE`).
- **Buku Tamu & Kunjungan (`/kunjungan/[id]/print`):** penomoran `nomorBukuTamu` integer per kunjungan (`Kunjungan` & `SequenceCounter` dengan reset tahunan/bulanan/tanpa reset), alokasi pembayaran multi-kamar proporsional dalam Rupiah bulat (`paymentGroupId`), serta tampilan cetak kuitansi kunjungan dengan terbilang Rupiah.
- **Folio & Kasir (`/folio`):** pencatatan biaya tambahan, pembayaran berbasis metode `TUNAI`, `TRANSFER`, dan `REDDOORZ` (serta void tergrup yang dilindungi Kunci Keuangan).
- **Data Tamu (`/tamu`):** pengelolaan profil tamu, enkripsi AES-256-GCM dan masking nomor identitas (KTP/Paspor/SIM), penanda tamu langganan, serta hitungan WNI/WNA untuk pelaporan manual melalui portal resmi [APOA Imigrasi](https://apoa.imigrasi.go.id) *(ekspor CSV APOA sengaja ditiadakan demi privasi)*.
- **Pengeluaran & Kas Kecil (`/pengeluaran`):** pencatatan pengeluaran harian, alokasi beban berulang, dan mutasi kas kecil (mode *write-only* saat Kunci Keuangan terkunci; daftar & saldo hanya terlihat saat Kunci Keuangan terbuka).
- **Tutup Hari / Night Audit (`/tutup-hari`) & Laporan (`/laporan`):** hari bisnis berbasis WIB (`Asia/Jakarta`) dan `Property.cutOffHariBisnis`, laporan kas harian/MTD/YTD (`uangMasuk` per `TUNAI`/`TRANSFER`/`REDDOORZ`, `uangKeluar`, `labaKas`, versi `WIB_CASH_V2`), serta rekonsiliasi **"Setoran & Selisih Kas"** (*blind count* saat terkunci).
- **Ekspor CSV Terjaga (`/api/exports/daily`, `/api/exports/monthly`):** CSV UTF-8 dengan BOM (`;`), angka Rupiah bulat polos, tanggal WIB, sanitasi injeksi formula (`=`, `+`, `-`, `@`, tab, CR), tanpa data pribadi tamu, wajib Kunci Keuangan, dan tercatat di `AuditLog` (`EXPORT`).
- **Keamanan Berlapis:** 1 role operasional kerja (`STAFF` + pemetaan kompatibilitas role lama), wajib ganti sandi untuk akun baru/seed, pencabutan sesi (`sessionVersion`), login throttling atomik (`LoginThrottle` + `LoginAttemptLog`), proteksi CSRF origin ketat (`CSRF_ALLOWED_ORIGINS`), dan **Kunci Keuangan** global (sesi 15 menit + lockout bertingkat).

---

## Struktur Direktori

```text
hotel-app/
├── docs/                  # Dokumentasi proyek, panduan staf, keputusan, runbook & audit
├── prisma/
│   ├── migrations/        # Migrasi SQL manual M2 & rollback
│   ├── scripts/           # Skrip data opsional (legacy Option A & dev scratch)
│   ├── schema.prisma      # Skema PostgreSQL (27 model)
│   └── seed.ts            # Seed dummy khusus pengembangan lokal
├── scripts/               # Skrip operator ber-guard (admin, kunci keuangan, seed M2B, verifikasi)
├── src/
│   ├── app/
│   │   ├── (dashboard)/   # Halaman dashboard operasional & keuangan
│   │   ├── api/           # Route handler Next.js tervalidasi server
│   │   ├── ganti-password/
│   │   ├── kunjungan/[id]/print/
│   │   └── login/
│   ├── components/        # Shell navigasi & kontrol Kunci Keuangan
│   ├── lib/               # Utilitas bisnis, WIB, keamanan, kas, CSV, validasi & unit tests
│   └── middleware.ts      # Proteksi sesi & redirect autentikasi
└── vitest.config.mjs      # Konfigurasi test Vitest
```

---

## Variabel Lingkungan

Lihat daftar lengkap di [`.env.example`](file:///d:/Sistem%20Manajemen%20Hotel/hotel-app/.env.example). Jangan pernah commit file `.env*` asli atau nilai rahasia ke Git.

| Variabel | Wajib | Keterangan |
| --- | --- | --- |
| `DATABASE_URL` | Ya | Connection string PostgreSQL runtime (di Supabase gunakan transaction pooler port `6543` + `?pgbouncer=true`). |
| `DIRECT_URL` | Ya | Connection string PostgreSQL direct/session (di Supabase gunakan session pooler port `5432` untuk skrip CLI & `psql`). |
| `NEXTAUTH_SECRET` | Ya | Secret penandatangan JWT sesi login (acak kuat; tidak ada nilai fallback). |
| `ENCRYPTION_KEY` | Ya | Kunci enkripsi AES-256-GCM untuk nomor identitas tamu (ganti hanya lewat `scripts/rotate-encryption-key.ts` jika data tamu sudah ada). |
| `LOGIN_ATTEMPT_HMAC_SECRET` | Ya | Secret khusus tepat **64 karakter hex** (32 byte) untuk HMAC username tak dikenal pada `LoginAttemptLog`/`LoginThrottle`. |
| `CSRF_ALLOWED_ORIGINS` | Ya | Daftar origin sah dipisah koma (tanpa `/` akhir atau wildcard), mis. `http://localhost:3000` atau `https://dinarmanagement.vercel.app`. |
| `SEED_DEFAULT_PASSWORD_HASH` | Opsional | Override hash password default seed lama untuk deteksi ganti sandi wajib. |

---

## Pengembangan Lokal

```powershell
cd "D:\Sistem Manajemen Hotel\hotel-app"
pnpm install
pnpm dev
```

Buka `http://localhost:3000`. Pastikan `CSRF_ALLOWED_ORIGINS` mencakup `http://localhost:3000` dan database lokal sudah memakai skema M2 terbaru (lihat [RUNBOOK-M2-TEST.md](file:///d:/Sistem%20Manajemen%20Hotel/hotel-app/docs/RUNBOOK-M2-TEST.md)).

### Verifikasi & Pengujian

```powershell
pnpm test                  # Vitest unit & integration tests
pnpm exec tsc --noEmit     # TypeScript typecheck
pnpm run lint              # ESLint
pnpm exec tsx scripts/check-m2-static.ts   # Cek konsistensi schema.prisma <-> migration/rollback/verify-m2
pnpm build                 # Prisma generate + Next.js production build (--webpack)
```

---

## Setup Produksi & Skrip Operator

Ringkasan perintah operator penting (detail lengkap tersedia di [DOKUMENTASI-PROYEK.md](file:///d:/Sistem%20Manajemen%20Hotel/hotel-app/docs/DOKUMENTASI-PROYEK.md)):

- **Inisialisasi database baru:** terapkan DDL dasar pra-M2 (`951ccf5`) + `prisma/migrations/20261129000000_hotel_dinar_m2/migration.sql` (1 kali), lalu verifikasi dengan `scripts/verify-m2.sql`.
- **Seed properti & 21 kamar produksi (tanpa user dummy):**
  ```powershell
  .\scripts\m2b-seed.ps1 -AllowRemote
  .\scripts\m2b-seed.ps1 -Apply -ConfirmRoomMapping -AllowRemote
  ```
- **Buat akun staf/admin dengan sandi acak sekali pakai:**
  ```powershell
  pnpm exec tsx scripts/create-admin-account.ts --username admin-hotel --name "Admin Hotel" --role OWNER --apply --allow-remote
  ```
- **Set / reset Kunci Keuangan global** (tidak ada nilai default; minimal 10 karakter atau 3 kata, maks. 72 byte UTF-8):
  ```powershell
  pnpm exec tsx scripts/manage-financial-key.ts set --actor-id <user-id>
  pnpm exec tsx scripts/manage-financial-key.ts reset --actor-id <user-id>
  pnpm exec tsx scripts/reset-financial-key-lockout.ts --actor-id <user-id>
  ```

---

## Daftar Dokumentasi Terkait

- **[DOKUMENTASI-PROYEK.md](file:///d:/Sistem%20Manajemen%20Hotel/hotel-app/docs/DOKUMENTASI-PROYEK.md)** — Dokumentasi teknis lengkap: arsitektur, diagram alur & ERD, peta halaman & API, model data, aturan bisnis WIB/kas/CSV, seluruh skrip operator, dan troubleshooting.
- **[PANDUAN-DEPLOY-VERCEL-SUPABASE.md](file:///d:/Sistem%20Manajemen%20Hotel/hotel-app/docs/PANDUAN-DEPLOY-VERCEL-SUPABASE.md)** — Langkah demi langkah setup Supabase baru (`ap-northeast-1`), migrasi M2, seed, pembuatan akun, Kunci Keuangan, dan Environment Variables Vercel.
- **[PANDUAN-PENGGUNAAN.md](file:///d:/Sistem%20Manajemen%20Hotel/hotel-app/docs/PANDUAN-PENGGUNAAN.md)** — Panduan penggunaan lengkap aplikasi berbahasa Indonesia untuk staf dan manajemen hotel (login, Kunci Keuangan, reservasi, folio, pengeluaran, tutup hari, laporan, master kamar, daftar tarif, properti, dan pengguna).
- **[PANDUAN-STAF.md](file:///d:/Sistem%20Manajemen%20Hotel/hotel-app/docs/PANDUAN-STAF.md)** — Ringkasan operasional harian meja depan, reservasi/walk-in satu layar, Kunci Keuangan, pengeluaran, tutup hari, ekspor CSV, dan pelaporan APOA.
- **[DECISIONS.md](file:///d:/Sistem%20Manajemen%20Hotel/hotel-app/docs/DECISIONS.md)** — Catatan keputusan klien, cakupan fitur yang disembunyikan vs ditunda, dan kriteria go-live.
- **[RUNBOOK-M2-TEST.md](file:///d:/Sistem%20Manajemen%20Hotel/hotel-app/docs/RUNBOOK-M2-TEST.md)** — Prosedur rehearsal migrasi M2 pada database scratch dan salinan restore.
- **[AUDIT-REPORT.md](file:///d:/Sistem%20Manajemen%20Hotel/hotel-app/docs/AUDIT-REPORT.md)** & **[REQUIREMENTS-CHECK.md](file:///d:/Sistem%20Manajemen%20Hotel/hotel-app/docs/REQUIREMENTS-CHECK.md)** — Laporan audit teknis & matriks pemeriksaan kebutuhan.
