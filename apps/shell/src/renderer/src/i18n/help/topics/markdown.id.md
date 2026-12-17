# Editor Markdown

Editor Markdown membuka .md / .markdown — dan .txt / .json, langsung ke tampilan sumber — dengan tampilan **Kaya**, **Terpisah**, dan **Baca**.

- **Buka**: dari Beranda atau File ▸ Buka…; perintah baris perintah juga bisa.
- **Sunting**: penyuntingan WYSIWYG kaya atau tampilan terpisah langsung dengan Markdown mentah; ekstensi GFM (tabel, daftar tugas, coret, autolink) dirender langsung di tempat.
- **Blok kaya**: penyorotan sintaks Shiki untuk blok kode berpagar, GitHub Alerts (`[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`), rumus matematika KaTeX, diagram Mermaid, dan `[[wikilinks]]` ke file sefolder.
- **Menyimpan**: setia byte demi byte — BOM, CRLF, dan keberadaan baris baru di akhir file dipertahankan; penyimpanan tanpa perubahan tidak menulis ulang file.
- **Cari dan ganti**: ctrl+F mencari di dokumen; Ganti Semua menuliskan hasilnya kembali.
- **Mode tampilan**: beralih antara **Kaya** (`⌥⌘1` / `Ctrl+Alt+1`), **Terpisah** (`⌥⌘2` / `Ctrl+Alt+2`), dan **Baca** (`⌥⌘3` / `Ctrl+Alt+3`), atau buka tampilan **Sumber** mentah (`⌘E` / `Ctrl+E`).

## Bilah alat

Satu baris tombol di atas editor (arahkan kursor untuk melihat keterangan):

![Bilah alat Markdown](img/md-toolbar.png)

- **File & riwayat**: Simpan, Simpan Sebagai…, Urungkan, Ulangi, Temukan; sakelar **Simpan Otomatis** di sebelah kanan menulis perubahan ke disk secara berkala.
- **Mode tampilan**: beralih antara tampilan **Kaya**, **Terpisah**, dan **Baca**, atau aktifkan/nonaktifkan tampilan **Sumber** mentah.
- **Gaya paragraf** (drop-down): berpindah antara teks isi dan berbagai tingkat judul.
- **Format sebaris**: **tebal**, _miring_, ~~coret~~, `kode sebaris`, tautan.
- **Daftar**: daftar poin, daftar bernomor, daftar tugas.
- **Sisipkan**: tabel, gambar, garis pemisah.
- **Properti**: menyisipkan atau melompat ke blok YAML front matter di bagian atas file.
- **Kerangka**: melompat menurut hierarki judul.
- **Ejaan**: menyalakan atau mematikan pemeriksaan ejaan untuk dokumen ini.
- **Pengaturan host gambar**: gambar yang ditempel dan dijatuhkan pergi lebih dulu ke penyimpanan Anda sendiri — kompatibel S3 (R2/OSS/COS/MinIO), SM.MS, atau GitHub — salinan assets lokal tetap menjadi cadangan.

Tiga contoh singkat:

- **Judul**: letakkan kursor di baris itu ▸ drop-down gaya paragraf ▸ "Judul 1".
- **Tabel**: klik **Sisipkan tabel** ▸ seret untuk memilih jumlah baris/kolom ▸ ketik di dalam sel; pratinjau langsung merendernya.
- **Daftar tugas**: pilih beberapa baris ▸ klik **Daftar tugas** ▸ setiap baris menjadi `- [ ]`, dan di pratinjau tampil sebagai kotak centang.

## Ekspor

Menu File, semuanya lokal dan semuanya menanyakan tempat untuk menaruh hasilnya:

- **Ekspor sebagai Word…** dan **Ekspor sebagai PDF…** menulis .docx atau .pdf yang sungguhan.
- **Ekspor sebagai gambar…** menulis satu PNG per halaman ke dalam direktori yang Anda pilih.
- **Konversi dan buka di Docs** mengonversi ke .docx dan membukanya di tab Docs bawaan di dalam aplikasi ini — ini bukan serah terima ke apa pun di cloud, dan salinan hasil konversi tinggal di folder cache yang dibersihkan setelah sekitar seminggu.

## Tampilan Sumber

Pita memuat sakelar **Sumber** (ikut dilokalkan bersama aplikasi). Nyalakan, dan editor diganti oleh Markdown mentah: persis teks yang ditulis sebuah penyimpanan, tidak ada yang dirapikan, tidak ada yang dinormalisasi di bawah Anda.

- **Penyuntingan setia byte demi byte.** Penyimpanan dari tampilan sumber menghasilkan byte yang sama dengan penyimpanan dari editor — BOM, CRLF, dan keberadaan baris baru di akhir file semuanya tetap utuh.
- **Ini dokumen yang sama.** Berganti bolak-balik sesuka hati; sumber itu adalah teks milik editor itu sendiri, bukan salinan yang harus digabungkan.
- **Bilah alat format tidak tersedia** selama tampilan ini terbuka, karena sebagian besar tombol itu menyisipkan konstruksi editor yang hanya bermakna di sisi hasil render. Bilah alat itu kembali begitu Anda menutup tampilan ini.
- **.txt dan .json** terbuka di sini langsung dalam tampilan sumber: tak ada yang perlu dirender, jadi sumbernya _adalah_ dokumennya.
