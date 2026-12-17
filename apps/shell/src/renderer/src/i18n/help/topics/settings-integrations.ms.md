# Tetapan, bahasa, tema dan integrasi MCP

## Membuka tetapan

Butang tetapan di penjuru kiri bawah pada Laman Utama membuka panel tetapan. Panel ini mempunyai tiga bahagian: Umum, Integrasi dan Perihal.

![Tetapan ▸ Umum, tempat bahasa, tema, autosimpan dan suis statistik penggunaan berada](img/settings-general.png)

## Bahasa

- Tetapan menawarkan **23 bahasa antara muka**: Inggeris, Cina ringkas, Jepun, Korea, Perancis, Jerman, Sepanyol, Thai, Indonesia, Rusia, Arab, Portugis, Itali, Poland, Czech, Belanda, Melayu, Ibrani, Hindi, Cina tradisional, Vietnam, Turki, dan Hungary.
- Pertukaran bahasa berkuat kuasa serta-merta dan kekal, manakala bar menu sistem dibina semula dalam bahasa baharu itu.

## Tema

Tiga pilihan ialah Cerah, Gelap, dan Ikut Sistem. Mod Ikut Sistem mengikut rupa sistem pengendalian, dan editor akan mengubah warnanya mengikut tema itu tanpa kelip.

## Umum

- **Hantar statistik penggunaan tanpa nama** — diaktifkan secara lalai. Menggunakan Google Analytics 4 dan menghantar IP awam serta metadata pengangkutan anda; kandungan dokumen dan nama fail tidak pernah dikumpulkan, dan setiap peristiwa hanya membawa satu jenis seperti "membuka .docx". Anda boleh mematikannya di sini pada bila-bila masa.
- **Simpan automatik semua dokumen** membolehkan AutoSave secara lalai dalam setiap editor; anda masih boleh mematikannya untuk satu tetingkap sahaja.
- **Folder dikecualikan** — fail dalam folder ini tidak masuk senarai terkini, carian dan pemulihan sesi.
- **Lokasi simpanan** dengan butang **Tukar**, dan **Apl lalai untuk dokumen Office** untuk menuntut .docx / .xlsx / .pptx bagi GenOffice.

## Perihal

- **Versi**, pautan GitHub projek dan butang **Beri Bintang di GitHub**.
- **Saluran Kemas Kini**: Stabil atau Beta. Menukarnya berkuat kuasa serta-merta dan akan menyemak kemas kini; ia tidak akan menurunkan pemasangan Beta kembali ke Stabil.

## Penetapan sebagai aplikasi lalai

Tetapan boleh mendaftar GenOffice sebagai aplikasi yang mengendalikan fail .docx, .xlsx, .pptx, .pdf, dan yang lain. Pendaftaran ini dilakukan pada peringkat sistem, dan pengesahan diperlukan apabila diminta.

## Notis perisian pihak ketiga dan kemas kini

- Bantuan ▸ Notis Perisian Pihak Kedua memaparkan senarai penuh lesen perisian sumber terbuka yang disertakan dengan aplikasi.
- Bantuan ▸ Semak Kemas Kini memulakan pemeriksaan secara manual. Jika terdapat versi yang lebih baharu, aplikasi akan meminta anda memasangnya.

## Integrasi MCP (untuk pengguna lanjutan / klien MCP)

**Integrasi** ialah panel yang menyambungkan GenOffice kepada alat luaran dan ejen penulisan kod, dan ia ada babnya sendiri: Menyambungkan ejen penulisan kod. Versi ringkas — gunakan baris arahan setempat atau MCP, ikut bahagian itu, kemudian mulakan sesi daripada klien anda.

![Tetapan ▸ Integrasi: status pelancar CLI dan pilihan konfigurasi MCP](img/settings-integrations.png)

Di bawah **Pelayan HTTP tempatan**, aplikasi ini boleh menjalankan pelayan itu sendiri — suis pendayakan dan port — dan **Lanjutan** menambah URL semakan kesihatan serta fail log. Ia hanya mendengarkan pada localhost.

## Ringkasan baris arahan

| Perintah           | Fungsinya                             |
| ------------------ | ------------------------------------- |
| `genoffice <fail>` | membuka fail                          |
| `genoffice mcp`    | memulakan pelayan MCP tempatan        |
| `genoffice --help` | memaparkan semua perintah dan pilihan |
