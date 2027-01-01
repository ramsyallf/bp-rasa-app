# RASA — Order-to-Procurement Intelligence

*From Every Order to Smarter Purchasing.*

Prototipe web MVP **RASA** (`Next.js 16 + TypeScript + Tailwind CSS v4 + shadcn/ui`) yang mendemonstrasikan alur operasional usaha katering dari **Pesanan → Resep/BOM → Cek Stok Fisik & Reserved → Net Procurement → Evaluasi Supplier → Draft PO → Persetujuan Manusia**.

## Fitur Utama MVP
1. **Dashboard Operasional (`/`)** — 4 KPI live, jadwal produksi terdekat, peringatan operasional, aktivitas terbaru, dan panel insight AI on-demand.
2. **Pesanan Katering (`/orders`)** — CRUD pesanan multi-menu, *auto-reserve* stok FIFO saat status `Confirmed`, dan **Order Intelligence Extractor** (ekstrak teks WhatsApp ke draft pesanan dengan penanda ambiguitas).
3. **Menu & Resep / BOM (`/recipes`)** — Komposisi bahan baku makanan (tanpa kemasan), validasi konversi satuan eksplisit (`g↔kg`, `ml↔L`), kalkulator simulasi porsi, dan riwayat revisi resep.
4. **Persediaan Bahan (`/inventory`)** — Pemisahan **Stok Fisik**, **Dialokasikan (Reserved)**, dan **Stok Usable**, riwayat mutasi, alokasi per pesanan, dan catatan *waste/expiry*.
5. **Intelijen Pengadaan (`/procurement`)** — Perhitungan *net requirement* deterministik, drawer transparansi jejak hitung, perbandingan supplier (harga, *lead time*, MOQ, peringatan harga usang `>30` hari), dan pembuatan Draft PO massal anti-duplikasi.
6. **Purchase Order & Approval (`/purchase-orders`)** — RBAC (`Owner / Manager` vs `Operational Staff`), *re-approval* jika PO `Approved` diubah, penerimaan barang parsial/penuh otomatis menambah stok, *Audit History*, salin format WhatsApp, dan cetak/simpan PDF.
7. **Manajemen Supplier (`/suppliers`)** — Master pemasok, catatan performa, dan katalog harga/lead time/MOQ per bahan.

## Menjalankan Secara Lokal

```bash
git clone https://github.com/ramsyallf/bp-rasa-app.git
cd bp-rasa-app
npm install
npm run dev
```

Buka `http://localhost:3000`. Seluruh data operasional demo disimpan di `localStorage` browser (dengan tombol **Reset Demo** di header).

## Integrasi AI OpenRouter Gratis (`google/gemma-4-26b-a4b-it:free`)

1. Buat API key gratis di https://openrouter.ai/keys (tanpa kartu kredit).
2. Buka file `.env.local` (sudah dibuat dan diabaikan oleh Git) dan isi:
   ```env
   OPENROUTER_API_KEY=sk-or-v1-...
   OPENROUTER_MODEL=google/gemma-4-26b-a4b-it:free
   OPENROUTER_FALLBACK_MODEL=openrouter/free
   ```
3. Restart `npm run dev`.

### Mekanisme Penghematan Kuota (50 req/hari Akun Free)
- **0 request otomatis** saat halaman dibuka atau di-refresh. OpenRouter **hanya dipanggil** saat Anda menekan tombol:
  - *Jalankan Ekstraksi Draft* di `/orders`
  - *Analisis dengan AI* di drawer `/procurement`
  - *Perbarui Analisis AI* di `/` (Dashboard)
- **Double Caching** (client `sessionStorage` + server memory 30 menit) mencegah pemakaian kuota berulang untuk input yang sama.
- **Fallback 3 Lapis**: `google/gemma-4-26b-a4b-it:free` → `openrouter/free` (hanya saat error 404/5xx, *bukan* pada 429) → `SimulatedRuleAiAdapter` lokal dengan badge transparan di UI.
- **Perhitungan Tetap Deterministik**: Seluruh kalkulasi resep, stok, *net requirement*, dan total PO dihitung oleh mesin kode di `src/lib/engine/calculations.ts`, bukan oleh LLM.
- **Privasi Data**: Nomor telepon pelanggan tidak dikirim ke endpoint OpenRouter.

## Deploy ke Vercel (Gratis / Hobby Plan)

1. Push folder proyek ke GitHub (`https://github.com/ramsyallf/bp-rasa-app.git`).
2. Di Vercel, klik **Add New Project** → pilih repository `bp-rasa-app`.
3. Pada **Root Directory**, biarkan default (`.`).
4. Pada **Environment Variables**, tambahkan:
   - `OPENROUTER_API_KEY` = key OpenRouter Anda
   - `OPENROUTER_MODEL` = `google/gemma-4-26b-a4b-it:free`
   - `OPENROUTER_FALLBACK_MODEL` = `z-ai/glm-5.3:free,openrouter/free`
   - `OPENROUTER_SITE_URL` = URL Vercel Anda (mis. `https://rasa-mvp.vercel.app`) — *opsional, otomatis mendeteksi `VERCEL_URL`*
   - `OPENROUTER_APP_NAME` = `RASA Operational Intelligence`
5. Klik **Deploy**.

## Skrip Verifikasi

```bash
npm run test       # Vitest unit tests (engine deterministik + OpenRouter helper)
npm run typecheck  # TypeScript check
npm run lint       # ESLint
npm run build      # Production build
```
