# Panduan Penggunaan Sistem Manajemen Hotel

Panduan ini disusun untuk staf meja depan (*front desk*), kasir, pengelola operasional, dan pemilik hotel agar dapat menggunakan aplikasi manajemen hotel sehari-hari dengan benar dan aman.

> **Catatan keamanan penting:**
> - Semua pengguna operasional menggunakan satu peran kerja (`STAFF`).
> - Akses ke laporan laba kas, pengeluaran, riwayat tutup hari, perubahan profil properti, kelola pengguna, audit log, *void* transaksi, dan potongan harga di atas 20% dilindungi oleh **Kunci Keuangan** di server.
> - Nama hotel pada judul browser, halaman login, header, dan kuitansi otomatis mengikuti pengaturan **Nama Properti** di menu **Setup Properti & Pajak** (bawaan: **Hotel Din.Ar**).

---

## Daftar Isi

1. [Masuk ke Aplikasi & Ganti Sandi Awal](#1-masuk-ke-aplikasi--ganti-sandi-awal)
2. [Mengenal Menu & Kunci Keuangan](#2-mengenal-menu--kunci-keuangan)
3. [Reservasi & Walk-In (`/reservasi`)](#3-reservasi--walk-in-reservasi)
4. [Check-In, Pindah Kamar, Perpanjang & Check-Out](#4-check-in-pindah-kamar-perpanjang--check-out)
5. [Folio, Pembayaran & Cetak Kuitansi (`/folio`)](#5-folio-pembayaran--cetak-kuitansi-folio)
6. [Data Tamu & Pelaporan APOA (`/tamu`)](#6-data-tamu--pelaporan-apoa-tamu)
7. [Pengeluaran & Kas Kecil (`/pengeluaran`)](#7-pengeluaran--kas-kecil-pengeluaran)
8. [Tutup Hari / Night Audit (`/tutup-hari`)](#8-tutup-hari--night-audit-tutup-hari)
9. [Daily Flash, Laporan Kas & Ekspor CSV (`/laporan`)](#9-daily-flash-laporan-kas--ekspor-csv-laporan)
10. [Master Kamar (`/kamar`) & Daftar Tarif (`/tarif`)](#10-master-kamar-kamar--daftar-tarif-tarif)
11. [Setup Properti & Pajak (`/properti`)](#11-setup-properti--pajak-properti)
12. [Pengguna & Audit Log (`/users`)](#12-pengguna--audit-log-users)
13. [Pertanyaan Umum & Kendala Harian](#13-pertanyaan-umum--kendala-harian)

---

## 1. Masuk ke Aplikasi & Ganti Sandi Awal

1. Buka alamat aplikasi di browser (Chrome/Edge terbaru disarankan).
2. Masukkan **Username** dan **Password** akun Anda masing-masing, lalu klik **Masuk**.
   - **Jangan berbagi username/password** antarstaf agar setiap transaksi tercatat atas nama petugas yang sebenarnya di *Audit Log*.
3. Jika Anda masuk menggunakan akun baru atau sandi sementara dari admin, sistem akan mengarahkan Anda ke halaman **`/ganti-password`**.
   - Isi **Password Saat Ini** dan buat **Password Baru** pribadi yang kuat, lalu simpan.
   - Setelah berhasil, Anda langsung masuk ke menu **Reservasi & Front Desk**.
4. Demi keamanan, klik **Keluar** di bagian bawah menu samping (*sidebar*) setiap kali selesai bertugas.

---

## 2. Mengenal Menu & Kunci Keuangan

### Daftar Menu Utama (*Sidebar*)
| Menu | Fungsi Utama | Perlu Kunci Keuangan? |
| --- | --- | --- |
| **Daily Flash & Laporan** (`/laporan`) | Ringkasan kamar, uang masuk per metode, pengeluaran, laba kas, ekspor CSV | Sebagian *(angka laba, pengeluaran & ekspor CSV butuh Kunci)* |
| **Reservasi & Front Desk** (`/reservasi`) | Buat reservasi/walk-in, check-in, pindah kamar, perpanjang, check-out | Tidak *(kecuali potongan > 20% & bebaskan biaya late check-out)* |
| **Folio & Kasir** (`/folio`) | Tambah biaya kamar/tambahan, catat pembayaran, cetak kuitansi | Tidak *(kecuali Void biaya/pembayaran)* |
| **Data Tamu** (`/tamu`) | Cari, tambah, ubah profil tamu, hitung tamu WNI/WNA | Tidak *(rincian riwayat tagihan tamu butuh Kunci)* |
| **Pengeluaran & Kas Kecil** (`/pengeluaran`) | Catat pengeluaran harian; lihat daftar, kas kecil & beban berulang | Input baru bisa tanpa Kunci (*write-only*); daftar/saldo butuh Kunci |
| **Tutup Hari (Night Audit)** (`/tutup-hari`) | Hitung uang fisik & tutup hari bisnis WIB | Tanpa Kunci = *blind count*; dengan Kunci = selisih, setoran & riwayat |
| **Master Kamar** (`/kamar`) | Lihat status kamar (Tersedia, Terisi, OOO/Maintenance) & kelola unit | Operasional bisa tanpa Kunci |
| **Daftar Tarif** (`/tarif`) | Tabel baca-saja tarif standar per tipe kamar (`<= 2` & `> 2` tamu) | Tidak *(baca-saja)* |
| **Setup Properti & Pajak** (`/properti`) | Ubah profil hotel, jam check-in/out, rekening, penandatangan, Buku Tamu | **Ya** *(tampilan edit hanya terbuka jika Kunci dibuka)* |
| **Pengguna & Audit Log** (`/users`) | Kelola akun staf, reset sandi sementara, lihat Audit Log | **Ya** *(wajib buka Kunci)* |

### Cara Menggunakan Kunci Keuangan
1. Pada panel bawah di menu samping (*sidebar*), lihat status **Kunci Keuangan**.
2. Klik **Buka Kunci**, masukkan Kunci Keuangan dari pengelola/owner, lalu konfirmasi.
3. Setelah terbuka, Kunci Keuangan berlaku selama **15 menit** (lalu terkunci otomatis). Klik **Keluar** juga langsung mengunci sesi kembali.
4. **Batas salah input:** 5 kali gagal berturut-turut akan mengunci percobaan buka kunci sementara secara global (1 menit → 5 menit → 15 menit → maks. 60 menit). Jangan menebak-nebak kunci.
5. **Mengganti Kunci:** hanya dilakukan atas persetujuan pengelola menggunakan kunci lama + kunci baru (minimal 10 karakter atau 3 kata, maksimal 72 byte).

---

## 3. Reservasi & Walk-In (`/reservasi`)

Menu ini adalah halaman utama kerja resepsionis.

### Membuat Reservasi atau Walk-In Baru
1. Klik tombol **+ Reservasi Baru** (untuk pemesanan mendatang) atau **Walk-In Cepat** (untuk tamu yang langsung datang dan check-in saat itu juga).
2. **Bagian 1 — Data Tamu:**
   - **Tamu lama:** ketik minimal 3 huruf pada kolom pencarian **Tamu lama (nama / telepon)** lalu pilih tamu jika sebelumnya ditandai sebagai tamu langganan.
   - **Tamu baru:** isi **Nama tamu** dan **Alamat** (wajib diisi untuk check-in baru, **1 baris saja tanpa Enter**, maksimal 200 karakter — contoh: `Jl. Pahlawan No. 10, Madiun`). Isi telepon, kewarganegaraan (`Indonesia`/`WNA`), jenis & nomor identitas (KTP/Paspor/SIM — disimpan terenkripsi).
   - Centang **Simpan data tamu untuk check-in berikutnya** hanya bila tamu setuju datanya disimpan pada pencarian tamu langganan.
3. **Bagian 2 — Tanggal, Kamar & Sumber:**
   - Pilih **Tanggal Check-In** dan **Tanggal Check-Out** (tampil juga dalam kata-kata agar mudah dicek).
   - Pilih **Kamar Utama** yang tersedia pada rentang tanggal tersebut.
   - Jika satu rombongan/tamu memesan **lebih dari 1 kamar dalam satu kunjungan**, centang kamar tambahan pada bagian **Kamar tambahan**. Semua kamar dalam kunjungan itu otomatis berbagi **1 Nomor Buku Tamu**.
   - Pilih **Sumber Booking** (`Walk-In`, `Langsung (Direct)`, `Telepon / WhatsApp`, `RedDoorz`, atau `Korporat`) serta jumlah **Dewasa** & **Anak**.
4. **Bagian 3 — Potongan & Rincian Harga:**
   - Tarif kamar dihitung otomatis dari tabel tarif resmi (`RoomTypeTariff`) sesuai tipe kamar dan jumlah tamu (`<= 2` atau `> 2` tamu).
   - Bila memberi **Potongan Harga (Rp)**, isi nominal bulat Rupiah dan wajib isi **Alasan potongan** (3–100 karakter).
   - **Aturan potongan > 20%:** jika total potongan melebihi 20%, sistem menolak penyimpanan kecuali **Kunci Keuangan** sedang dibuka.
5. Periksa total biaya dan klik **Simpan**. Untuk **Walk-In**, tamu langsung berstatus *Checked-In* dan mendapatkan nomor Buku Tamu.

---

## 4. Check-In, Pindah Kamar, Perpanjang & Check-Out

Pada daftar reservasi di `/reservasi`:
- **Check-In (status Confirmed/Tentative):**
  1. Klik **Check-in** pada baris tamu.
  2. Pastikan kamar sudah dipilih dan **Alamat tamu** sudah lengkap (1 baris, maks. 200 karakter).
  3. Konfirmasi check-in. Sistem otomatis membuatkan/menetapkan **Nomor Buku Tamu** untuk kunjungan tersebut.
- **Pindah Kamar (status Checked-In):** klik **Pindah Kamar**, pilih kamar tujuan yang kosong, lalu simpan. Tarif/tagihan mengikuti perubahan kamar sesuai aturan sistem.
- **Perpanjang Menginap (status Checked-In):** klik **Perpanjang**, pilih tanggal check-out baru yang lebih akhir, lalu simpan.
- **Check-Out & Biaya Late Check-Out (status Checked-In):**
  1. Klik **Check-out**.
  2. Jika proses dilakukan **sebelum atau tepat pukul 12:00 WIB**, check-out diproses langsung (sistem mengingatkan bila masih ada sisa tagihan folio).
  3. Jika proses dilakukan **setelah pukul 12:00 WIB**, muncul jendela keputusan **Late Check-Out** dengan biaya sesuai persentase hotel (bawaan **10%** dari tarif per malam):
     - **Tagih Biaya (`CHARGE`):** pilih metode pembayaran (**`Tunai`**, **`Transfer`**, atau **`RedDoorz`**) lalu konfirmasi. Biaya late check-out dan pembayarannya langsung masuk ke folio.
     - **Bebaskan Biaya (`WAIVE`):** hanya muncul jika **Kunci Keuangan** sedang terbuka, dan wajib mengisi alasan pembebasan (tercatat di Audit Log).

---

## 5. Folio, Pembayaran & Cetak Kuitansi (`/folio`)

1. Buka menu **Folio & Kasir** (atau klik tombol **Buka Folio** langsung dari baris reservasi).
2. Pilih folio tamu di daftar sebelah kiri.

### Menambah Biaya Tambahan
1. Pada bagian **Biaya / Tagihan**, pilih kategori (`KAMAR`, `MAKAN / F&B`, `LAUNDRY`, `MINIBAR`, `PARKIR`, atau `LAINNYA`).
2. Isi deskripsi dan nominal Rupiah, lalu klik **+ Tambah Biaya**.

### Mencatat Pembayaran
1. Pada bagian **Pembayaran**, pilih metode pembayaran:
   - **`Tunai`** — uang tunai diterima langsung di resepsionis.
   - **`Transfer`** — pembayaran melalui transfer bank ke rekening hotel.
   - **`RedDoorz`** — penerimaan melalui pembayaran RedDoorz.
2. Masukkan nominal pembayaran (Rupiah bulat) dan No. Referensi / catatan bila ada, lalu klik **+ Catat Bayar**.
3. **Untuk kunjungan multi-kamar:** pembayaran otomatis dibagi proporsional dalam Rupiah bulat ke seluruh folio kamar pada kunjungan tersebut, sehingga tidak menimbulkan selisih tagihan palsu.
4. **Koreksi / Void:** tombol **Void** pada baris biaya atau pembayaran hanya muncul saat **Kunci Keuangan** terbuka dan wajib disertai alasan. Jika pembayaran kunjungan multi-kamar di-void, seluruh pecahan kelompok pembayarannya otomatis ikut di-void.

### Mencetak Kuitansi Kunjungan
1. Klik **Cetak Kuitansi / PDF** pada header detail folio (membuka `/kunjungan/[id]/print`).
2. Kuitansi menampilkan:
   - Nama hotel, alamat, telepon, jam check-in/out & persen late check-out
   - **Nomor Buku Tamu**, nama tamu, alamat, daftar kamar, waktu menginap WIB
   - Rincian biaya kamar/tambahan/late check-out yang ditagihkan, rincian pembayaran, sisa tagihan, metode bayar, **Terbilang Rupiah**, dan **Nama Penandatangan** (jika sudah diisi di Setup Properti)
3. Klik tombol **Cetak / Simpan PDF** di pojok kanan atas untuk mencetak atau menyimpan PDF.

---

## 6. Data Tamu & Pelaporan APOA (`/tamu`)

1. Gunakan menu **Data Tamu** untuk melihat profil tamu, mencari berdasarkan nama/telepon/kota/alamat, menambah profil baru, atau memperbarui alamat/identitas tamu.
2. Nomor identitas (KTP/Paspor/SIM) tersimpan terenkripsi dan tampil tersamarkan demi privasi.
3. Untuk tamu warga negara asing (**WNA**):
   - Pastikan kolom **Kewarganegaraan** diisi dengan benar (`WNA` / negara asal).
   - Aplikasi menampilkan jumlah total tamu WNA di kartu ringkasan atas, namun **tidak mengekspor file CSV APOA**.
   - Pelaporan tamu asing dilakukan langsung secara manual melalui portal resmi **APOA Imigrasi** (`https://apoa.imigrasi.go.id`) dengan merujuk pada paspor/dokumen perjalanan asli tamu.

---

## 7. Pengeluaran & Kas Kecil (`/pengeluaran`)

Tampilan halaman ini menyesuaikan status **Kunci Keuangan**:

### Saat Kunci Keuangan Terkunci (Mode Input *Write-Only*)
- Staf tetap dapat mencatat pengeluaran operasional baru:
  1. Pilih **Tanggal**, **Kategori Pengeluaran** dari daftar dropdown, isi **Nominal (Rp)**, pilih **Metode Bayar** (`Tunai`, `Transfer Bank`, atau `Kas Kecil`), **Jenis Beban** (`Operasional` / `Investasi`), serta **Vendor / Keterangan** bila perlu.
  2. Klik simpan. Layar hanya menampilkan konfirmasi **ID dan status** tanpa menampilkan riwayat pengeluaran atau saldo kas kecil.
  3. **Jangan klik kirim ulang** hanya karena daftar pengeluaran tidak terlihat — simpan ID konfirmasi untuk pencocokan bila perlu.

### Saat Kunci Keuangan Terbuka
- Seluruh daftar pengeluaran, ringkasan pengeluaran, mutasi & saldo **Kas Kecil**, serta pengaturan **Alokasi Beban Berulang** tampil lengkap dan dapat diperiksa/dikelola.

---

## 8. Tutup Hari / Night Audit (`/tutup-hari`)

Lakukan tutup hari di akhir hari bisnis (berdasarkan zona waktu **WIB `Asia/Jakarta`** dan jam *Cut-Off Hari Bisnis* properti).

1. Buka **Tutup Hari (Night Audit)** dan periksa tanggal bisnis yang aktif.
2. Hitung uang tunai fisik yang ada di laci kas resepsionis.
3. **Jika Kunci Keuangan Terkunci (*Blind Count*):**
   - Sistem menyembunyikan perkiraan kas sistem, total pemasukan, selisih kas, dan riwayat tutup hari sebelumnya.
   - Masukkan **Jumlah Kas Fisik** hasil hitungan Anda dan catatan setoran bila ada, lalu klik **Tutup Hari Sekarang**.
4. **Jika Kunci Keuangan Terbuka:**
   - Sistem menampilkan rincian uang masuk berdasarkan metode (`Tunai`, `Transfer`, `RedDoorz`), pengeluaran tunai/kas kecil, **Laba Kas**, **Kas Diharapkan**, **Selisih Kas**, dan riwayat tutup hari sebelumnya.
   - Perbedaan/selisih maupun pembukaan ulang hari yang sudah ditutup (*Reopen Day*, wajib alasan + Kunci Keuangan) tercatat dalam Audit Log.

---

## 9. Daily Flash, Laporan Kas & Ekspor CSV (`/laporan`)

1. Menu **Daily Flash & Laporan** menyajikan ringkasan operasional harian berbasis kas (*cash basis*) dan tanggal WIB:
   - **Semua petugas:** dapat melihat **Okupansi Hari Ini** (`kamar terisi / kamar tersedia`) dan total **Uang Masuk Hari Ini**.
   - **Saat Kunci Keuangan Terbuka:** juga tampil **Pengeluaran Hari Ini**, rincian penerimaan **`Tunai`**, **`Transfer`**, **`RedDoorz`**, **Laba Kas Harian**, ringkasan **MTD** (*Month-to-Date*) & **YTD** (*Year-to-Date*), serta rincian pengeluaran per kategori.
2. **Ekspor CSV (Harian & Bulanan):**
   - Tombol **Ekspor Harian** dan **Ekspor Bulanan** memerlukan **Kunci Keuangan terbuka**.
   - File `.csv` memakai pemisah titik koma (`;`), format UTF-8 BOM (langsung rapi saat dibuka di Microsoft Excel setelan Indonesia), angka Rupiah bulat polos, dan **tanpa nama/data pribadi tamu**.

---

## 10. Master Kamar (`/kamar`) & Daftar Tarif (`/tarif`)

- **Master Kamar (`/kamar`):**
  - Melihat jumlah total kamar, kamar siap huni, kamar terisi, dan kamar *Out of Order / Maintenance*.
  - Mengelola tipe kamar, daftar unit kamar, serta mengubah status kesiapan kamar (mis. menandai kamar `MAINTENANCE` atau `OUT_OF_ORDER` saat perbaikan).
- **Daftar Tarif (`/tarif`):**
  - Halaman **baca-saja** yang menampilkan tarif resmi setiap tipe kamar: **Tarif `<= 2` Tamu / Malam**, **Tarif `> 2` Tamu / Malam**, kapasitas tamu, tanggal **Berlaku Sejak**, serta status tarif yang sedang **Berlaku**.
  - Seluruh perhitungan harga reservasi otomatis mengikuti daftar tarif ini.

---

## 11. Setup Properti & Pajak (`/properti`)

Halaman ini hanya dapat diubah saat **Kunci Keuangan terbuka**:

1. **Profil Hotel:**
   - **Nama Properti / Hotel** — nama yang tampil di tab browser, halaman login, header/sidebar aplikasi, dan header kuitansi.
   - **Alamat Lengkap**, **Kota / Kabupaten**, **Provinsi**, **Telepon**, **Email Properti**.
   - **Nama Penandatangan Kuitansi** — jika diisi, nama ini otomatis dicetak pada kolom tanda tangan kuitansi kunjungan tamu.
2. **Operasional & Zona Waktu:**
   - **Zona Waktu** (`WIB`, `WITA`, `WIT`), **Jam Check-In**, **Jam Check-Out**, **Cut-Off Hari Bisnis**, dan persentase **Late Check-Out (%)**.
3. **Setoran & Rekening Transfer:**
   - **Rekening Transfer Hotel** — informasi rekening bank tujuan transfer hotel.
   - **Rumus Setoran Kas** — pilih salah satu dari 3 mode:
     1. *Tunai Masuk - Pengeluaran Tunai* (`TUNAI_MIN_TUNAI_EXPENSE`)
     2. *Tunai Masuk - (Pengeluaran Tunai + Kas Kecil)* (`TUNAI_MIN_CASH_AND_PETTY_EXPENSE`)
     3. *Tunai Masuk Kotor (Tanpa Dikurangi Pengeluaran)* (`TUNAI_GROSS`)
   - **Kas Awal Setoran (Rp)** — bilangan bulat `>= 0`.
4. **Format Penomoran Buku Tamu:**
   - **Prefix Buku Tamu** (contoh `BT-`, maks. 20 karakter), **Zero Padding** (`0–12`), **Periode Reset** (`Tahunan`, `Bulanan`, atau `Tidak Pernah Reset`), dan **Nomor Awal** (`>= 1`).
   - *Catatan:* **Nomor Awal** hanya berlaku saat penghitung (*counter*) periode baru pertama kali dibuat; nomor yang sudah terbit tidak mundur atau dipakai ulang.
5. **Pajak & Service Charge:** ditetapkan **0%**; pengelola dapat memilih mode harga (`EXCLUSIVE` atau `INCLUSIVE`) yang riwayat perubahannya dicatat di tabel bawahnya.

---

## 12. Pengguna & Audit Log (`/users`)

Menu ini hanya terbuka saat **Kunci Keuangan terbuka**:
- **Tab Pengguna:** melihat daftar akun, menambah akun staf baru (mendapat sandi sementara dan wajib ganti sandi saat login pertama), mengaktifkan/menonaktifkan akun (langsung mencabut sesi login akun tersebut), atau mereset sandi.
- **Tab Audit Log:** menelusuri catatan aktivitas penting sistem (login, buat/ubah reservasi, pembayaran, void, pengeluaran, tutup hari, perubahan properti/user) dengan filter jenis aksi dan entitas.

---

## 13. Pertanyaan Umum & Kendala Harian

- **Mengapa menu laporan laba, pengaturan properti, atau pengguna terkunci?**
  Anda perlu membuka **Kunci Keuangan** di sidebar bawah. Jika sebelumnya sudah dibuka, ingat sesi otomatis terkunci kembali setelah **15 menit** atau setelah logout.
- **Kunci Keuangan terkunci karena salah masukkan 5 kali?**
  Tunggu masa jeda otomatis selesai (1–60 menit). Untuk pemulihan darurat, hubungi pengelola/admin teknis.
- **Mengapa staf baru langsung diminta mengganti password saat login?**
  Itu aturan keamanan wajib agar tidak ada akun operasional yang memakai password bawaan dari admin/pembuatan akun.
- **Mengapa tidak ada pilihan QRIS, Kartu Debit/Kredit, atau Deposit saat input bayar?**
  Sistem kini hanya menerima metode pembayaran aktif hotel yaitu **Tunai**, **Transfer**, dan **RedDoorz**. Transaksi lama yang pernah tercatat dengan metode sebelumnya tetap tampil dan terbaca normal di riwayat folio maupun kuitansi.
- **Aplikasi terasa lambat atau muncul pesan error koneksi?**
  Jangan klik tombol simpan berulang kali saat transaksi pembayaran atau pengeluaran sedang diproses; periksa kembali daftar reservasi/folio atau simpan ID konfirmasi lalu muat ulang halaman.
