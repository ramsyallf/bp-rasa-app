'use client';

import Link from 'next/link';
import { CheckCircle2, ChevronUp, Circle, Compass, X } from 'lucide-react';
import { useRasaStore } from '@/store/rasaStore';
import type { WalkthroughStepId } from '@/types/rasa';
import { cn } from '@/lib/utils';

const STEPS: Array<{
  id: WalkthroughStepId;
  label: string;
  hint: string;
  href: string;
}> = [
  {
    id: 'confirm_or_extract_order',
    label: '1. Konfirmasi / Ekstrak Pesanan',
    hint: 'Konfirmasi ORD-2027-003 atau ekstrak teks WA',
    href: '/orders',
  },
  {
    id: 'check_inventory_allocation',
    label: '2. Cek Alokasi Stok',
    hint: 'Lihat stok fisik, reserved & usable otomatis',
    href: '/inventory?tab=allocations',
  },
  {
    id: 'review_procurement_plan',
    label: '3. Analisis Pengadaan',
    hint: 'Buka jejak hitung & trade-off supplier',
    href: '/procurement',
  },
  {
    id: 'create_and_approve_po',
    label: '4. Setujui PO (Owner)',
    hint: 'Tinjau & approve PO-2027-001 sebagai Owner',
    href: '/purchase-orders/PO-2027-001',
  },
  {
    id: 'record_goods_received',
    label: '5. Terima Barang',
    hint: 'Catat penerimaan PO-2027-002 agar stok naik',
    href: '/purchase-orders/PO-2027-002',
  },
];

export function WalkthroughBar() {
  const { state, setWalkthroughOpen } = useRasaStore();
  if (!state.walkthroughOpen) return null;

  const doneCount = STEPS.filter((s) => state.walkthroughCompleted[s.id]).length;

  return (
    <div className="no-print mb-5 rounded-xl border border-[#0B5E3B]/20 bg-[#E8F5EC]/75 p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0B5E3B] text-white">
            <Compass className="h-4 w-4" />
          </div>
          <div>
            <p className="font-heading text-sm font-semibold text-[#0B5E3B]">
              Panduan Uji Alur End-to-End RASA ({doneCount}/5 selesai)
            </p>
            <p className="text-xs text-[#334E41]">
              Ikuti 5 langkah berikut untuk menguji keterhubungan Pesanan → Stok → Pengadaan → Persetujuan Manusia.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setWalkthroughOpen(false)}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#0B5E3B] hover:bg-[#0B5E3B]/10"
          aria-label="Sembunyikan panduan"
        >
          <ChevronUp className="h-3.5 w-3.5" />
          <span>Sembunyikan</span>
          <X className="sr-only" />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {STEPS.map((step) => {
          const done = state.walkthroughCompleted[step.id];
          return (
            <Link
              key={step.id}
              href={step.href}
              className={cn(
                'group flex items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors',
                done
                  ? 'border-[#0B5E3B]/30 bg-white text-[#0B5E3B]'
                  : 'border-[#CBDACE] bg-white/85 text-[#1F2937] hover:border-[#0B5E3B] hover:bg-white'
              )}
            >
              {done ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0B5E3B]" />
              ) : (
                <Circle className="mt-0.5 h-4 w-4 shrink-0 text-[#88A092] group-hover:text-[#0B5E3B]" />
              )}
              <div className="min-w-0">
                <p className={cn('text-xs font-semibold leading-tight', done && 'line-through opacity-80')}>
                  {step.label}
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-[#52606D]">{step.hint}</p>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
