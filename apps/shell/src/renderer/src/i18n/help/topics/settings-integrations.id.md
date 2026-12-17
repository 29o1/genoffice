# Pengaturan, bahasa, tema, dan integrasi MCP

## Membuka pengaturan

Tombol pengaturan di kiri bawah Beranda membuka panel pengaturan. Panel ini memiliki tiga bagian: Umum, Integrasi, dan Tentang.

![Pengaturan ▸ Umum, tempat bahasa, tema, Autosave, dan sakelar statistik penggunaan berada](img/settings-general.png)

## Bahasa

- Pengaturan menawarkan **23 bahasa antarmuka**: Inggris, Tionghoa Sederhana, Jepang, Korea, Prancis, Jerman, Spanyol, Thai, Indonesia, Rusia, Arab, Portugis, Italia, Polandia, Ceko, Belanda, Melayu, Ibrani, Hindi, Tionghoa Tradisional, Vietnam, Turki, dan Hungaria.
- Beralih bahasa berlaku seketika dan bertahan; bilah menu sistem dibangun ulang mengikuti bahasa tersebut.

## Tema

Terang / Gelap / Ikuti Sistem. Mode Ikuti Sistem mengikuti tampilan sistem operasi, dan para editor mengganti tema senada tanpa berkedip.

## Umum

- **Kirim statistik penggunaan anonim** — aktif secara default. Menggunakan Google Analytics 4 dan mengirim IP publik serta metadata transport Anda; isi dokumen dan nama file tidak pernah dikumpulkan, dan setiap peristiwa hanya membawa jenis seperti "membuka .docx". Anda bisa mematikannya di sini kapan saja.
- **Simpan otomatis semua dokumen** menyalakan AutoSave secara default di setiap editor; Anda tetap bisa mematikannya untuk satu jendela.
- **Folder yang dikecualikan** — berkas di folder ini tidak masuk daftar terbaru, pencarian, dan pemulihan sesi.
- **Lokasi penyimpanan** dengan tombol **Ubah**, dan **Aplikasi default untuk dokumen Office** untuk mengambil alih .docx / .xlsx / .pptx bagi GenOffice.

## Tentang

- **Versi**, tautan GitHub proyek, dan tombol **Beri Bintang di GitHub**.
- **Saluran Pembaruan**: Stabil atau Beta. Mengubahnya langsung berlaku dan memeriksa pembaruan; ini tidak akan menurunkan instalasi Beta kembali ke Stabil.

## Pengikatan aplikasi predefinida

Pengaturan dapat mendaftarkan GenOffice sebagai aplikasi penangan .docx / .xlsx / .pptx / .pdf dan sejenisnya (pendaftaran aplikasi predefinida tingkat sistem; konfirmasi saat diminta).

## Pemberitahuan pihak ketiga dan pembaruan

- Bantuan ▸ Pemberitahuan Perangkat Lunak Pihak Ketiga: inventaris lengkap lisensi OSS yang disertakan dengan aplikasi.
- Bantuan ▸ Periksa Pembaruan…: memicu pemeriksaan manual; versi yang lebih baru menawarkan dipasang.

## Integrasi MCP (untuk pengguna lanjutan / klien MCP)

**Integrasi** adalah panel yang menghubungkan GenOffice dengan alat eksternal dan agen coding, dan ia punya artikel tersendiri: Menghubungkan agen coding. Versi singkat — gunakan baris perintah lokal atau MCP, ikuti bagian itu, lalu mulai sesi dari klien Anda.

![Pengaturan ▸ Integrasi: status peluncur CLI dan opsi konfigurasi MCP](img/settings-integrations.png)

Di bawah **Server HTTP lokal**, aplikasi dapat menjalankan server itu sendiri — sakelar aktif dan port — dan **Lanjutan** menambahkan URL pemeriksaan kesehatan serta file log. Ia hanya mendengarkan di localhost.

## Lembar pintasan baris perintah

| Perintah           | Fungsinya                |
| ------------------ | ------------------------ |
| `genoffice <file>` | membuka sebuah file      |
| `genoffice mcp`    | memulai server MCP lokal |
| `genoffice --help` | semua perintah dan opsi  |
