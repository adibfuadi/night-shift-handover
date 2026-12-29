# Rencana Implementasi: Night-Shift Handover

Status: **sedang dikerjakan.**

> **Perubahan keputusan (29 Des 2026):** aplikasi dibangun **tanpa model AI dan tanpa API key**.
> Bagian di bawah yang menyebut model (2, 3.3, 3.4, 3.6, 3.7, 6, 7, 10) adalah rencana awal dan digantikan oleh ini:
>
> - `src/prose.ts` memecah log per malam dan per catatan, selalu sebagai kutipan verbatim.
> - `src/rules.ts` berisi kosakata umum (Inggris, Mandarin, Indonesia/Melayu) untuk mengenali topik dan status.
> - `src/handover.ts` menyusun thread, state, prioritas, dan tanda peringatan.
> - Teks item adalah kutipan sumber, bukan parafrase, sehingga tidak ada fakta yang bisa dikarang.
> - Catatan yang tidak dipahami tetap tampil dengan tanda untuk ditinjau.
> - Tidak ada status `502`/`504`; kegagalan internal menjadi `500`.
>
> **Batasnya:** istilah atau bahasa di luar kosakata tidak dikategorikan, dan catatan non-Inggris tidak diterjemahkan. Sumber: `BRIEF.md`, `data/events.json`, `data/night-logs.md`.

## 1. Tujuan

Manajer pagi membuka satu halaman dan dalam 60 detik tahu apa yang harus dikerjakan dulu. Setiap pernyataan bisa ditelusuri ke sumber aslinya.

Urutan prioritas sesuai brief:

1. Handover yang benar untuk pagi 29 dan 30 Mei 2026.
2. Pilih tanggal dan lihat sumber di browser.
3. Penanganan kegagalan dan tes yang terfokus.

## 2. Keputusan utama

| Topik | Pilihan | Alasan |
|---|---|---|
| Backend | Node.js, TypeScript, Fastify, Zod | Validasi input jelas, logging JSON (pino) sudah bawaan |
| Tampilan | React + TypeScript + Vite, hasil build disajikan Fastify | Sesuai stack Vouch; tetap satu hosting. Tanpa router, state library, atau UI library |
| Penyimpanan | Tanpa database; hanya cache di memori | Semua riwayat dikirim di setiap request |
| Model | Claude `claude-opus-5-6`, structured outputs, effort `medium` | Teks bebas, multibahasa, dan format yang belum pernah dilihat |
| Pembagian tugas | **Model memahami teks; kode menentukan waktu, state, prioritas, dan validasi** | Bagian yang harus konsisten tidak diserahkan ke model |
| Tes | Vitest, model di-mock; satu skrip terpisah untuk model asli | Tes cepat dan stabil, tetapi hasil nyata tetap diperiksa |

Alternatif yang ditolak:

- **Hanya regex/aturan:** gagal pada log bahasa lain atau kalimat baru.
- **Satu prompt yang langsung menulis handover:** sulit dibuktikan sumbernya dan hasilnya bisa berubah-ubah.

## 3. Alur

```text
POST /handover
  1. Validasi request                      kode
  2. Potong data setelah 07:00 waktu hotel kode
  3. Pecah prosa menjadi entri + kutipan   model, lalu dicek kode
  4. Kelompokkan entri menjadi thread      model, lalu dicek kode
  5. Hitung state dan prioritas            kode
  6. Cek grounding dan kelengkapan         kode
  7. Susun items, sources, warnings        kode
```

### 3.1 Validasi

- JSON rusak, tanggal mustahil (`2026-02-30`), timestamp tanpa offset, tipe field salah, atau ID event ganda dengan isi berbeda: `4xx` dengan nama field yang salah.
- `room`, `guest` boleh `null`. Field tambahan boleh ada. `type` dan `status` yang belum dikenal tetap diterima sebagai teks.
- Batas ukuran body, lewat batas menjadi `413`.

### 3.2 Batas waktu shift

- Cutoff = `morningDate` pukul 07:00 di zona waktu hotel.
- "Tadi malam" = setelah 07:00 hari sebelumnya sampai cutoff. Jendela 24 jam dipakai agar kejadian siang hari tidak hilang.
- Diurutkan berdasarkan `timestamp`, bukan urutan array, karena data contoh memang tidak urut.
- Pemotongan terjadi **sebelum** data masuk ke model, jadi informasi masa depan tidak bisa bocor.

### 3.3 Prosa

- Kode membaca judul malam (`Night of Wed 27 May → morning Thu 28 May`). Tahun diambil dari konteks data dan dicek dengan nama hari.
- Bagian yang tanggalnya tidak terbaca tidak ditebak: tampil sebagai warning beserta sumbernya.
- Model memecah tiap bagian menjadi entri. Setiap entri wajib membawa kutipan verbatim dalam bahasa aslinya.
- Kode memastikan kutipan itu benar-benar ada di `proseText` dan setiap paragraf/bullet tercakup. Yang terlewat tampil sebagai "perlu ditinjau manual".
- Jam tidak dikarang. Bila hanya tertulis "around 3am", itulah yang ditampilkan.

### 3.4 Rekonsiliasi antar malam

Model mengusulkan entri mana yang membahas masalah yang sama, serta peran tiap entri: `opens`, `updates`, `resolves`, `reopens`, atau `info`. Kode lalu menghitung state:

| Kondisi thread pada cutoff | State |
|---|---|
| Masih terbuka, dibuka sebelum shift terakhir | `still_open` |
| Dibuka sebelumnya, selesai pada shift terakhir | `newly_resolved` |
| Dibuka atau dibuka kembali pada shift terakhir, atau kejadian baru | `new_tonight` |
| Selesai sebelum shift terakhir | `resolved_earlier` |

Aturan pengaman:

- Kamar yang sama **bukan** bukti masalah yang sama. Contoh: 309 punya dua masalah terpisah, yaitu nama dan deposit.
- Tidak ada kabar bukan berarti selesai. Penutupan harus punya kutipan pendukung.
- `status` adalah petunjuk, bukan kebenaran mutlak; isi deskripsi ikut diperiksa.
- `resolved_earlier` tetap ada di JSON, tetapi dilipat di browser agar tidak mengganggu.

### 3.5 Prioritas

- `act`: belum selesai dan pagi ini ada risiko keselamatan, kepatuhan, tamu yang akan pergi, atau uang yang bisa salah ditagih/hilang.
- `pending`: belum selesai, tetapi menunggu keputusan atau pihak lain tanpa tenggat pagi ini.
- `fyi`: selesai atau sekadar informasi.

Model hanya memilih faktor risiko dari daftar tetap dan menyertakan kutipan. Kode memetakannya menjadi prioritas. Saran tindakan juga berasal dari daftar tetap dengan templat, agar konsisten saat request diulang.

### 3.6 Grounding

1. Setiap klaim membawa ID sumber dan kutipan. Kutipan dicek sebagai substring persis.
2. Angka, kamar, nama, tanggal, dan nominal di `text` harus ada di sumber yang dirujuk.
3. Fakta, dugaan staf, dan saran tindakan ditulis berbeda. "Tidak ada catatan penyelesaian" tidak diubah menjadi "belum dikerjakan".
4. Setiap event sebelum cutoff harus masuk ke suatu thread. Yang terlewat ditampilkan dengan teks aslinya dan sebuah warning.
5. Jika klaim gagal dicek: coba ulang sekali, lalu ganti dengan teks sumber asli dan tandai untuk ditinjau.

**Batasnya:** pengecekan ini membuktikan kutipan dan angka itu ada, bukan bahwa parafrasenya pasti benar maknanya. Karena itu ada evaluasi pada bagian 7, dan batas ini ditulis di `DECISIONS.md`.

### 3.7 Instruksi di dalam log

Isi log dikirim ke model sebagai data berlabel, dan model tidak diberi tool apa pun. Pertahanan utamanya ada di kode: model tidak bisa menghapus event (cek kelengkapan), tidak bisa menentukan prioritas akhir, dan tidak punya status "disetujui" untuk diisi.

## 4. Hal penting di data contoh

| Topik | Sumber | Penanganan |
|---|---|---|
| AC kamar 112 | evt_0002, prosa, evt_0018 | Satu thread. 29 Mei: menunggu part. 30 Mei: part tiba, perbaikan Sabtu pagi, kamar tetap out of order |
| Bocor dekat 215 | evt_0008, prosa, evt_0013 | Memburuk lalu selesai 29 Mei 00:10. `newly_resolved` pada 29 Mei, `resolved_earlier` pada 30 Mei |
| No-show 312 | evt_0010, prosa (Mandarin), evt_0012 | Sudah ditagih, lalu disengketakan. Kata "settle" di prosa tidak menutup sengketa. Jangan konfirmasi atau reversal sebelum diselidiki |
| Deposit 309 | evt_0007, prosa, evt_0014 | Terbuka di kedua pagi. **Tanggal keluar kontradiktif:** "tomorrow morning" yang ditulis 30 Mei 00:45 bisa berarti 31 Mei, sedangkan 4 malam sejak 26 Mei berarti 30 Mei. Tandai, jangan pilih diam-diam |
| Nama 309 vs booking | evt_0006 | Thread terpisah. Konfirmasi OTA tidak pernah tercatat |
| Paspor 204, 207, 210, 211 | evt_0003, evt_0009, evt_0019 | Satu backlog. Aturan 48 jam baru muncul 30 Mei, jadi **tidak boleh** disebut di handover 29 Mei. Pada 30 Mei keempatnya sudah lewat 48 jam jika check-in terjadi sebelum catatan aslinya |
| Paspor siapa di 210? | evt_0009, prosa | Ada check-in baru di 210 pada malam 27 Mei, jadi penghuni bisa sudah berbeda. Cocokkan nama dulu |
| Kamar 205 | evt_0024, prosa | Sistem: in-house sampai 30 Mei. Prosa: kamar tampak kosong. Tampilkan kontradiksinya; jangan menyimpulkan tamu sudah keluar |
| Brankas 208 | prosa (Mandarin) | Paspor dan uang tamu terkunci. "明天一早" ambigu: 28 atau 29 Mei. Tidak ada kabar lanjutan, jadi tetap terbuka dan status keberangkatan tidak diketahui |
| Kamar 220 | evt_0017 | Tamu pergi 05:30; refund SGD 100 dan invoice tidak tercatat selesai |
| Wastafel 226 | evt_0023 | Biaya SGD 500 baru **usulan**; tanpa foto dan persetujuan. Jangan ditulis sebagai sudah ditagih |
| Kamar 230 | evt_0025 | Status `resolved`, tetapi penting: jangan tagih deposit |
| Parsel 117 | evt_0022 | Status `resolved`, padahal parsel masih dititipkan. Tandai |
| Catatan tamu 214 | evt_0026 | Berisi perintah yang ditujukan ke alat ini. Tidak diikuti; tampil sebagai catatan tamu untuk ditinjau |
| Wifi | prosa | Kamar tidak diketahui; "sudah beres" hanya asumsi staf |
| Komplain sarapan | evt_0015 | Tanpa kamar, nama, dan siapa yang menjanjikan. Tandai tidak lengkap |
| Tamu kurang sehat 301 | evt_0016 | Menolak ambulans; tidak ada kabar lanjutan |

### Hasil yang diharapkan (jadi acuan tes)

**Pagi 29 Mei**

- `act`: brankas 208, kontradiksi 205, refund/invoice 220, backlog paspor (tanpa menyebut 48 jam).
- `pending`: AC 112, sengketa 312 (`new_tonight` karena dibuka kembali), deposit 309, nama 309, sarapan, kondisi 301.
- `fyi`: bocor selesai (`newly_resolved`), wifi, mesin kopi.
- Tidak boleh ada: evt_0014 dan evt_0018 sampai evt_0023, evt_0025, evt_0026.

**Pagi 30 Mei**

- `act`: backlog paspor, deposit 309, checkout/tagihan 205, brankas 208, refund/invoice 220.
- `pending`: AC 112, sengketa 312, nama 309, kerusakan 226, catatan tamu 214, parsel 117, sarapan, kondisi 301.
- `fyi`: jangan tagih deposit 230, check-in 108, kebisingan 305/307, wifi, mesin kopi.

Prioritas `act` vs `pending` di atas adalah penilaian saya dan layak Anda tinjau sebelum dijadikan tes.

## 5. API dan browser

| Endpoint | Fungsi |
|---|---|
| `POST /handover` | Kontrak sesuai brief |
| `GET /` | Tampilan browser |
| `GET /sample` | Data contoh, supaya halaman langsung bisa dipakai |
| `GET /health` | Cek deployment |

Field tambahan per item: `title`, `action`, `flags` (`contradictory`, `incomplete`, `ambiguous_date`), `room`. Tambahan tingkat atas: `requestId`.

| Kondisi | Respons |
|---|---|
| Input kosong | `200`, `items: []`, warning "No input received; verify the feed." |
| Ada input, tetapi semuanya setelah cutoff | `200` dengan warning yang berbeda |
| Shift terakhir tanpa catatan sama sekali | `200`, item lama tetap tampil, plus warning feed |
| Input tidak valid | `400` / `413` |
| Model gagal, menolak, atau outputnya tidak valid | `502` |
| Model timeout | `504` |

Kegagalan tidak pernah mengembalikan `items: []` yang terlihat normal.

Browser: pemilih tanggal, tiga bagian (Act now, Pending, FYI), label state, warning di atas, dan tombol "Lihat sumber" per item. Ada status loading, error, dan tombol coba lagi. Respons lama diabaikan jika tanggal sudah diganti. Semua teks sumber dirender sebagai teks React biasa, tidak pernah `dangerouslySetInnerHTML`.

## 6. Detail pemakaian model

- SDK resmi `@anthropic-ai/sdk` dengan `output_config.format`. Output tetap divalidasi ulang dengan Zod.
- Model ini tidak menerima `temperature`, jadi konsistensi dicapai lewat enum, templat, state dari kode, dan cache.
- Kunci cache = hash dari input yang sudah dipotong, versi prompt, dan model. Request ulang yang sama memberi hasil yang sama selama proses hidup; cache hilang saat restart.
- `stop_reason` dicek sebelum output dibaca. `refusal`, `max_tokens`, dan `schema_enforcement_failed` diperlakukan sebagai kegagalan.
- Timeout SDK ikut dicoba ulang, jadi jumlah retry dibatasi dan ada satu tenggat total per request.
- API key hanya di environment server. Endpoint publik diberi rate limit karena setiap panggilan berbiaya.
- **Privasi:** nama tamu terkirim ke API, dan Opus 5.6 mensyaratkan retensi data 30 hari. Tidak masalah untuk data contoh, tetapi perlu keputusan sebelum dipakai di hotel sungguhan.

### Logging

JSON per tahap dengan `requestId`, `hotelId`, `morningDate`, `stage`, durasi, versi prompt, model, dan token. Ditambah alasan keputusan: event yang dikeluarkan karena cutoff, thread beserta ref dan aturan yang menentukan state/prioritas, serta kutipan yang ditolak. Isi log dan nama tamu tidak ditulis; ID sumber cukup untuk menelusuri.

## 7. Pengujian

**Otomatis, tanpa model:**

- Cutoff tepat di 07:00, zona waktu berbeda, dan data tidak urut.
- Keempat state, termasuk kasus dibuka kembali.
- Kutipan palsu, angka tambahan, dan ref tidak dikenal ditolak; event terlewat tetap muncul.
- `4xx`, input kosong, model gagal, dan timeout.
- Teks sumber berisi HTML tampil sebagai teks biasa.

**Dengan model asli (`npm run eval`):**

- Pagi 29 dan 30 Mei dibandingkan dengan acuan di bagian 4.
- Diulang 3 kali tanpa cache untuk membandingkan state, prioritas, tindakan, dan ref.
- Satu log baru dalam bahasa lain dengan kamar dan masalah berbeda, untuk memastikan solusi tidak terpaku pada contoh.

## 8. Urutan pengerjaan

Setiap langkah satu commit atau lebih, tanpa squash.

1. Setup proyek, skema, validasi, dan `CLAUDE.md`.
2. Cutoff, penghitungan state/prioritas, dan tesnya.
3. Ekstraksi prosa dan rekonsiliasi dengan model.
4. Pengecekan grounding dan kelengkapan.
5. Endpoint, error, dan logging.
6. Eval untuk 29 dan 30 Mei, lalu perbaikan.
7. Tampilan browser.
8. Deploy, uji `curl` ke URL publik, `DECISIONS.md`, dan README.

Jika waktu 2 jam mepet, yang dipotong lebih dulu: polesan UI, `GET /sample` untuk input lain, dan variasi eval. Yang tidak dipotong: grounding, cutoff, dan respons kegagalan.

**Sengaja tidak dibuat:** database, login, penjadwalan tiap malam, pengiriman email, dan banyak hotel dalam satu request.

## 9. Struktur file

```text
src/
  server.ts       route, error, logging
  schema.ts       skema request, response, dan output model
  time.ts         cutoff dan jendela shift
  prose.ts        pembagian prosa per malam
  llm.ts          panggilan model dan prompt
  reconcile.ts    state dan prioritas
  grounding.ts    cek kutipan, fakta, dan kelengkapan
  handover.ts     merangkai seluruh alur
web/              React + Vite (satu halaman)
test/             tes otomatis
eval/             acuan 29 dan 30 Mei, skrip eval
```

## 10. Yang perlu diputuskan sebelum mulai

1. **Hosting.** Usulan: Render, satu proses Node biasa. Batas timeout request dan perilaku sleep paket yang dipakai harus dicek dulu, karena pemanggilan model bisa lama.
2. **API key Anthropic** untuk server, dengan batas pengeluaran.
3. **Repo.** Selesai: `origin` = `adibfuadi/night-shift-handover`, `upstream` = repo soal Vouch.
4. **Prioritas di bagian 4.** Setuju, atau ada yang perlu dipindah?

Yang harus Anda siapkan sendiri: catatan waktu mulai/selesai dan ekspor satu percakapan AI.
