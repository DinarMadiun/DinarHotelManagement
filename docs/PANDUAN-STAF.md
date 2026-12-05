# Panduan Staf Hotel Din.Ar

Panduan singkat untuk pekerjaan harian resepsionis dan pencatatan keuangan. Semua pengguna bekerja dengan satu role operasional, **STAFF**. Hak akses ke bagian keuangan tetap ditentukan server melalui Kunci Keuangan; status tombol di browser bukan pengganti pemeriksaan server.

## Alur meja depan harian

1. Masuk dengan akun staf masing-masing. Jangan berbagi akun atau kata sandi.
2. Buka **Reservasi** untuk mencari atau membuat reservasi. Pastikan nama tamu, nomor telepon, alamat, tanggal menginap, dan kamar sesuai dokumen/pesanan.
3. Buka **Tamu** untuk menambah atau memperbarui profil. Pilih kewarganegaraan dengan benar; data WNI/WNA dan hitungannya tetap tersedia walaupun ekspor APOA tidak tersedia.
4. Gunakan tindakan check-in, pindah kamar, perpanjangan, dan check-out pada reservasi sesuai kondisi sebenarnya. Biaya individual yang berlaku, termasuk biaya late check-out yang dikenakan, tetap dicatat pada kunjungan.
5. Gunakan **Folio** untuk melihat sisa tagihan per tamu, mencatat pembayaran, atau mencatat biaya individual. Cetak bukti kunjungan melalui **Cetak Kuitansi / PDF** pada folio. Halaman cetak memerlukan staf terautentikasi dan hanya menampilkan data kuitansi individual serta kolom properti yang aman.
6. Periksa status kamar dan tanggal bisnis sebelum mengakhiri shift. Ikuti prosedur serah-terima hotel untuk uang tunai, bukti transfer, dan dokumen asli.

## Kunci Keuangan

- Status Kunci Keuangan terlihat di shell aplikasi. Pilih **Buka Kunci**, masukkan kunci yang diberikan melalui prosedur hotel, lalu tunggu status server terverifikasi.
- Sesi terbuka berlaku **15 menit**. Setelah kedaluwarsa, bagian keuangan terkunci kembali otomatis. Logout juga mencabut sesi buka kunci.
- Saat terbuka, staf yang berwenang dapat mengakses daftar dan ringkasan keuangan yang sesuai. Jangan meninggalkan layar terbuka tanpa pengawasan; jangan membagikan atau menyimpan kunci di browser, catatan bersama, atau perangkat umum.
- **Ganti Kunci** memerlukan kunci saat ini dan konfirmasi kunci baru. Kunci baru harus memenuhi kebijakan minimal 10 karakter atau 3 kata, dengan batas 72 byte UTF-8. Ikuti prosedur pengelola sebelum mengganti kunci bersama.
- Kunci dan kebijakan gagal-buka bersifat **global**. Lima percobaan gagal berturut-turut mengunci semua staf selama 1 menit. Kegagalan berikutnya setelah masa kunci berakhir menaikkan durasi menjadi 5 menit, lalu 15 menit, kemudian paling lama 60 menit. Percobaan saat masa kunci aktif tidak memperpanjang timer. Buka kembali hanya setelah masa tunggu dan pastikan kunci yang benar; hubungi pengelola bila kebijakan lockout perlu dipulihkan.
- Jika status tidak dapat diverifikasi atau layanan bermasalah, anggap bagian keuangan terkunci. Jangan mencoba mengatasi pembatasan dengan URL langsung.

## Pengeluaran saat Kunci Keuangan terkunci

Formulir pengeluaran baru tetap dapat digunakan sebagai **write-only**:

1. Isi tanggal, ID kategori yang diberikan sesuai prosedur, nominal, metode pembayaran, dan keterangan pendukung yang diminta.
2. Periksa kembali isian sebelum mengirim. Saat terkunci, daftar kategori, daftar pengeluaran, saldo kas kecil, dan total tidak ditampilkan.
3. Setelah berhasil, layar hanya menampilkan tanda terima berupa ID dan status. Simpan ID tersebut untuk pencocokan melalui prosedur internal; nominal atau rincian tidak dapat dilihat kembali dari layar terkunci.
4. Koreksi atau melihat rincian memerlukan pembukaan Kunci Keuangan dan mengikuti prosedur pencatatan hotel.

Jangan mengirim ulang hanya karena rincian tidak muncul. Periksa tanda terima ID/status terlebih dahulu untuk mencegah pencatatan ganda.

## Tutup Hari saat Kunci Keuangan terkunci

1. Buka **Tutup Hari** dan pastikan tanggal bisnis yang ditampilkan benar.
2. Ikuti prosedur fisik hitung kas dan serah-terima shift hotel. Layar terkunci tidak menampilkan saldo yang diharapkan, selisih, atau riwayat tutup hari.
3. Pilih **Tutup Hari Sekarang** hanya setelah pemeriksaan operasional selesai.
4. Simpan tanda terima yang hanya berisi ID dan status `CLOSED`. Jangan mengharapkan nominal hitungan, kas yang seharusnya, selisih, atau riwayat ditampilkan saat terkunci.

Jika tanggal atau status tidak sesuai, jangan mengulang tutup hari; minta bantuan pengelola melalui prosedur internal.

## Pelaporan tamu asing melalui APOA

Ekspor CSV APOA/WNA telah dihapus. Profil tamu tetap menyimpan kewarganegaraan dan halaman **Tamu** tetap menampilkan hitungan WNA; gunakan informasi itu untuk membantu proses manual, bukan sebagai berkas pelaporan.

1. Pastikan kewarganegaraan/profil tamu dicatat dengan benar di aplikasi.
2. Buka portal resmi [APOA Imigrasi](https://apoa.imigrasi.go.id) menggunakan akun dan prosedur pelaporan hotel.
3. Masukkan data yang diwajibkan langsung ke portal berdasarkan paspor atau dokumen perjalanan asli dan jadwal pelaporan yang berlaku.
4. Jangan membuat atau mencari CSV dari aplikasi. Nomor identitas yang mungkin ditampilkan secara tersamar bukan pengganti dokumen asli.
5. Ikuti ketentuan akses portal dan kebijakan perlindungan data hotel. Jangan membagikan kata sandi portal atau mengirim data tamu melalui kanal yang tidak disetujui.
