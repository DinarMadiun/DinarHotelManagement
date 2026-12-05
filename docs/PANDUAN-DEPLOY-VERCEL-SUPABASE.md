# Panduan Deployment Baru: Supabase + Vercel (Opsi B)

Panduan ringkas membangun project database **Supabase** baru yang bersih hingga aplikasi siap dipakai di **Vercel** (`https://dinarmanagement.vercel.app`).

> Gunakan database baru yang bersih untuk produksi (jangan mengarahkan branch `master` terbaru ke database lama pra-M2 yang masih berisi data dummy atau skema prototipe lama seperti `hotel_dinar`).

---

## 1. Buat Project Supabase Baru
1. Di **Supabase Dashboard**, buat project baru dengan region **`Northeast Asia (Tokyo)` (`ap-northeast-1`)** agar serumpun dengan `regions: ["hnd1"]` pada [vercel.json](file:///d:/Sistem%20Manajemen%20Hotel/hotel-app/vercel.json#L3).
2. Gunakan **Database Password** yang kuat (kombinasi huruf dan angka saja disarankan agar URL koneksi langsung valid di PowerShell tanpa encoding).
3. Pada pengaturan **Data access**:
   - **Matikan (uncheck)** `Enable Data API`.
   - Biarkan `Grant API access to new tables automatically` **tidak dicentang**.
   - **Centang** `Enable RLS on new tables automatically` *(aplikasi memakai Prisma langsung via `postgres`, tidak memakai Data API)*.
4. Dari tombol **Connect → Connection String**, catat 2 URL (ganti `[YOUR-PASSWORD]` dengan password database Anda):
   - **`DATABASE_URL`**: **Transaction Pooler** (`port 6543`, akhiran `?pgbouncer=true`) — dipakai Vercel.
   - **`DIRECT_URL`**: **Session Pooler** (`port 5432`) — dipakai CLI/PowerShell *(gunakan Session Pooler `pooler.supabase.com:5432`, bukan direct `db.<ref>.supabase.co`, karena Windows/ISP umum belum mendukung IPv6)*.

---

## 2. Bangun Schema Dasar + Migrasi M2 (`psql`)
Siapkan **1 jendela PowerShell** di PC Anda *(jangan taruh URL produksi di `.env.local` jika PC masih dipakai uji lokal terhadap `.env`)*:

```powershell
cd "D:\Sistem Manajemen Hotel\hotel-app"

# Ganti dengan URL Session Pooler (port 5432) asli milik project baru:
$env:DIRECT_URL = 'postgresql://postgres.<PROJECT_REF>:<PASSWORD>@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres'
$env:CONFIRM_DB_HOST = ([Uri]$env:DIRECT_URL).DnsSafeHost
Write-Host "Host target: $env:CONFIRM_DB_HOST"

# 1. Generate DDL pra-M2 (commit 951ccf5) lalu terapkan ke schema public:
git show 951ccf5:prisma/schema.prisma | Out-File -FilePath "$env:TEMP\pre_m2.schema.prisma" -Encoding ascii
pnpm exec prisma migrate diff --from-empty --to-schema-datamodel "$env:TEMP\pre_m2.schema.prisma" --script | Out-File -FilePath "$env:TEMP\baseline_pre_m2.sql" -Encoding ascii

psql $env:DIRECT_URL --set=ON_ERROR_STOP=1 -f "$env:TEMP\baseline_pre_m2.sql"

# 2. Terapkan migrasi M2 (WAJIB hanya 1 kali pada database baru):
psql $env:DIRECT_URL --set=ON_ERROR_STOP=1 -f "D:\Sistem Manajemen Hotel\hotel-app\prisma\migrations\20261129000000_hotel_dinar_m2\migration.sql"

# 3. Verifikasi read-only (memastikan 34 kolom, 17 index, 24 CHECK constraint):
psql $env:DIRECT_URL --set=ON_ERROR_STOP=1 --set=confirm_db_host=$env:CONFIRM_DB_HOST -f "D:\Sistem Manajemen Hotel\hotel-app\scripts\verify-m2.sql"
```

---

## 3. Seed Properti & 21 Kamar (`M2B`) + Akun + Kunci Keuangan
Masih di sesi PowerShell yang sama *(pastikan susunan 21 kamar sudah terkonfirmasi: VIP `01`–`10`, Ekonomi `11, 12A, 12, 14–17`, Standar `18`–`21`)*:

```powershell
# 1. Preview seed (otomatis rollback):
.\scripts\m2b-seed.ps1 -AllowRemote

# 2. Terapkan seed properti, tarif awal, pajak 0%, kategori & 21 kamar (ketik 'postgres' saat diminta):
.\scripts\m2b-seed.ps1 -Apply -ConfirmRoomMapping -AllowRemote

# 3. Buat akun admin pertama (salin sandi acak sekali pakai yang tampil):
pnpm exec tsx scripts/create-admin-account.ts --username admin-hotel --name "Admin Hotel" --role OWNER --apply --allow-remote

# 4. Inisialisasi Kunci Keuangan global (minimal 10 karakter atau 3 kata; input disembunyikan):
$actorId = ('SELECT id FROM "User" WHERE username = ''admin-hotel'' LIMIT 1;' | psql $env:DIRECT_URL -t -A).Trim()
pnpm exec tsx scripts/manage-financial-key.ts set --actor-id $actorId
```

---

## 4. Environment Variables di Vercel & Redeploy
Buat 3 secret acak (64 karakter hex) berbeda di PowerShell:
```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Di **Vercel Dashboard → Project → Settings → Environment Variables** *(centang `Production`; edit variabel yang sudah ada lewat menu `⋮ → Edit` agar tidak duplikat, **tanpa** tanda kutip `"` di awal/akhir)*:

| Key | Nilai | Type |
| --- | --- | --- |
| `DATABASE_URL` | Transaction Pooler port `6543` (`?pgbouncer=true`) | Secret |
| `DIRECT_URL` | Session Pooler port `5432` | Secret |
| `NEXTAUTH_SECRET` | Hasil acak #1 | Secret |
| `ENCRYPTION_KEY` | Hasil acak #2 | Secret |
| `LOGIN_ATTEMPT_HMAC_SECRET` | Hasil acak #3 *(wajib 64 hex)* | Secret |
| `CSRF_ALLOWED_ORIGINS` | `https://dinarmanagement.vercel.app` *(tanpa `/` akhir)* | Config |

Terakhir:
1. Buka tab **Deployments** di Vercel → **`⋮` → Redeploy** agar seluruh Environment Variables baru dimuat.
2. Buka **`https://dinarmanagement.vercel.app/login`**, masuk memakai `admin-hotel` + sandi sekali pakai, ganti ke sandi permanen baru, lalu uji **Buka Kunci** di sidebar.
3. Pastikan repository GitHub sudah berstatus **Private** dan backup otomatis database di Supabase aktif sebelum memakai data tamu asli.
