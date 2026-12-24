# YAPIKA FM 107.8 — Web App Profesional

## Isi proyek
- `index.html` — halaman pengunjung. Tidak memiliki kontrol pemutaran.
- `admin.html` — dashboard operator: autentikasi, dashboard, playlist, kontrol siaran, WhatsApp, pengaturan, dan backup.
- `config.js` — URL backend bersama untuk seluruh browser/perangkat.
- `Code.gs` — backend Google Apps Script dan Google Sheets.
- `manifest.json` dan folder `favicon/` — ikon tab/browser, ikon perangkat, serta metadata aplikasi.
- `PROMPT-FINAL.md` — brief proyek lengkap.

## Metadata, favicon, dan SEO
- Halaman pengunjung memiliki title dan description berbahasa Indonesia, metadata Open Graph/Twitter, serta structured data `RadioStation`.
- `admin.html` diberi `noindex,nofollow` agar tidak muncul di hasil pencarian. Ini lapisan tambahan, bukan kontrol akses; autentikasi backend tetap wajib.
- Saat mengunggah, sertakan folder `favicon/` dan `manifest.json` bersama file HTML agar semua ikon tetap ditemukan.
- Setelah domain produksi ditetapkan, tambahkan `canonical`, `og:url`, dan `og:image` absolut yang memakai URL publik final. Nilai tersebut tidak disetel ke URL lokal/placeholder agar crawler tidak mengindeks alamat yang salah.

## Jalankan cepat
1. Buka `index.html` untuk melihat halaman pengunjung.
2. Buka `admin.html` untuk panel admin.
3. Tanpa backend, aplikasi menggunakan localStorage browser sebagai fallback demo. Data tersebut tidak sinkron antar perangkat.
4. Untuk produksi, ikuti langkah Google Apps Script di bawah.

## Deployment Google Apps Script
1. Buat Google Spreadsheet baru.
2. Buka **Extensions > Apps Script**.
3. Tempel seluruh isi `Code.gs`.
4. Buka **Project Settings > Script properties**, tambahkan:
   - `SPREADSHEET_ID`: ID dari URL spreadsheet.
   - `ADMIN_PIN`: PIN operator yang kuat dan tidak dibagikan ke JavaScript.
5. Jalankan fungsi `doGet` sekali untuk membuat sheet awal, atau buka endpoint setelah deployment.
6. Deploy **New deployment > Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
7. Salin URL yang berakhiran `/exec`.
8. Isi URL `/exec` di `config.js`:
   ```js
   window.YAPIKA_CONFIG = {
     apiUrl: "https://script.google.com/macros/s/DEPLOYMENT_ID/exec",
   };
   ```
9. Unggah ulang `config.js`, `index.html`, dan `admin.html` ke hosting yang sama.
10. Buka `admin.html`, uji koneksi, lalu login menggunakan `ADMIN_PIN`.
11. Jika sudah memiliki deployment sebelumnya, pilih **Deploy > Manage deployments > Edit**, pilih versi baru, lalu deploy ulang.

URL endpoint yang disimpan dari panel admin hanya berlaku di localStorage browser operator, tidak otomatis tersedia di browser pengunjung. `config.js` adalah konfigurasi publik yang dibaca semua perangkat. URL endpoint bukan rahasia; token admin tetap divalidasi server-side.

## Struktur Spreadsheet
| Sheet | Kolom |
|---|---|
| Settings | key, value, updated_at, updated_by |
| Tracks | track_id, title, category, source_type, audio_url, duration, sort_order, is_active, created_at, updated_at |
| Visitors | visit_id, visitor_name, session_id, visited_at, user_agent_ringkas |
| Presence | session_id, visitor_name, last_seen, user_agent_ringkas |
| Messages | message_id, message_text, created_at, published_at, status, created_by |
| Playback | command_id, action, track_id, volume, created_at, created_by, status |
| AdminLog | timestamp, admin_id, action, details |

- Gunakan ID unik UUID untuk setiap entitas.
- Tanggal disimpan sebagai objek Date pada sheet dan diidentifikasi sebagai waktu server WIB/UTC.
- Semua ID dan teks dibatasi panjangnya sebelum ditulis.
- `Tracks.track_id` dan `Visitors.session_id` adalah kunci logis aplikasi.
- `Presence` menyimpan heartbeat per session. Sesi dihitung aktif selama heartbeat terakhir kurang dari 90 detik.
- Kunjungan dengan session ID yang sama tidak ditulis berulang dalam interval 10 detik.
- Perubahan playlist menulis ulang sheet Tracks agar urutan dan penghapusan konsisten.
- Playback dan pesan hanya ditulis saat nilainya berubah.
- Terapkan retensi log berkala, misalnya hapus AdminLog > 90 hari dan Playback > 30 hari.

## Audio lintas perangkat
Playlist hanya menerima URL audio publik **HTTPS**; input file dari komputer admin sudah dihapus. Gunakan CDN, object storage, atau hosting publik, contohnya Cloudflare R2 + domain publik, Backblaze, Amazon S3, atau hosting audio berizin. Uji URL langsung di browser sebelum ditambahkan.

Panel admin menyediakan **Tes & Cek URL** untuk memeriksa metadata audio dan durasi sebelum track disimpan; host perlu mengizinkan CORS untuk pemeriksaan/preview admin.
Untuk menambahkan beberapa track sekaligus, unduh template CSV dari panel admin, isi satu URL HTTPS langsung per baris, lalu impor file CSV/TXT. Nama track dan durasi dibuat otomatis dari URL/audio.

Google Drive tidak direkomendasikan sebagai sumber streaming langsung.
Timer audio menunjukkan progress dan waktu tersisa jika sumber menyediakan durasi metadata. Perintah siaran menyimpan `started_at` dan `current_position` agar pemutar pengunjung mengejar posisi aktual saat polling. Visualizer menganalisis frekuensi jika host mengizinkan CORS; jika tidak, audio tetap dimainkan normal dan visualizer memakai animasi sinkron playback.
Pemutar tidak mengulang track terakhir secara otomatis dan tidak mencoba ulang track yang sudah selesai atau gagal dimuat.

## Autentikasi
Autentikasi login divalidasi oleh Apps Script. Sesi admin menggunakan token acak 24 jam yang disimpan sebagai Script Property. Menyembunyikan halaman atau menyimpan PIN di HTML bukan pengaman produksi. Batasi PIN, jangan membagikannya, dan gunakan akun Google pemilik script yang aman.

## WhatsApp
Tombol **Buka WhatsApp** hanya membuka `wa.me` dengan pesan yang sudah diencode. Pengiriman dilakukan manual oleh operator. Pesan salam disimpan bersama nama pengirim, tidak menyimpan nomor pada rekam pesan. Pengunjung dapat membuka arsip salam dan menghubungi nomor WhatsApp yang disetel admin. Admin dapat menghapus seluruh arsip dengan **Reset riwayat salam**. Pengiriman DM otomatis memerlukan WhatsApp Business Platform/API resmi dan persetujuan penggunaan.

## Sinkronisasi dan statistik
- Pembaca polling endpoint setiap 5 detik secara default.
- Interval dapat diubah 3–60 detik pada pengaturan admin.
- `total kunjungan` adalah jumlah submit nama yang tercatat.
- `pengunjung unik` dihitung dari session ID anonim yang berbeda.
- `pendengar aktif` adalah session yang mengirim heartbeat dalam 90 detik terakhir; penghitungannya dapat terlambat hingga interval heartbeat.
- Backend membaca daftar track, perintah playback terbaru, pesan published terbaru, dan statistik visitor.
- Google Sheets cocok untuk skala kecil/menengah; kuota Apps Script dan latensi sheet dapat menjadi batas. Jika trafik meningkat, migrasikan ke Supabase/Firebase/PostgreSQL dengan Realtime atau WebSocket.

## Skenario uji
1. Konfigurasikan URL Apps Script di `config.js`, kemudian pastikan halaman pengunjung membaca status/playlist.
2. Tes URL HTTPS publik sampai metadata/durasinya terbaca, tambahkan track, edit, cari/filter, ubah urutan dengan drag-and-drop atau tombol, lalu refresh kedua halaman.
3. Pilih track, tekan Putar; halaman pengunjung menerima perintah dalam interval polling.
4. Pengunjung pertama membuka halaman, memasukkan nama, dan submit tercatat sekali per sesi.
5. Admin menulis nama dan salam, membuka WhatsApp untuk mengirim manual, kemudian mempublikasikan; pop-up tampil sekali, dan riwayat tersedia melalui tombol **Salam-salam**.
6. Admin menekan Jeda dan Hentikan; status serta audio pengunjung mengikuti perintah.
7. Admin menekan **Reset riwayat salam**; arsip di backend dan pengunjung akan kosong.
8. Putuskan endpoint atau ubah URL menjadi salah; status koneksi/backend menjadi tidak terhubung dan fallback lokal tetap tampil.

## Batasan browser
Browser dapat memblokir pemutaran audio sebelum pengguna berinteraksi. Halaman pengunjung menyediakan fallback “sentuh halaman sekali” dan tidak menampilkan kontrol playback permanen. Ini bukan kegagalan backend.

## Pembaruan: siaran sinkron dan putar ulang
- Halaman pengunjung tidak menampilkan playlist. Pendengar masuk di lagu dan posisi yang sedang mengudara (`radio.js`), di perangkat mana pun.
- Panel admin > Kontrol siaran > **Ulangi playlist terus-menerus** (aktif secara bawaan). Perlu **Lanjut otomatis** aktif.
- Jadwal dihitung dari durasi track. Track tanpa durasi dianggap 180 detik, jadi simpan ulang track tersebut lewat panel admin.
- Visualizer kini berupa animasi, tidak lagi menganalisis frekuensi audio.
- Wajib: tempel ulang `Code.gs`, deploy versi baru, lalu unggah semua file termasuk `radio.js`.
