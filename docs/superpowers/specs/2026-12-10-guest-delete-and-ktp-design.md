# Desain Singkat: Hapus Data Tamu, Tampilkan KTP, & Pencarian KTP

**Tanggal:** 2026-12-10  
**Ukuran Pekerjaan:** Perubahan Kecil (*Small Change*)

## 1. Tujuan & Latar Belakang (*Intent & Why*)
Memenuhi permintaan klien pada fitur **Data Tamu** agar staf resepsionis/admin dapat:
1. Menghapus profil tamu dari daftar Data Tamu tanpa merusak histori reservasi, folio, kuitansi, maupun laporan kas.
2. Melihat nomor identitas tamu (`KTP`/`SIM`/`PASPOR`) secara utuh di halaman Data Tamu dan saat memilih tamu lama di form Reservasi.
3. Mencari data tamu berdasarkan nomor KTP (baik sebagian digit maupun NIK lengkap).

## 2. Goals, Non-Goals, & Anti-Goals
- **Goals:**
  - Tambah aksi **Hapus** pada `/tamu` (`DELETE /api/tamu/[id]`) dengan *hard-delete* bila tamu belum pernah punya reservasi/kunjungan, dan *soft-delete* (`Guest.deletedAt`) bila tamu sudah punya histori transaksi yang selesai/batal.
  - Tampilkan `nomorIdentitas` hasil dekripsi secara utuh untuk seluruh staf yang login pada endpoint & UI Data Tamu (`/tamu`, detail/riwayat, edit, dan auto-fill tamu lama di `/reservasi`).
  - Dukung pencarian berdasarkan `nomorIdentitas` pada `/tamu` (`GET /api/tamu?q=...`) dan pencarian tamu langganan di `/reservasi` (`GET /api/tamu/search?q=...`).
- **Non-Goals:**
  - Tidak mengubah format enkripsi AES-256-GCM yang sudah berjalan di database (`Guest.nomorIdentitas` tetap terenkripsi *at-rest*).
  - Tidak menampilkan NIK pada laporan keuangan, tutup hari, ekspor CSV, atau payload mentah `AuditLog`.
- **Anti-Goals:**
  - Menghapus atau memutuskan relasi histori `Reservation`, `Kunjungan`, `Folio`, atau `Payment` yang sudah ada.
  - Mengizinkan penghapusan tamu yang sedang memiliki reservasi aktif (`CONFIRMED` atau `CHECKED_IN`).

## 3. Batasan Teknis (*Constraints*)
- `Guest.nomorIdentitas` dienkripsi dengan AES-256-GCM ber-IV acak (`src/lib/crypto.ts`), sehingga tidak bisa dicari langsung menggunakan SQL `ILIKE` pada ciphertext.
- Penambahan kolom `deletedAt` pada `Guest` dibuat sebagai migrasi SQL aditif baru (`prisma/migrations/20261210000000_guest_soft_delete/`) tanpa menyentuh file migrasi M2 lama agar `scripts/check-m2-static.ts` tetap lulus tanpa *schema drift*.
- Setiap route baru (`DELETE /api/tamu/[id]`) wajib terdaftar pada `API_ROUTE_ACCESS_MATRIX` di `src/lib/permissions.ts` dan dilindungi `requireSameOrigin` (CSRF) + `AuditLog`.

## 4. Pendekatan Teknis (*Approaches*)
- **Opsi 1 — Dekripsi & Filter KTP di Server Node.js + 1 Kolom `Guest.deletedAt` *(Dipilih)*:**
  - Menambah 1 kolom `deletedAt TIMESTAMP(3)` (+ index) pada tabel `Guest`.
  - Endpoint pencarian mengambil kandidat `Guest` aktif (`deletedAt IS NULL`), mendekripsi `nomorIdentitas` di memori server, dan mencocokkan substring `q` secara *case-insensitive*.
  - *Alasan dipilih:* Resepsionis dapat mencari dengan sebagian digit KTP (tidak wajib 16 digit penuh), perubahan skema DB paling minimal, tidak butuh *backfill*, dan sangat cepat untuk skala hotel 21 kamar.
- **Opsi 2 — Tambah Kolom `nomorIdentitasHash` (HMAC Index) + `Guest.deletedAt` *(Tidak Dipilih)*:**
  - Lebih cepat untuk jutaan baris, tetapi hanya bisa mencocokkan 16 digit KTP lengkap persis dan memerlukan *backfill* serta pengelolaan kunci hash tambahan.

## 5. Keputusan Perilaku (*Agreed Behavior*)
1. **Aksi Delete (`DELETE /api/tamu/[id]`):**
   - Dapat dijalankan oleh semua staf aktif yang login (`permission: 'tamu.write'`, `financialKey: 'optional'`, `csrf: true`) melalui dialog konfirmasi di `/tamu`.
   - Jika tamu masih memiliki reservasi berstatus aktif (`CONFIRMED` atau `CHECKED_IN`), tolak dengan `409` dan pesan jelas agar diselesaikan/dibatalkan terlebih dahulu.
   - Jika tamu memiliki `0` `Reservation` dan `0` `Kunjungan` → jalankan *hard-delete* (`tx.guest.delete`) + `AuditLog` (`aksi: 'DELETE'`, `dataBefore` tersanitasi).
   - Jika tamu sudah memiliki histori `Reservation` atau `Kunjungan` (mis. `CHECKED_OUT` / `CANCELLED` / `NO_SHOW`) → jalankan *soft-delete* (`tx.guest.update` set `deletedAt = new Date()`, `tamuLangganan = false`) + `AuditLog` (`aksi: 'DELETE'`).
   - Seluruh query daftar/pencarian/detail/edit tamu aktif (`/api/tamu`, `/api/tamu/[id]`, `/api/tamu/search`, pembuatan reservasi baru dengan `guestId`) memfilter `deletedAt: null`, sedangkan pembacaan histori `Reservation` / `Folio` / `Kunjungan` tetap dapat membaca relasi `Guest` seperti biasa.
2. **Tampilan Data KTP (`nomorIdentitas`):**
   - `GET /api/tamu`, `POST /api/tamu`, `GET /api/tamu/[id]`, dan `PUT /api/tamu/[id]` mengembalikan `nomorIdentitas` hasil dekripsi secara **utuh** (tanpa masking `****`) untuk staf yang login (`projectGuestResponse` tidak lagi menghapus `nomorIdentitas` pada objek `Guest`, namun tetap menyaring field finansial saat Kunci Keuangan terkunci).
   - Kolom tabel `/tamu` diubah dari `Identitas (Masked)` menjadi `Identitas`, modal Detail/Riwayat menampilkan jenis & nomor identitas utuh, dan form Edit memuat nomor identitas asli.
   - `AuditLog` tetap menyimpan `nomorIdentitas` dalam bentuk ter-masking (`maskIdentitas`), dan endpoint non-tamu (`projectReservationResponse`, `projectFolioResponse`, laporan, CSV) tetap men-strip `nomorIdentitas`.
3. **Pencarian Berdasarkan KTP:**
   - Di `/tamu` (`GET /api/tamu?q=...`): mencocokkan `q` pada `nama`, `telepon`, `email`, `kotaAsal`, `alamat`, **atau** hasil dekripsi `nomorIdentitas` (case-insensitive substring).
   - Di `/reservasi` (`GET /api/tamu/search?q=...`): mencocokkan `q` (minimal 3 karakter) pada tamu langganan aktif (`tamuLangganan: true`, `deletedAt: null`) berdasarkan `nama`, `telepon`, **atau** hasil dekripsi `nomorIdentitas` (maksimal 10 hasil, tetap mengembalikan format hasil pencarian aman `{ id, nama, telepon, lastStay }`, lalu saat dipilih `GET /api/tamu/[id]` mengisi nomor KTP penuh ke form reservasi).

## 6. Detail Teknis untuk Implementasi (*Left to Builder*)
- File migrasi SQL: `prisma/migrations/20261210000000_guest_soft_delete/migration.sql` & `rollback.sql`, diterapkan juga ke database Supabase (`kunipfsscuxshascgtqf`), serta update `prisma/schema.prisma`.
- Penanganan dekripsi defensif saat pencarian: jika ada baris dengan ciphertext korup/gagal dekripsi, jangan gagalkan seluruh endpoint pencarian (perlakukan sebagai tidak cocok).
- Pembaruan placeholder input pencarian di `/tamu` dan `/reservasi`, serta penambahan unit/route test di `src/lib/__tests__/`.
