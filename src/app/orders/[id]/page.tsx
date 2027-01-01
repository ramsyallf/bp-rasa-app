'use client';

import { use, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChefHat,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useRasaStore } from '@/store/rasaStore';
import { calculateOrderIngredientBreakdown } from '@/lib/engine/calculations';
import { formatDateId, formatDateTimeId, formatQty } from '@/lib/format';
import { OrderStatusBadge } from '@/components/shared/StatusBadges';
import { ConfirmActionDialog } from '@/components/shared/ConfirmActionDialog';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';

export default function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { state, inventorySnapshot, changeOrderStatus } = useRasaStore();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);

  const order = state.orders.find((o) => o.id === id);

  const breakdown = useMemo(() => {
    if (!order) return null;
    return calculateOrderIngredientBreakdown(order, state.menus, state.recipes, state.ingredients);
  }, [order, state.menus, state.recipes, state.ingredients]);

  if (!order || !breakdown) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Pesanan tidak ditemukan"
        description={`Tidak ditemukan pesanan dengan nomor ${id}.`}
        actionLabel="Kembali ke Daftar Pesanan"
        onAction={() => window.history.back()}
      />
    );
  }

  const totalPortions = order.items.reduce((s, i) => s + i.quantity, 0);
  const aggList = Object.values(breakdown.aggregatedByIngredient);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Link href="/orders">
            <Button variant="outline" size="icon-sm" aria-label="Kembali">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-heading text-xl font-bold text-[#1F2937]">{order.id}</h1>
              <OrderStatusBadge status={order.status} />
              {order.source === 'ai_extracted_draft' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F5EC] px-2 py-0.5 text-[11px] font-medium text-[#0B5E3B]">
                  <Sparkles className="h-3 w-3" /> Ekstraksi Simulasi AI
                </span>
              )}
            </div>
            <p className="text-sm text-[#52606D]">{order.customerName}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {order.status === 'draft' && (
            <Button
              size="sm"
              onClick={() => setConfirmOpen(true)}
              className="bg-[#0B5E3B] text-white hover:bg-[#08492E]"
            >
              <CheckCircle2 className="h-4 w-4" />
              Konfirmasi Pesanan
            </Button>
          )}
          {order.status === 'confirmed' && (
            <>
              <Button
                size="sm"
                onClick={() => {
                  changeOrderStatus(order.id, 'in_production');
                  toast.success(`Pesanan ${order.id} dimulai ke tahap produksi.`);
                }}
                className="bg-[#0B5E3B] text-white hover:bg-[#08492E]"
              >
                <ChefHat className="h-4 w-4" />
                Mulai Produksi
              </Button>
              <Link href="/procurement">
                <Button variant="outline" size="sm">
                  Buka Pengadaan
                </Button>
              </Link>
            </>
          )}
          {order.status === 'in_production' && (
            <Button
              size="sm"
              onClick={() => {
                changeOrderStatus(order.id, 'completed');
                toast.success(`Pesanan ${order.id} ditandai selesai.`);
              }}
              className="bg-emerald-600 text-white hover:bg-emerald-700"
            >
              <CheckCircle2 className="h-4 w-4" />
              Tandai Selesai
            </Button>
          )}
          {['draft', 'confirmed'].includes(order.status) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCancelOpen(true)}
              className="border-red-200 text-red-700 hover:bg-red-50"
            >
              <XCircle className="h-4 w-4" />
              Batalkan
            </Button>
          )}
        </div>
      </div>

      {/* Provisional / Exceptions Banner */}
      {order.status === 'draft' && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <strong>Status Draft (Provisional):</strong> Perhitungan kebutuhan bahan di bawah hanya simulasi sementara dan{' '}
          <strong>belum mengalokasikan stok</strong>. Klik <strong>Konfirmasi Pesanan</strong> agar stok otomatis di-reserve dan masuk ke rencana pengadaan.
        </div>
      )}

      {breakdown.exceptions.length > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 space-y-1.5">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 text-red-700" />
            Exception Resep / BOM Ditemukan
          </div>
          <ul className="list-disc pl-5 text-xs space-y-1">
            {breakdown.exceptions.map((ex, i) => (
              <li key={i}>
                {ex.message}{' '}
                {ex.menuId && (
                  <Link href={`/recipes/${ex.menuId}`} className="font-semibold underline text-red-800">
                    Lengkapi Resep
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {order.cancellationReason && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
          <strong>Alasan Pembatalan:</strong> {order.cancellationReason}
        </div>
      )}

      {/* Meta & Items */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="rounded-xl border border-[#DCE6DF] bg-white p-4 space-y-3">
          <h2 className="font-heading text-sm font-semibold text-[#1F2937]">Informasi Pesanan</h2>
          <dl className="space-y-2 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-[#52606D]">Tgl Pesan</dt>
              <dd className="font-medium tabular-nums">{formatDateId(order.orderDate)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#52606D]">Tgl Produksi</dt>
              <dd className="font-semibold text-[#0B5E3B] tabular-nums">{formatDateId(order.productionDate)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#52606D]">Pengiriman</dt>
              <dd className="font-medium tabular-nums">{formatDateTimeId(order.deliveryDateTime)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#52606D]">Total Porsi</dt>
              <dd className="font-bold text-[#1F2937] tabular-nums">{totalPortions} porsi</dd>
            </div>
          </dl>
          <div className="border-t border-[#EDF3EE] pt-3">
            <p className="text-xs font-semibold text-[#1F2937] mb-2">Menu Dipesan</p>
            <div className="space-y-2">
              {order.items.map((it, idx) => {
                const m = state.menus.find((x) => x.id === it.menuId);
                return (
                  <div key={idx} className="flex items-center justify-between rounded-lg bg-[#F8FAF6] px-2.5 py-2 text-xs">
                    <span className="font-medium text-[#1F2937]">{m?.name ?? it.menuId}</span>
                    <span className="font-semibold text-[#0B5E3B] tabular-nums">{it.quantity} porsi</span>
                  </div>
                );
              })}
            </div>
          </div>
          {order.notes && (
            <div className="border-t border-[#EDF3EE] pt-3 text-xs text-[#52606D]">
              <p className="font-semibold text-[#1F2937] mb-1">Catatan</p>
              <p>{order.notes}</p>
            </div>
          )}
        </div>

        {/* Deterministic Ingredient Breakdown */}
        <div className="lg:col-span-2 rounded-xl border border-[#DCE6DF] bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-heading text-sm font-semibold text-[#1F2937]">
                Kebutuhan Bahan Baku (Perhitungan Resep/BOM)
              </h2>
              <p className="text-xs text-[#52606D]">
                {order.status === 'confirmed'
                  ? 'Alokasi otomatis aktif berdasarkan urutan tanggal produksi (FIFO).'
                  : 'Pratinjau kebutuhan berdasarkan komposisi resep saat ini.'}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-[#DCE6DF]">
            <table className="w-full min-w-[540px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#DCE6DF] bg-[#F4F8F5] text-[#52606D]">
                  <th className="px-3 py-2.5 text-left font-semibold">Bahan</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Dibutuhkan</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Stok Fisik</th>
                  {order.status === 'confirmed' ? (
                    <>
                      <th className="px-3 py-2.5 text-right font-semibold">Teralokasi</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Kekurangan</th>
                    </>
                  ) : (
                    <th className="px-3 py-2.5 text-right font-semibold">Stok Usable</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF3EE]">
                {aggList.map((agg) => {
                  const snap = inventorySnapshot.byIngredientId[agg.ingredientId];
                  const res = snap?.reservations.find((r) => r.orderId === order.id);
                  return (
                    <tr key={agg.ingredientId}>
                      <td className="px-3 py-2.5 font-medium text-[#1F2937]">
                        {snap?.ingredient.name ?? agg.ingredientId}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                        {formatQty(agg.totalQty, agg.baseUnit)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-[#52606D]">
                        {snap ? formatQty(snap.physicalStock, agg.baseUnit) : '—'}
                      </td>
                      {order.status === 'confirmed' ? (
                        <>
                          <td className="px-3 py-2.5 text-right font-semibold text-[#0B5E3B] tabular-nums">
                            {res ? formatQty(res.allocatedQty, agg.baseUnit) : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {res && res.shortageQty > 0 ? (
                              <span className="font-semibold text-red-700">
                                {formatQty(res.shortageQty, agg.baseUnit)}
                              </span>
                            ) : (
                              <span className="text-[#0B5E3B]">Terpenuhi</span>
                            )}
                          </td>
                        </>
                      ) : (
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {snap ? formatQty(snap.usableStock, agg.baseUnit) : '—'}
                        </td>
                      )}
                    </tr>
                  );
                })}
                {aggList.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-[#52606D]">
                      Tidak ada kebutuhan bahan yang dapat dihitung (menu belum memiliki resep).
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Konfirmasi Pesanan ${order.id}?`}
        description="Setelah dikonfirmasi, stok bahan yang tersedia akan otomatis dialokasikan (Reserved) dan kebutuhan kurang akan masuk ke Intelijen Pengadaan."
        confirmLabel="Ya, Konfirmasi & Alokasikan Stok"
        onConfirm={() => {
          changeOrderStatus(order.id, 'confirmed');
          toast.success(`Pesanan ${order.id} dikonfirmasi. Stok dialokasikan otomatis & pengadaan dihitung ulang.`);
        }}
      >
        <p className="text-xs text-[#1F2937]">
          <strong>{order.customerName}</strong> — {totalPortions} porsi (produksi {formatDateId(order.productionDate)})
        </p>
      </ConfirmActionDialog>

      <ConfirmActionDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title={`Batalkan Pesanan ${order.id}?`}
        description="Alokasi stok yang terkunci untuk pesanan ini akan dilepas kembali secara otomatis."
        confirmLabel="Batalkan Pesanan"
        variant="destructive"
        requireReason
        reasonLabel="Alasan Pembatalan"
        reasonPlaceholder="Mis. Acara pelanggan dijadwalkan ulang..."
        onConfirm={(reason) => {
          changeOrderStatus(order.id, 'cancelled', reason);
          toast.success(`Pesanan ${order.id} dibatalkan. Alokasi stok terkait telah dilepas.`);
        }}
      />
    </div>
  );
}
