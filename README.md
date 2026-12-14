# Bucket Sealtape Kenari

Aplikasi lapangan untuk mendaftarkan toko, mencatat pemberian bucket sealtape (dengan foto bukti), dan memantau dashboard.
Halaman di-host di GitHub Pages. Data dan foto disimpan di Supabase (project bucket-sealtape-kenari).

## Pemakaian
- Tim lapangan cukup membuka link aplikasi. Tidak perlu login.
- Mode admin (ubah harga per bucket, hapus data): buka link dengan `#admin` di belakangnya, lalu masukkan PIN admin. Mode admin hanya aktif di perangkat itu.

## PIN admin
Atur sekali di Supabase > SQL Editor (minimal 8 karakter):
`delete from private.admin; insert into private.admin (pin) values ('PIN-ANDA');`

## Catatan keamanan
- Siapa pun yang punya link bisa melihat dan menambah data. Jangan sebar link di luar tim.
- Data tidak bisa diubah atau dihapus tanpa PIN admin.
- Jangan pernah menaruh *service_role key* atau *secret key* di `config.js`.
