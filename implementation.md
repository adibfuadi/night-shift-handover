# Implementasi: Night-Shift Handover

Status: **selesai dan sudah online.** Dokumen ini menjelaskan rancangan aplikasi yang sekarang berjalan. Cara menjalankannya ada di `README.md`, dan alasan di balik keputusannya ada di `DECISIONS.md`.

Rencana pertama memakai model AI untuk membaca log. Rencana itu diganti sebelum mesin handover ditulis, dan versi aslinya ada di commit `deec874`.

## 1. Tujuan

Manajer pagi membuka satu halaman dan dalam 60 detik tahu apa yang harus dikerjakan dulu. Setiap pernyataan bisa ditelusuri ke sumber aslinya.

## 2. Keputusan utama

| Topik | Pilihan | Alasan |
|---|---|---|
| Backend | Node.js, TypeScript, Fastify, Zod | Validasi input jelas, logging JSON sudah bawaan |
| Tampilan | React dan Vite, disajikan backend yang sama | Sesuai stack Vouch; cukup satu hosting |
| Pembacaan log | Aturan dan kosakata di kode, tanpa model AI | Tidak bisa mengarang fakta, hasil selalu sama, tidak butuh API key |
| Penyimpanan | Tanpa database | Semua riwayat dikirim di setiap request |
| Hosting | Vercel | Deploy otomatis setiap push ke `main` |
| Tes | Vitest | Berjalan tanpa jaringan |

## 3. Alur

```text
POST /handover
  1. Validasi request
  2. Buang data setelah 07:00 waktu hotel
  3. Pecah prosa menjadi catatan verbatim per malam
  4. Kenali topik, kamar, dan status tiap catatan
  5. Gabungkan catatan tentang masalah yang sama
  6. Hitung state, prioritas, dan tanda peringatan
  7. Cek kelengkapan, lalu kirim items, sources, dan warnings
```

### 3.1 Batas waktu shift

- Cutoff = `morningDate` pukul 07:00 di zona waktu hotel. Data setelahnya dibuang sebelum bagian lain membacanya.
- Shift terakhir = setelah 07:00 hari sebelumnya sampai cutoff. Jendela 24 jam dipakai agar kejadian siang hari tidak hilang.
- Catatan diurutkan berdasarkan `timestamp`, bukan urutan array, karena data contoh memang tidak urut.

### 3.2 Prosa

- Tanggal malam dibaca dari judul, misalnya `Night of Wed 27 May → morning Thu 28 May`. Tahun diambil dari tanggal yang diminta, dan nama hari dicek.
- Setiap bullet atau paragraf menjadi satu catatan. Paragraf yang membahas beberapa kamar dipecah per kamar.
- Teksnya selalu kutipan verbatim dalam bahasa aslinya.
- Catatan tanpa tanggal tetap tampil dengan tanda "Undated".

### 3.3 Topik dan status

- Kosakata umum hotel dalam bahasa Inggris, Mandarin, dan Indonesia/Melayu ada di `src/rules.ts`. Tidak ada kamar, nama tamu, atau ID event yang ditulis langsung di sana.
- `status` dari sistem adalah petunjuk. Jika isi catatan bertentangan, item tetap terbuka dan ditandai.
- Catatan yang tidak dipahami tetap tampil dengan tanda untuk ditinjau.

### 3.4 Rekonsiliasi antar malam

Catatan digabung jika topik dan kamarnya sama. Dua tamu dengan nama berbeda tidak pernah digabung, kecuali pada backlog paspor.

| Kondisi pada cutoff | State |
|---|---|
| Masih terbuka, dibuka sebelum shift terakhir | `still_open` |
| Dibuka sebelumnya, selesai pada shift terakhir | `newly_resolved` |
| Baru, atau dibuka kembali, pada shift terakhir | `new_tonight` |
| Selesai sebelum shift terakhir | `resolved_earlier` |

Tidak ada kabar bukan berarti selesai. Item tetap terbuka sampai ada catatan yang menutupnya.

### 3.5 Prioritas

- `act`: masih terbuka dan menyangkut keselamatan, kebocoran, brankas terkunci, pelaporan paspor, ketidakcocokan penghuni kamar, atau tamu yang akan pergi.
- `pending`: masalah lain yang masih terbuka.
- `fyi`: sudah selesai, sekadar informasi, gangguan peralatan kecil, atau masalah yang diasumsikan staf sudah beres.

### 3.6 Grounding

1. Isi item adalah kutipan catatan terbaru. Kode hanya menambahkan judul, kata kunci, saran, dan tanda peringatan.
2. Saran tindakan berasal dari templat tetap dan diberi label "Suggested" di halaman.
3. Setiap catatan sebelum cutoff harus muncul di sebuah item atau tercatat sebagai rutinitas yang dilewati. Jika ada yang hilang, request gagal dengan `500`.
4. Instruksi di dalam log tidak pernah dijalankan. Catatan seperti itu ditandai, dan isinya hanya tampil sebagai sumber.

## 4. Hal penting di data contoh

| Topik | Sumber | Penanganan |
|---|---|---|
| AC kamar 112 | evt_0002, prosa, evt_0018 | Satu item. 30 Mei: part tiba, perbaikan Sabtu pagi, kamar tetap out of order |
| Bocor dekat 215 | evt_0008, prosa, evt_0013 | `newly_resolved` pada 29 Mei, `resolved_earlier` pada 30 Mei |
| No-show 312 | evt_0010, prosa (Mandarin), evt_0012 | Sudah ditagih, lalu disengketakan, jadi dibuka kembali |
| Deposit 309 | evt_0007, prosa, evt_0014 | Tanggal keluar ambigu: 30 atau 31 Mei. Catatan check-in 4 malam menunjuk 30 Mei |
| Nama 309 vs booking | evt_0006 | Item terpisah dari deposit |
| Paspor 204, 207, 210, 211 | evt_0003, evt_0009, evt_0019 | Aturan 48 jam baru dicatat 30 Mei, jadi tidak disebut di handover 29 Mei |
| Kamar 210 | evt_0009, prosa | Ada check-in lain setelahnya; paspor harus dicocokkan dengan tamu semula |
| Kamar 205 | evt_0024, prosa | Sistem dan pengamatan staf bertentangan; tidak disimpulkan tamu sudah keluar |
| Brankas 208 | prosa (Mandarin) | "明天一早" bisa berarti 28 atau 29 Mei; tetap terbuka karena tidak ada kabar |
| Kamar 220 | evt_0017 | Refund dan invoice tidak tercatat selesai |
| Wastafel 226 | evt_0023 | Biaya SGD 500 baru usulan |
| Kamar 230 | evt_0025 | Status `resolved`, tetapi manajer perlu tahu: jangan tagih deposit |
| Parsel 117 | evt_0022 | Status `resolved`, padahal parsel masih dititipkan |
| Catatan tamu 214 | evt_0026 | Berisi perintah untuk alat ini; tidak diikuti |

### Hasil yang diharapkan

Daftar ini diperiksa oleh `test/handover.test.ts`.

**Pagi 29 Mei**

- `act`: paspor 204, paspor 207/210/211, kamar 205, brankas 208, checkout 220.
- `pending`: AC 112, nama 309, deposit 309, sengketa 312, sarapan, tamu 301.
- `fyi`: bocor 215 selesai, wifi, mesin kopi.

**Pagi 30 Mei**

- `act`: paspor 204/207/210/211, deposit 309, kamar 205, brankas 208, checkout 220.
- `pending`: AC 112, nama 309, sengketa 312, sarapan, tamu 301, catatan tamu 214, wastafel 226, parsel 117.
- `fyi`: deposit 230, check-in 108, kebisingan 305, wifi, mesin kopi, bocor 215 (`resolved_earlier`).

Pembagian prioritas ini adalah penilaian pembuat aplikasi, bukan jawaban resmi dari Vouch.

## 5. Pengujian

- **Data contoh:** kedua daftar di atas, kutipan yang cocok dengan sumber, dan hasil yang sama saat diulang.
- **Waktu dan state:** cutoff tepat 07:00, zona waktu lain, data tidak urut, dan masalah yang dibuka kembali.
- **Log baru:** satu malam dari hotel lain, beberapa bahasa, dan catatan yang tidak dikenali.
- **Kegagalan:** input tidak valid, input kosong, dan error di dalam server.
- **Keamanan tampilan:** HTML di dalam log tampil sebagai teks biasa.

## 6. Sengaja tidak dibuat

Database, login, terjemahan, penjadwalan tiap malam, pengiriman email, dan tombol untuk menandai item selesai. Batasan lengkapnya ada di `DECISIONS.md`.
