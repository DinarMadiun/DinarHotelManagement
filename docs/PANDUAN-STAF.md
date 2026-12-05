# Panduan Staf Hotel Din.Ar

Panduan singkat untuk pekerjaan harian resepsionis dan pencatatan keuangan. Semua pengguna bekerja dengan satu role operasional, **STAFF**. Hak akses ke bagian keuangan tetap ditentukan server melalui **Kunci Keuangan**; status tombol di browser bukan pengganti pemeriksaan server.

---

## Alur meja depan harian

1. **Masuk & Ganti Sandi Awal:** masuk dengan akun staf masing-masing (jangan berbagi akun atau sandi). Jika baru dibuat atau diminta sistem, langsung buat sandi pribadi baru di `/ganti-password`.
2. **Buat Reservasi atau Walk-in (`/reservasi`):**
   - Form pembuatan reservasi/walk-in tampil responsif (3 kolom sejajar di PC/layar lebar; 1 kolom rapi di HP dengan bar total menempel di bawah).
   - **Data Tamu:**
     - Jika tamu pernah menginap dan tercatat sebagai tamu langganan, cari lewat **Tamu lama (nama / telepon)** (minimal 3 karakter).
     - Untuk tamu baru, isi **Nama tamu**, **Alamat** (wajib 1 baris, maksimal 200 karakter), telepon, kewarganegaraan, dan jenis + nomor identitas.
     - Centang **Simpan data tamu untuk check-in berikutnya (tamu langganan)** hanya jika tamu menyetujui datanya disimpan ke pencarian tamu lama.
   - **Tanggal & Kamar:** pilih check-in/check-out dan kamar utama. Untuk 1 kunjungan dengan lebih dari 1 kamar, centang **Kamar tambahan** — seluruh kamar pada kunjungan itu akan berbagi satu **No. Buku Tamu**.
   - **Potongan & Rincian Harga:** total tarif dihitung otomatis oleh server (`RoomTypeTariff`). Jika memberi potongan harga, wajib mengisi alasan (3–100 karakter); potongan **lebih dari 20%** hanya bisa disimpan saat **Kunci Keuangan** terbuka.
3. **Data Tamu & APOA (`/tamu`):** gunakan untuk memperbarui profil tamu. Pilih kewarganegaraan (`WNI`/`WNA`) dengan benar; data hitungan WNA tetap tersedia di layar walaupun ekspor CSV APOA sudah dihapus.
4. **Check-in, Pindah Kamar, Perpanjangan & Check-out (`/reservasi`):**
   - Saat **Check-in**, sistem otomatis menetapkan **No. Buku Tamu** untuk kunjungan tersebut (bisa disesuaikan dengan buku fisik jika perlu).
   - Saat **Check-out** melewati jam check-out standar (`12:00 WIB`), sistem menghitung biaya **late check-out 10%**; pilih untuk menagih (`CHARGE`, otomatis masuk folio & pembayaran) atau membebaskan (`WAIVE` dengan alasan wajib; rincian pembebasan hanya tampil di bagian keuangan).
5. **Folio, Pembayaran & Cetak Kuitansi (`/folio` & `/kunjungan/[id]/print`):**
   - Catat pembayaran dengan metode **`TUNAI`**, **`TRANSFER`**, atau **`REDDOORZ`** (untuk kunjungan multi-kamar, pembayaran otomatis dibagi proporsional ke folio kamar terkait).
   - Klik **Cetak Kuitansi / PDF** untuk mencetak bukti kunjungan (menampilkan header hotel, No. Buku Tamu, tamu & alamat, daftar kamar, waktu menginap WIB, jumlah malam, total + **terbilang Rupiah**, metode bayar, dan biaya late check-out).
   - Koreksi **Void** biaya/pembayaran hanya bisa dilakukan saat **Kunci Keuangan** terbuka dan wajib disertai alasan.
6. **Akhir Shift:** periksa status kamar dan tanggal bisnis sebelum mengakhiri shift, lalu ikuti prosedur serah-terima hotel untuk uang tunai, bukti transfer, dan dokumen asli.

---

## Kunci Keuangan

- Status Kunci Keuangan terlihat di sidebar aplikasi. Pilih **Buka Kunci**, masukkan kunci yang diberikan melalui prosedur pengelola, lalu tunggu status server terverifikasi.
- Sesi terbuka berlaku **15 menit**. Setelah kedaluwarsa, bagian keuangan terkunci kembali otomatis. Logout juga mencabut sesi buka kunci.
- Saat terbuka, staf yang berwenang dapat mengakses laporan kas, ekspor CSV, daftar pengeluaran, riwayat tutup hari, pengaturan properti/pengguna, audit log, void folio, dan diskon > 20%. Jangan meninggalkan layar terbuka tanpa pengawasan atau menyimpan kunci di browser/catatan bersama.
- Untuk melihat daftar tarif kamar yang berlaku (`<= 2 tamu` dan `> 2 tamu`), buka menu **Daftar Tarif** (`/tarif`) yang bersifat baca-saja.
- **Ganti Kunci** memerlukan kunci saat ini dan konfirmasi kunci baru (minimal **10 karakter** atau **3 kata**, maksimal 72 byte UTF-8). Hubungi pengelola sebelum mengganti kunci bersama.
- Lockout gagal-buka bersifat **global**: 5 percobaan gagal berturut-turut mengunci semua staf selama 1 menit, lalu naik menjadi 5 menit → 15 menit → paling lama 60 menit. Bila perlu pemulihan darurat, hubungi pengelola.

---

## Pengeluaran saat Kunci Keuangan terkunci (`/pengeluaran`)

Formulir pengeluaran baru tetap dapat digunakan sebagai **write-only**:

1. Isi tanggal, pilih kategori pengeluaran dari daftar, nominal, metode pembayaran (`TUNAI`, `TRANSFER`, `KAS_KECIL`), jenis beban, dan keterangan pendukung.
2. Periksa kembali isian sebelum mengirim. Saat terkunci, daftar kategori, riwayat pengeluaran, saldo kas kecil, dan total tidak ditampilkan.
3. Setelah berhasil, layar hanya menampilkan tanda terima berupa **ID dan status**. Simpan ID tersebut untuk pencocokan melalui prosedur internal; jangan mengirim ulang hanya karena rincian tidak muncul agar tidak terjadi pencatatan ganda.
4. Untuk melihat daftar lengkap, saldo kas kecil, atau koreksi, buka **Kunci Keuangan** terlebih dahulu.

---

## Tutup Hari saat Kunci Keuangan terkunci & terbuka (`/tutup-hari`)

1. Buka **Tutup Hari** dan pastikan **tanggal bisnis WIB** sudah benar.
2. Hitung uang tunai fisik di laci kas sesuai prosedur serah-terima shift.
   - Saat **terkunci** (*blind count*), sistem **tidak** menampilkan kas sistem (`kasDiharapkan`), selisih kas, maupun riwayat tutup hari — Anda hanya menginput jumlah kas fisik dan catatan setoran opsional, lalu menerima tanda terima ID & status `CLOSED`.
   - Saat **terbuka**, tampil ringkasan uang masuk (`TUNAI`, `TRANSFER`, `REDDOORZ`), pengeluaran kas, **Laba Kas**, serta bagian **Setoran & Selisih Kas** dan riwayat tutup hari.
3. Pilih **Tutup Hari Sekarang** hanya setelah pemeriksaan operasional selesai. Jika tanggal atau status tidak sesuai, jangan mengulang tutup hari — hubungi pengelola.

---

## Laporan Kas & Ekspor CSV (`/laporan`)

- Laporan menampilkan data berbasis **kas (cash basis)** dan **WIB (`Asia/Jakarta`)**: uang masuk per metode (`TUNAI`, `TRANSFER`, `REDDOORZ`), pengeluaran, serta **Laba Kas** harian, MTD, dan YTD.
- Tombol **Ekspor Harian** dan **Ekspor Bulanan** hanya aktif/diizinkan saat **Kunci Keuangan** terbuka, mengunduh file `.csv` (UTF-8 BOM, pemisah titik koma `;` agar rapi saat dibuka di Microsoft Excel setelan Indonesia, angka Rupiah bulat polos, dan tanpa data pribadi tamu).

---

## Pelaporan tamu asing melalui APOA

Ekspor CSV APOA/WNA telah dihapus. Profil tamu tetap menyimpan kewarganegaraan dan halaman **Tamu** tetap menampilkan hitungan WNA untuk membantu proses manual:

1. Pastikan kewarganegaraan dan profil tamu dicatat dengan benar di aplikasi.
2. Buka portal resmi [APOA Imigrasi](https://apoa.imigrasi.go.id) menggunakan akun resmi hotel.
3. Masukkan data langsung ke portal berdasarkan paspor/dokumen perjalanan asli sesuai jadwal pelaporan yang berlaku. Jangan menggunakan nomor identitas tersamarkan di aplikasi sebagai pengganti dokumen asli.
