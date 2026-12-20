# AMC Mail (Al Muthi Creative)

Layanan kotak masuk email multi-domain, generator autentikasi 2 faktor (2FA TOTP), dan Microsoft / Outlook Inbox Reader milik Al Muthi Creative berbasis Cloudflare Workers, Cloudflare Email Routing, dan Cloudflare D1.

## Fitur utama

- **Kotak Masuk Terpadu (`/`)**: Seluruh email masuk dan kode verifikasi OTP ditampilkan utuh dalam 1 kotak masuk tanpa tab terpisah dan tanpa hitungan mundur. Pada layar desktop, panel baca otomatis membuka pesan terbaru secara penuh tanpa ruang kosong.
- **Generator Kode 2FA TOTP (`/2fa`)**: Menghasilkan kode 2FA 6 digit standar RFC 6238 langsung di browser dari setup key Base32 atau tautan `otpauth://`, mendukung penyimpanan kunci lokal di perangkat, serta pembuatan tautan privat berbatas waktu (`/2fa?share=...`) yang hanya menampilkan kode 6 digit tanpa memperlihatkan setup key.
- **Microsoft / Outlook Inbox Reader (`/mail-reader`)**: Membuka kotak masuk Outlook, Hotmail, dan Microsoft 365 menggunakan Refresh Token & Client ID (`email|sandi|refresh_token|client_id` atau `email:sandi:refresh_token:client_id`) tanpa login interaktif dan tanpa menyimpan kredensial di server, lengkap dengan penggabungan otomatis folder Inbox + Junk Email (Spam) dan salin OTP satu klik.
- **Pembuatan alamat email AMC khusus Admin**: Hanya Admin (login PIN lewat ikon gembok di kanan atas) yang dapat membuat, mengaktifkan, menonaktifkan, atau menghapus alamat email pada domain AMC. Pengunjung publik membaca pesan dalam mode baca-saja.
- **Kirim & Balas Email Keluar (Khusus Admin)**: Admin dapat mengirim email langsung dari alamat email terdaftar maupun username bebas pada domain aktif AMC (lengkap dengan CC, BCC, Reply-To, teks biasa/HTML + pratinjau, lampiran hingga 5 MB, tombol **Balas** satu klik dengan threading `In-Reply-To`/`References`, dan **Riwayat Terkirim**). Mendukung 4 provider:
  1. **Cloudflare Email Service** (`[[send_email]]` native binding `EMAIL` — tanpa API Key; onboard domain di `Cloudflare Dashboard > Compute > Email Service > Email Sending > Onboard Domain`).
  2. **Brevo API** (Gratis 300 email/hari ke semua email & banyak domain kustom — isi API Key di **Pengaturan > Konfigurasi Pengiriman Email** atau Secret `BREVO_API_KEY`).
  3. **Resend API** (Gratis 3.000 email/bulan hingga 3 domain — isi API Key di **Pengaturan** atau Secret `RESEND_API_KEY`).
  4. **SMTP Kustom** (SMTPS Port 465 / STARTTLS Port 587 via `cloudflare:sockets` — mendukung Cloudflare SMTP `smtp.mx.cloudflare.net:465`, Brevo SMTP, Zoho, Mailgun, dll.).
- **Workspace Admin terpadu**: Buat & Kelola Email (tunggal/massal, tombol Kirim langsung, dan salin link inbox), Kirim Email & Riwayat Terkirim, Semua Pesan (Catch-All terpadu + tombol Balas), Kelola Domain, dan Pengaturan Pengiriman & Retensi.

## Produksi

https://mail.amc.web.id memakai Worker `mail-amc`. Jalankan `npm run deploy` untuk mempertahankan variabel produksi dan binding D1 `amcmail-db`.

## Struktur folder siap deploy

```text
amcmail/
├── DESIGN.md
├── README.md
├── package.json
├── wrangler.toml
├── .gitignore
├── migrations/
│   ├── 0001_init.sql
│   ├── 0002_mailboxes.sql
│   ├── 0003_totp_shares.sql
│   └── 0004_sent_emails.sql
├── src/
│   ├── worker.js
│   ├── email-parser.js
│   ├── email-sender.js
│   ├── db.js
│   ├── auth.js
│   ├── totp.js
│   ├── ms-mail.js
│   └── simulator.js
└── public/
    ├── index.html
    ├── manifest.json
    ├── assets/amc-logo.png
    ├── css/style.css
    └── js/app.js
```

## Catatan migrasi D1 otomatis

Tabel `mailboxes`, `totp_shares`, dan `sent_emails` otomatis dibuat oleh Worker (`CREATE TABLE IF NOT EXISTS`) pada permintaan pertama, sehingga deploy ke database D1 produksi yang sudah berjalan tidak memerlukan langkah SQL manual.

