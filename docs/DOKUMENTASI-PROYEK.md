# Dokumentasi Proyek — Hotel Din.Ar

Dokumen ini merangkum arsitektur teknis, model data, aturan bisnis, keamanan, peta API, skrip operator, serta prosedur deployment **Sistem Manajemen Hotel Din.Ar** (`hotel-app`).

---

## 1. Gambaran Umum & Stack Teknologi

| Komponen | Teknologi / Versi |
| --- | --- |
| Framework | Next.js `16.4.6` (App Router, build `--webpack`) |
| UI | React `19.3.0`, Tailwind CSS `4.3.3`, `lucide-react` |
| ORM & Database | Prisma `^5.22.0` + PostgreSQL (Supabase untuk cloud, PostgreSQL lokal untuk scratch/dev) |
| Keamanan & Auth | JWT (`jsonwebtoken`), `bcryptjs`, `AES-256-GCM` (`node:crypto`), HMAC-SHA256 |
| Testing & Kualitas | Vitest `^5.1.1`, TypeScript `^5`, ESLint `^9` |
| Package Manager | `pnpm` (`pnpm@11.20.0`) |
| Deployment Cloud | Vercel (`regions: ["hnd1"]` di `vercel.json`) + Supabase (`ap-northeast-1`) tanpa Supabase Data API |

> Aplikasi mengakses database sepenuhnya melalui **Prisma (`DATABASE_URL`)** pada schema `public`, bukan melalui Supabase Data API (PostgREST) maupun Supabase Auth. Di Supabase disarankan mematikan **Data API** dan mengaktifkan **RLS** sebagai pengaman tambahan.

---

## 2. Arsitektur Keamanan & Akses

### 2.1 Satu Role Kerja (`STAFF`) + Kunci Keuangan Global
- Secara fungsional hanya ada satu role aktif: **`STAFF`** (`src/lib/permissions.ts`).
- Kolom `User.role` di database tetap mendukung nilai kompatibilitas lama (`OWNER`, `MANAJER`, `RESEPSIONIS`, `ADMIN_KEUANGAN`, `STAFF`); semuanya dipetakan ke `'STAFF'` oleh `mapLegacyRole`.
- Pemisahan akses fitur sensitif (laporan kas, rincian tutup hari, ekspor CSV, manajemen user, log audit, ubah properti/tarif, void folio, potongan > 20%) dikendalikan di server oleh **Kunci Keuangan** (`FinancialSecurityConfig` & `FinancialUnlockSession`), bukan status UI di browser.

### 2.2 Autentikasi, Sesi & Perlindungan Login
- **Fail-closed JWT (`src/lib/auth.ts`):** `NEXTAUTH_SECRET` wajib terisi (tidak ada fallback default). Token menyimpan `sessionVersion` dan `mustChangePassword`.
- **Pemeriksaan DB tiap request:** `User.aktif` dan `User.sessionVersion` divalidasi ulang; menonaktifkan user atau mengganti password mencabut sesi lama.
- **Wajib ganti sandi (`mustChangePassword`):** akun baru dari `create-admin-account.ts` atau akun yang masih memakai password default seed lama dipaksa ke `/ganti-password` sebelum memakai aplikasi.
- **Login Throttling Atomik (`src/lib/login-throttle.ts` & `src/lib/unknown-username-hash.ts`):**
  - Menggunakan transaksi `Serializable` pada `LoginThrottle` & `LoginAttemptLog`.
  - Username tidak dikenal tidak disimpan mentah melainkan di-HMAC (`LOGIN_ATTEMPT_HMAC_SECRET`, wajib 64 karakter hex).
  - Penundaan/lockout bertahap: `5 detik`, `15 detik`, `60 detik`, `5 menit` dalam window 15 menit.
  - Di mode `production`, header IP tepercaya (`x-vercel-forwarded-for` atau `cf-connecting-ip`) wajib tersedia; bila konfigurasi gagal, endpoint `/api/auth/login` fail-closed dengan HTTP `503`.
- **Proteksi CSRF (`src/lib/csrf.ts`):** seluruh request mutasi memeriksa header `Origin` & `Host` terhadap `CSRF_ALLOWED_ORIGINS` (exact origin tanpa trailing `/` atau wildcard).

### 2.3 Kunci Keuangan (`src/lib/financial-unlock.ts`)
- Bersifat **global** (1 konfigurasi `singleton` pada `FinancialSecurityConfig`), tidak memiliki nilai bawaan, dan harus diset lewat `scripts/manage-financial-key.ts`.
- Kebijakan kunci: **minimal 10 karakter atau minimal 3 kata** (dipisah spasi), batas **72 byte UTF-8**.
- Sesi terbuka berlaku **15 menit** (cookie HTTP-only + record `FinancialUnlockSession`), otomatis kedaluwarsa (`EXPIRE` audit log), dan dicabut saat logout atau ganti/reset kunci.
- Lockout global setelah 5 kali gagal beruntun: `1 menit → 5 menit → 15 menit → maks. 60 menit` (pemulihan darurat melalui `scripts/reset-financial-key-lockout.ts`).

### 2.4 Privasi & Enkripsi Data Tamu
- Nomor identitas tamu (`Guest.nomorIdentitas`) dienkripsi dengan **AES-256-GCM** menggunakan `ENCRYPTION_KEY` (`src/lib/crypto.ts`), dan pada API/UI hanya ditampilkan dalam bentuk tersamarkan.
- Pencarian tamu lama (`/api/tamu/search`) hanya menampilkan tamu dengan `tamuLangganan = true` dan menyamarkan nomor telepon.
- Ekspor CSV APOA/WNA telah dihapus; pelaporan tamu asing dilakukan manual lewat [portal resmi APOA](https://apoa.imigrasi.go.id) berdasarkan dokumen perjalanan asli.

---

## 3. Peta Halaman & API Routes

### 3.1 Halaman Aplikasi (`src/app/`)
- `/login` — Halaman masuk staf (tanpa tombol demo cepat).
- `/ganti-password` — Penggantian sandi wajib atau sukarela.
- `/reservasi` — Daftar reservasi, tape chart, form responsif *Buat Reservasi Baru / Walk-in* (3 kolom di layar lebar PC, 2 kolom di tablet, 1 kolom + footer lengket di HP), aksi check-in, pindah kamar, perpanjangan, dan check-out.
- `/kunjungan/[id]/print` — Tampilan cetak kuitansi kunjungan (header properti dinamis, `nomorBukuTamu`, daftar kamar, check-in/out WIB, jumlah malam, total + terbilang, metode pembayaran, serta biaya late check-out).
- `/folio` — Daftar folio, pencatatan charge tambahan, pembayaran (`TUNAI`, `TRANSFER`, `REDDOORZ`), dan void.
- `/tamu` — Data tamu, status langganan, alamat, kewarganegaraan, dan ringkasan hitungan WNI/WNA.
- `/pengeluaran` — Pencatatan pengeluaran & kas kecil (write-only saat Kunci Keuangan terkunci; penuh saat terbuka).
- `/tutup-hari` — Night audit WIB (`calcVersion: WIB_CASH_V2`) dan rekonsiliasi **Setoran & Selisih Kas** (*blind count* saat terkunci).
- `/laporan` — Ringkasan operasional harian, uang masuk per metode (`TUNAI`, `TRANSFER`, `REDDOORZ`), pengeluaran, `labaKas`, arus kas MTD/YTD, serta tombol ekspor CSV harian/bulanan.
- `/kamar`, `/tarif`, `/properti`, `/users` — Master kamar (termasuk nomor teks seperti `12A`), tarif efektif `RoomTypeTariff`, pengaturan properti/WIB/Buku Tamu/setoran, serta manajemen staf & audit log.

### 3.2 Matriks Kebijakan API (`src/lib/permissions.ts`)

| Endpoint | Method | Izin (`STAFF`) | Kunci Keuangan | CSRF |
| --- | --- | --- | --- | --- |
| `/api/auth/login` | `POST` | `public` | `none` | Ya |
| `/api/auth/logout`, `/api/auth/change-password` | `POST` | `authenticated` | `none` | Ya |
| `/api/auth/me`, `/api/financial-key/session` | `GET` | `authenticated` | `none` | Tidak |
| `/api/financial-key/unlock`, `/api/financial-key/change` | `POST` | `authenticated` | `challenge` | Ya |
| `/api/reservasi`, `/api/reservasi/[id]` | `GET` / `POST`,`PUT` | `reservasi.read` / `write` | `optional` | Ya (mutasi) |
| `/api/reservasi/preview` | `GET` | `reservasi.write` | `optional` | Tidak |
| `/api/tamu`, `/api/tamu/[id]` | `GET` / `POST`,`PUT` | `tamu.read` / `write` | `optional` | Ya (mutasi) |
| `/api/tamu/search` | `GET` | `reservasi.write` | `none` | Tidak |
| `/api/folio`, `/api/folio/[id]` | `GET` | `folio.read` | `optional` | Tidak |
| `/api/folio/[id]/charge`, `/api/folio/[id]/payment` | `POST` / `PUT` | `folio.write` / `folio.void` | `optional` / `required` (void) | Ya |
| `/api/kamar`, `/api/kamar/[id]` | `GET` / `POST`,`PUT` | `kamar.read` / `write` | `optional` | Ya (mutasi) |
| `/api/tarif` | `GET` / `POST` | `tarif.read` / `write` | `none` / `required` | Ya (mutasi) |
| `/api/tarif/[id]` | `PUT`, `DELETE` | `tarif.write` | `required` | Ya |
| `/api/pengeluaran` | `GET` / `POST` | `pengeluaran.read` / `write` | `required` / `optional` | Ya (mutasi) |
| `/api/pengeluaran/categories` | `GET` | `pengeluaran.write` | `none` | Tidak |
| `/api/pengeluaran/[id]` | `PUT` | `pengeluaran.approve` | `required` | Ya |
| `/api/properti` | `GET` / `PUT` | `properti.read` / `write` | `optional` / `required` | Ya (mutasi) |
| `/api/tutup-hari` | `GET` / `POST` | `tutup-hari.read` / `write` | `optional` | Ya (mutasi) |
| `/api/laporan` | `GET` | `laporan.read` | `optional` | Tidak |
| `/api/exports/daily`, `/api/exports/monthly` | `GET` | `laporan.read` | `required` | Tidak |
| `/api/users`, `/api/users/[id]` | `GET` / `POST`,`PUT` | `users.read` / `write` | `required` | Ya (mutasi) |
| `/api/audit` | `GET` | `audit.read` | `required` | Tidak |

> Pada endpoint dengan `financialKey: 'optional'`, server tetap memproyeksikan/memfilter field keuangan via `src/lib/financial-fields.ts` bila Kunci Keuangan dalam status terkunci.

---

## 4. Model Data & Aturan Bisnis Inti

### 4.1 Model Utama (`prisma/schema.prisma` — 27 Model)
- **Keamanan & Audit (`6`):** `User`, `AuditLog`, `FinancialSecurityConfig`, `FinancialUnlockSession`, `LoginThrottle`, `LoginAttemptLog`.
- **Properti, Kamar & Tarif (`7`):** `Property`, `TaxConfig`, `RoomType`, `RoomTypeTariff`, `Room`, `RatePlan`, `RateCalendar`.
- **Tamu, Kunjungan & Transaksi (`7`):** `Guest`, `Kunjungan` (menyatukan multi-kamar & `nomorBukuTamu` unik per `bukuTamuPeriode`), `Reservation`, `Folio`, `FolioCharge`, `Payment` (`paymentGroupId` untuk alokasi multi-kamar), `SequenceCounter`.
- **Pengeluaran, Night Audit & Impor (`7`):** `ExpenseCategory`, `Expense`, `RecurringExpense`, `PettyCash`, `DailyClose`, `ImportMappingTemplate`, `ImportBatch`.

```mermaid
erDiagram
    Guest ||--o{ Reservation : memesan
    Kunjungan ||--o{ Reservation : menyatukan
    RoomType ||--o{ RoomTypeTariff : tarif_efektif
    RoomType ||--o{ Room : tipe
    Room ||--o{ Reservation : ditempati
    Reservation ||--|| Folio : memiliki
    Folio ||--o{ FolioCharge : tagihan
    Folio ||--o{ Payment : pembayaran
    ExpenseCategory ||--o{ Expense : kategori
    User ||--o{ AuditLog : mencatat
```

### 4.2 Waktu WIB & Hari Bisnis (`src/lib/wib-time.ts`, `src/lib/daily-metrics.ts`)
- Seluruh timestamp database disimpan sebagai UTC instant (`TIMESTAMP(3)`), tetapi dievaluasi menurut waktu **WIB (`Asia/Jakarta`, UTC+7)** dan `Property.cutOffHariBisnis` (default `'00:00'`).
- Dengan cut-off `'00:00'`, hari bisnis `YYYY-MM-DD` berjalan dari `YYYY-MM-DD 00:00:00.000 WIB` hingga `23:59:59.999 WIB`.

### 4.3 Tarif Menginap, Pembayaran & Buku Tamu
- **Tarif (`RoomTypeTariff`):** sumber harga tunggal berdasarkan tipe kamar & tanggal check-in (`tarifDasar` vs `tarifLebih2Tamu`). Pajak default untuk hotel saat ini `0%`.
- **Uang & Pembulatan:** seluruh nilai uang menggunakan **Rupiah bulat** (`Math.round`).
- **Multi-kamar (`src/lib/visit-folio.ts`, `src/lib/room-price-allocation.ts`):** satu kunjungan bisa mencakup beberapa kamar dengan satu `nomorBukuTamu`; pembayaran dibagi proporsional dalam Rupiah bulat ke masing-masing folio dengan sisa pembulatan pada kamar pertama (anchor) dan ditautkan lewat `paymentGroupId` agar void selalu atomik.
- **Aksi Reservasi (`/api/reservasi/[id]`):** mendukung `CHECK_IN`, `CHECK_OUT`, `WAIVE_LATE_CHECKOUT`, `MOVE_ROOM`, `CANCEL`, `NO_SHOW`, dan `EXTEND`.
- **Aksi Tutup Hari (`/api/tutup-hari`):** mendukung `CLOSE`, `REOPEN`, `REVIEW_VARIANCE`, dan `ADJUST_SETORAN`.
- **Late Check-out:** biaya flat `Property.lateCheckOutPct` (default `10%`) setelah jam check-out (`12:00 WIB`), dengan opsi catat bayar (`CHARGE`) atau pembebasan (`WAIVE` dengan alasan & audit log).

### 4.5 Alur Autentikasi & Kunci Keuangan

```mermaid
flowchart LR
    A["POST /api/auth/login"] --> B{"Cek CSRF Origin"}
    B -- Gagal --> B1["403 Permintaan ditolak."]
    B -- Lolos --> C{"Cek Env & DB Throttle"}
    C -- Error --> C1["503 Login sementara tidak tersedia."]
    C -- Ok --> D{"Username, Aktif & Bcrypt"}
    D -- Gagal --> D1["401 Username atau password salah"]
    D -- Ok --> E{"mustChangePassword?"}
    E -- Ya --> E1["Redirect /ganti-password"]
    E -- Tidak --> F["Masuk Dashboard (Kunci Keuangan Terkunci)"]
    F --> G["Buka Kunci Keuangan (POST /api/financial-key/unlock)"]
    G --> H["Sesi Terbuka 15 Menit (Cookie HTTP-only)"]
```

### 4.4 Laporan Kas, Tutup Hari & Ekspor CSV
- **Cash basis (`src/lib/cash-basis.ts`):** `uangMasuk` dihitung pada tanggal pembayaran diterima per metode `TUNAI`, `TRANSFER`, dan `REDDOORZ` (`DIBAYAR_OTA` tidak masuk hitungan kas diterima); `labaKas = uangMasuk - pengeluaran`.
- **Rumus Setoran (`setoranRumusMode`):** mendukung `TUNAI_MIN_TUNAI_EXPENSE`, `TUNAI_MIN_CASH_AND_PETTY_EXPENSE`, dan `TUNAI_GROSS`, ditambah `kasAwalSetoran`.
- **Versi Tutup Hari:** tutup hari baru menulis `calcVersion = 'WIB_CASH_V2'` beserta `cutOffJam`; baris legacy tertutup (`LEGACY_UTC_V1`) tidak pernah dihitung ulang.
- **Ekspor CSV (`src/lib/report-export.ts`):** delimiter titik koma (`;`), UTF-8 dengan BOM (`\uFEFF`), CRLF, tanggal WIB, nilai Rupiah bulat polos, sanitasi awalan `=`, `+`, `-`, `@`, `\t`, `\r` (prefiks `'`), serta bebas data pribadi tamu.

---

## 5. Daftar Skrip Operator (`scripts/`)

Semua skrip operator yang terhubung ke DB menerapkan **host guard** (`CONFIRM_DB_HOST` wajib sama persis dengan hostname `DIRECT_URL`) dan beberapa bersifat *dry-run* secara bawaan:

| Skrip | Fungsi | Catatan Keamanan |
| --- | --- | --- |
| `scripts/check-m2-static.ts` | Memeriksa sinkronisasi `schema.prisma`, `migration.sql`, `rollback.sql`, `verify-m2.sql`, dan runbook. | Tanpa koneksi DB. |
| `scripts/m2-apply.ps1` | Wrapper aman untuk menjalankan SQL mentah via `psql`. | Menolak host cloud (`supabase.co/.com`, `neon.tech`, `vercel`); khusus DB lokal/restored. |
| `scripts/verify-m2.sql` | Verifikasi read-only 34 kolom, 17 index, dan 24 CHECK constraint M2. | Butuh `-v confirm_db_host=...` di `psql`. |
| `scripts/m2b-seed.ps1` | Menjalankan `m2b-production-seed.sql` (21 kamar, properti `DIN.AR`, pajak 0%, kategori; tanpa user). | Dry-run default; butuh `-Apply -ConfirmRoomMapping` (dan `-AllowRemote` untuk cloud). |
| `scripts/create-admin-account.ts` | Membuat akun user baru dengan sandi acak 256-bit sekali pakai & `mustChangePassword = true`. | Dry-run default; butuh `--apply` & konfirmasi nama DB (`--allow-remote` untuk cloud). |
| `scripts/secure-seed-accounts.ts` | Mengaudit & menonaktifkan akun aktif yang masih memakai sandi default seed lama. | Dry-run default; butuh `LEGACY_SEED_PASSWORD` & `--apply`. |
| `scripts/manage-financial-key.ts` | Menetapkan (`set`) atau mereset (`reset`) Kunci Keuangan global (`promptSecret` tanpa echo). | Butuh `DIRECT_URL`, `CONFIRM_DB_HOST`, dan `--actor-id`. |
| `scripts/reset-financial-key-lockout.ts` | Menghapus lockout global percobaan gagal Kunci Keuangan tanpa mengubah kunci. | Butuh `DIRECT_URL`, `CONFIRM_DB_HOST`, dan `--actor-id`. |
| `scripts/reset-login-throttle.ts` | Membuka kunci atau membersihkan entri `LoginThrottle`. | Butuh `DIRECT_URL` & `CONFIRM_DB_HOST`. |
| `scripts/purge-login-retention.ts` | Membersihkan log `LoginAttemptLog` & `LoginThrottle` kedaluwarsa (> 90 hari). | Dry-run default; butuh `--apply` (`--allow-remote` untuk cloud). |
| `scripts/rotate-encryption-key.ts` | Merotasi `ENCRYPTION_KEY` dan mengenkripsi ulang seluruh `Guest.nomorIdentitas` secara atomik. | Dry-run default; verifikasi seluruh baris terdekripsi sebelum mutasi. |
| `scripts/reconcile-rooms-dry-run.ts` | Memeriksa kecocokan kamar DB terhadap mapping 21 kamar. | Read-only (`SELECT` saja). |

---

## 6. Prosedur Setup Baru & Deployment (Vercel + Supabase)

Lihat panduan lengkap klik demi klik di **[PANDUAN-DEPLOY-VERCEL-SUPABASE.md](file:///d:/Sistem%20Manajemen%20Hotel/hotel-app/docs/PANDUAN-DEPLOY-VERCEL-SUPABASE.md)**. Ringkasan urutan setup bersih:

1. **Project Supabase (`ap-northeast-1` / Tokyo):** matikan **Data API**, aktifkan **RLS otomatis**, salin Transaction Pooler (`:6543`) → `DATABASE_URL` dan Session Pooler (`:5432`) → `DIRECT_URL`.
2. **Skema Baseline + M2:** generate DDL `951ccf5` → terapkan ke DB → jalankan `prisma/migrations/20261129000000_hotel_dinar_m2/migration.sql` (1x) → cek dengan `scripts/verify-m2.sql`.
3. **Seed M2B, Akun & Kunci Keuangan:** jalankan `.\scripts\m2b-seed.ps1 -Apply -ConfirmRoomMapping -AllowRemote`, `scripts/create-admin-account.ts --apply --allow-remote`, lalu `scripts/manage-financial-key.ts set --actor-id <user-id>`.
4. **Vercel Environment Variables & Redeploy:** isi ke-6 variabel wajib pada scope `Production` dan lakukan **Redeploy**.

---

## 7. Pengujian Otomatis (`vitest` & Static Check)

Seluruh unit & integration test berjalan offline (mock Prisma/HTTP, tidak menyentuh DB produksi):

| Kelompok Pengujian | File Test |
| --- | --- |
| Auth M0, Sesi & Keamanan | `auth-m0.test.ts`, `session-version.test.ts`, `login-throttle.test.ts`, `unknown-username-hash.test.ts`, `csrf.test.ts`, `security.test.ts` |
| Izin Akses & Kunci Keuangan | `permissions.test.ts`, `financial-fields.test.ts`, `financial-unlock.test.ts`, `m2a-route-inventory.test.ts` |
| Reservasi, Tarif, Multi-Kamar & Buku Tamu | `reservation-input.test.ts`, `reservation-pricing-hotfix.test.ts`, `reservation-route-hotfix.test.ts`, `pricing.test.ts`, `visit-folio.test.ts`, `room-reconciliation.test.ts`, `sequence-number.test.ts`, `calculations.test.ts` |
| Tamu & Privasi | `guest-validation.test.ts`, `guest-search-route.test.ts`, `tamu-subscription-route.test.ts`, `import-summary.test.ts` |
| WIB, Kas, Tutup Hari & Ekspor CSV | `wib-time.test.ts`, `format.test.ts`, `cash-basis.test.ts`, `m5-cash-and-wib.test.ts`, `report-export.test.ts`, `m5-exports.test.ts` |
| Konsistensi Skema M2 | `scripts/__tests__/check-m2-static.test.ts` |

Perintah pemeriksaan lengkap sebelum rilis:

```powershell
cd "D:\Sistem Manajemen Hotel\hotel-app"
pnpm exec tsx scripts/check-m2-static.ts
pnpm exec tsc --noEmit
pnpm run lint
pnpm run test
pnpm build
```

---

## 8. Troubleshooting Umum

| Gejala | Penyebab Utama | Cara Mengatasi |
| --- | --- | --- |
| `npm run dev` gagal `ENOENT package.json` di root folder | Perintah dijalankan di `D:\Sistem Manajemen Hotel`, bukan di subfolder `hotel-app` | `cd "D:\Sistem Manajemen Hotel\hotel-app"` lalu jalankan `pnpm dev` |
| `Permintaan ditolak.` (`403`) saat login/mutasi | `CSRF_ALLOWED_ORIGINS` belum diset, mengandung `/` akhir/kutip, hanya aktif di Preview, atau membuka URL deployment hash yang berbeda dengan domain utama | Set `CSRF_ALLOWED_ORIGINS` persis (`https://dinarmanagement.vercel.app`), centang `Production`, **Redeploy**, dan akses domain utama |
| `Login sementara tidak tersedia. Coba lagi.` (`503`) | Env `LOGIN_ATTEMPT_HMAC_SECRET` / `NEXTAUTH_SECRET` belum valid, password `DATABASE_URL` salah kapitalisasi, DB belum punya tabel M2, atau `.env.local` menimpa `.env` lokal ke DB cloud pra-M2 | Periksa Vercel Logs & Env `Production` (samakan persis dengan DB target bermigrasi M2); di lokal pastikan `.env` (`dinar_m2_scratch`) tidak tertimpa `.env.local` lama |
| `psql: connection to server at "localhost" ... role "Erza" does not exist` | Variabel `$env:DIRECT_URL` di jendela PowerShell masih kosong/belum diset | Muat `$env:DIRECT_URL` di sesi PowerShell yang sama sebelum menjalankan `psql` |
| `Direct connection` Supabase (`db.*.supabase.co:5432`) timeout di Windows | Direct host Supabase hanya memakai IPv6 secara default | Gunakan **Session Pooler** (`aws-*-*.pooler.supabase.com:5432`) untuk `DIRECT_URL` dan **Transaction Pooler** (`:6543?pgbouncer=true`) untuk `DATABASE_URL` |
| Tombol **Buka Kunci** gagal di DB baru | Database baru belum memiliki Kunci Keuangan bawaan | Jalankan `pnpm exec tsx scripts/manage-financial-key.ts set --actor-id <user-id>` dari PowerShell interaktif |
