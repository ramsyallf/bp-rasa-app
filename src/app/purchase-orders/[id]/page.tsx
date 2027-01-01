'use client';

import { use, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  Edit3,
  History,
  Lock,
  PackageCheck,
  Printer,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useRasaStore } from '@/store/rasaStore';
import { formatDateId, formatDateTimeId, formatQty, formatRupiah } from '@/lib/format';
import type { PurchaseOrderItem } from '@/types/rasa';
import { OutdatedBadge, POStatusBadge } from '@/components/shared/StatusBadges';
import { ConfirmActionDialog } from '@/components/shared/ConfirmActionDialog';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export default function PurchaseOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const {
    state,
    updatePurchaseOrder,
    submitPOForApproval,
    approvePO,
    rejectPO,
    markPOSent,
    cancelPO,
    recordGoodsReceived,
    acknowledgeOutdatedPO,
  } = useRasaStore();

  const po = state.purchaseOrders.find((p) => p.id === id);
  const supplier = state.suppliers.find((s) => s.id === po?.supplierId);
  const isOwner = state.activeRole === 'owner';

  const [approveOpen, setApproveOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [sentOpen, setSentOpen] = useState(false);

  // Edit mode
  const [editing, setEditing] = useState(false);
  const [editItems, setEditItems] = useState<PurchaseOrderItem[]>([]);
  const [editDeliveryDate, setEditDeliveryDate] = useState('');
  const [editNotes, setEditNotes] = useState('');

  // Goods Received Modal (PO-08, PO-09)
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [receiptInputs, setReceiptInputs] = useState<Record<string, { qty: string; note: string }>>({});

  const totalCost = useMemo(() => {
    if (!po) return 0;
    return po.items.reduce((sum, i) => sum + i.orderedQty * i.unitPrice, 0);
  }, [po]);

  if (!po) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Purchase Order tidak ditemukan"
        description={`Tidak ditemukan Purchase Order dengan kode ${id}.`}
        actionLabel="Kembali ke Purchase Order"
        onAction={() => window.history.back()}
      />
    );
  }

  const canEdit = !['received', 'cancelled', 'rejected'].includes(po.status);
  const canReceive = ['approved', 'sent_to_supplier', 'partially_received'].includes(po.status);

  const startEdit = () => {
    setEditItems(po.items.map((i) => ({ ...i })));
    setEditDeliveryDate(po.requestedDeliveryDate);
    setEditNotes(po.notes);
    setEditing(true);
  };

  const handleSaveEdit = () => {
    if (editItems.some((i) => i.orderedQty <= 0 || i.unitPrice <= 0)) {
      toast.error('Kuantitas dan harga satuan harus lebih besar dari 0.');
      return;
    }
    const res = updatePurchaseOrder(po.id, {
      items: editItems,
      requestedDeliveryDate: editDeliveryDate,
      notes: editNotes,
    });
    if (!res.ok) {
      toast.error(res.error ?? 'Gagal menyimpan perubahan PO.');
      return;
    }
    setEditing(false);
    if (res.requiredReApproval) {
      toast.warning('PO diubah setelah disetujui. Status dikembalikan ke Pending Approval untuk tinjauan ulang Owner.');
    } else {
      toast.success(`Perubahan pada ${po.id} berhasil disimpan.`);
    }
  };

  const openReceiveModal = () => {
    const init: Record<string, { qty: string; note: string }> = {};
    for (const item of po.items) {
      const remaining = Math.max(0, item.orderedQty - item.receivedQty);
      init[item.ingredientId] = { qty: String(remaining), note: '' };
    }
    setReceiptInputs(init);
    setReceiveOpen(true);
  };

  const handleConfirmReceive = () => {
    const receipts = po.items.map((item) => ({
      ingredientId: item.ingredientId,
      receivedDelta: Number(receiptInputs[item.ingredientId]?.qty ?? 0),
      note: receiptInputs[item.ingredientId]?.note?.trim(),
    }));
    const res = recordGoodsReceived(po.id, receipts);
    if (!res.ok) {
      toast.error(res.error ?? 'Gagal mencatat penerimaan barang.');
      return;
    }
    setReceiveOpen(false);
    toast.success(`Penerimaan barang ${po.id} tercatat. Stok fisik & kebutuhan pengadaan diperbarui otomatis.`);
  };

  const handleCopyWhatsApp = async () => {
    const lines = po.items.map(
      (i, idx) => `${idx + 1}. ${i.ingredientName}: ${formatQty(i.orderedQty, i.unit)} (${formatRupiah(i.unitPrice)}/${i.unit})`
    );
    const message = [
      `Halo ${supplier?.contactPerson ?? po.supplierName},`,
      `Mohon konfirmasi pesanan bahan dari *${state.businessName}*`,
      `No. PO: *${po.id}* (${po.status.toUpperCase()})`,
      `Target kirim: ${formatDateId(po.requestedDeliveryDate)}`,
      ``,
      `Rincian item:`,
      ...lines,
      ``,
      `Estimasi Total: *${formatRupiah(totalCost)}*`,
      po.notes ? `Catatan: ${po.notes}` : '',
      ``,
      `Mohon info ketersediaan & konfirmasi harga terbaru. Terima kasih.`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(message);
      toast.success('Format pesan WhatsApp disalin ke clipboard.', {
        description: 'Kirim secara manual kepada supplier — RASA tidak mengirim pesan otonom.',
      });
    } catch {
      toast.error('Browser menolak akses clipboard. Silakan salin manual.');
    }
  };

  return (
    <div className="space-y-5 print-container">
      {/* Print-Only Header with Official Logo */}
      <div className="print-only mb-6 border-b border-[#DCE6DF] pb-4">
        <div className="flex items-center justify-between">
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/rasa-logo.png" alt="RASA" className="h-9 w-auto object-contain" />
            <p className="mt-1 text-xs text-[#52606D]">{state.businessName}</p>
          </div>
          <div className="text-right">
            <h1 className="font-heading text-xl font-bold text-[#1F2937]">PURCHASE ORDER</h1>
            <p className="text-sm font-semibold text-[#0B5E3B]">{po.id}</p>
            <p className="text-xs text-[#52606D]">Status: {po.status.toUpperCase()}</p>
          </div>
        </div>
      </div>

      {/* Interactive Header */}
      <div className="no-print flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <Link href="/purchase-orders">
            <Button variant="outline" size="icon-sm" aria-label="Kembali">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-heading text-xl font-bold text-[#1F2937]">{po.id}</h1>
              <POStatusBadge status={po.status} />
              {po.isOutdated && <OutdatedBadge reason={po.outdatedReason} />}
            </div>
            <p className="text-sm text-[#52606D]">
              {po.supplierName} • Target kirim: {formatDateId(po.requestedDeliveryDate)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleCopyWhatsApp}>
            <Copy className="h-3.5 w-3.5" />
            Salin Pesan WA
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" />
            Cetak / PDF
          </Button>
          {canEdit && !editing && (
            <Button variant="outline" size="sm" onClick={startEdit}>
              <Edit3 className="h-3.5 w-3.5" />
              Ubah PO
            </Button>
          )}
        </div>
      </div>

      {/* Human-in-the-Loop Governance Notice */}
      {['draft', 'pending_approval'].includes(po.status) && (
        <div className="no-print rounded-xl border border-[#0B5E3B]/20 bg-[#E8F5EC] px-4 py-3 text-xs text-[#1F2937] flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0B5E3B]" />
          <div>
            <p className="font-semibold text-[#0B5E3B]">
              Kontrol Manusia (Human-in-the-Loop) — Wajib Persetujuan Owner / Manager
            </p>
            <p className="mt-0.5 text-[#334E41]">
              Purchase Order ini belum mengikat komitmen finansial dan tidak pernah dikirim atau dibayar otomatis oleh AI.
            </p>
          </div>
        </div>
      )}

      {/* Outdated Warning Banner */}
      {po.isOutdated && (
        <div className="no-print rounded-xl border border-orange-300 bg-orange-50 px-4 py-3 text-xs text-orange-900 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-700" />
            <div>
              <p className="font-semibold">Data hulu berubah — PO mungkin perlu dihitung ulang</p>
              <p>{po.outdatedReason}</p>
            </div>
          </div>
          <Button variant="outline" size="xs" onClick={() => acknowledgeOutdatedPO(po.id)} className="border-orange-400 text-orange-900">
            Sudah Ditinjau
          </Button>
        </div>
      )}

      {/* Action Control Panel (RBAC-Protected) */}
      <div className="no-print rounded-xl border border-[#DCE6DF] bg-white p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-xs text-[#52606D]">
          {po.status === 'draft' && 'Draft siap diajukan kepada Owner / Manager untuk ditinjau dan disetujui.'}
          {po.status === 'pending_approval' && (
            isOwner
              ? 'Sebagai Owner / Manager, Anda berwenang menyetujui atau menolak Purchase Order ini.'
              : 'Menunggu persetujuan Owner / Manager. Tombol Approve/Reject dibatasi sesuai kebijakan RBAC.'
          )}
          {po.status === 'approved' && 'PO telah disetujui. Kirim secara manual ke supplier, lalu tandai Dikirim.'}
          {po.status === 'sent_to_supplier' && 'PO telah dikirim ke supplier. Catat barang saat tiba di dapur untuk memperbarui stok.'}
          {po.status === 'partially_received' && 'Sebagian barang sudah diterima. Lanjutkan pencatatan sisa pengiriman.'}
          {po.status === 'received' && 'Seluruh barang telah diterima penuh dan ditambahkan ke stok fisik.'}
          {po.status === 'rejected' && `PO ditolak${po.rejectedReason ? `: ${po.rejectedReason}` : '.'}`}
          {po.status === 'cancelled' && 'PO telah dibatalkan.'}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {po.status === 'draft' && (
            <Button
              size="sm"
              onClick={() => {
                submitPOForApproval(po.id);
                toast.success(`${po.id} diajukan untuk persetujuan Owner / Manager.`);
              }}
              className="bg-[#0B5E3B] text-white hover:bg-[#08492E]"
            >
              Ajukan Approval
            </Button>
          )}

          {po.status === 'pending_approval' && (
            <>
              <Button
                size="sm"
                disabled={!isOwner}
                onClick={() => setApproveOpen(true)}
                className="bg-[#0B5E3B] text-white hover:bg-[#08492E] disabled:opacity-50"
                title={!isOwner ? 'Hanya Owner / Manager yang berwenang menyetujui PO' : undefined}
              >
                {isOwner ? <CheckCircle2 className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                Setujui PO (Approve)
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!isOwner}
                onClick={() => setRejectOpen(true)}
                className="border-red-200 text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                <XCircle className="h-4 w-4" />
                Tolak (Reject)
              </Button>
            </>
          )}

          {po.status === 'approved' && (
            <Button
              size="sm"
              onClick={() => setSentOpen(true)}
              className="bg-sky-700 text-white hover:bg-sky-800"
            >
              <Send className="h-4 w-4" />
              Tandai Dikirim ke Supplier
            </Button>
          )}

          {canReceive && (
            <Button
              size="sm"
              onClick={openReceiveModal}
              className="bg-[#0B5E3B] text-white hover:bg-[#08492E]"
            >
              <PackageCheck className="h-4 w-4" />
              Catat Barang Diterima
            </Button>
          )}

          {['draft', 'pending_approval', 'approved'].includes(po.status) && (
            <Button variant="ghost" size="sm" onClick={() => setCancelOpen(true)} className="text-red-700 hover:bg-red-50">
              Batalkan
            </Button>
          )}
        </div>
      </div>

      {/* Main Detail Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-xl border border-[#DCE6DF] bg-white p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading text-sm font-semibold text-[#1F2937]">
              Rincian Item Purchase Order
            </h2>
            {editing && (
              <div className="flex items-center gap-2">
                <Button variant="outline" size="xs" onClick={() => setEditing(false)}>Batal</Button>
                <Button size="xs" onClick={handleSaveEdit} className="bg-[#0B5E3B] text-white">
                  Simpan Perubahan
                </Button>
              </div>
            )}
          </div>

          {editing && (po.status === 'approved' || po.status === 'sent_to_supplier') && (
            <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Perhatian: Menyimpan perubahan pada PO yang sudah disetujui akan mengembalikan status ke{' '}
              <strong>Pending Approval</strong> untuk persetujuan ulang Owner.
            </p>
          )}

          <div className="overflow-x-auto rounded-lg border border-[#DCE6DF]">
            <table className="w-full min-w-[540px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#DCE6DF] bg-[#F4F8F5] text-[#52606D]">
                  <th className="px-3 py-2.5 text-left font-semibold">No</th>
                  <th className="px-3 py-2.5 text-left font-semibold">Bahan Baku</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Qty Pesan</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Diterima</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Harga Satuan</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF3EE]">
                {(editing ? editItems : po.items).map((item, idx) => (
                  <tr key={item.ingredientId}>
                    <td className="px-3 py-2.5 text-[#52606D] tabular-nums">{idx + 1}</td>
                    <td className="px-3 py-2.5 font-medium text-[#1F2937]">{item.ingredientName}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {editing ? (
                        <Input
                          type="number"
                          step="any"
                          min="0.1"
                          value={item.orderedQty}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, orderedQty: Number(e.target.value) } : row))
                            )
                          }
                          className="h-7 w-20 ml-auto text-right text-xs"
                        />
                      ) : (
                        formatQty(item.orderedQty, item.unit)
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[#0B5E3B] font-medium">
                      {formatQty(item.receivedQty, item.unit)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {editing ? (
                        <Input
                          type="number"
                          min="1"
                          value={item.unitPrice}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, unitPrice: Number(e.target.value) } : row))
                            )
                          }
                          className="h-7 w-28 ml-auto text-right text-xs"
                        />
                      ) : (
                        formatRupiah(item.unitPrice)
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[#1F2937]">
                      {formatRupiah(item.orderedQty * item.unitPrice)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[#DCE6DF] bg-[#F8FAF6]">
                  <td colSpan={5} className="px-3 py-3 text-right text-xs font-semibold text-[#1F2937]">
                    {['draft', 'pending_approval'].includes(po.status) ? 'Estimasi Total PO' : 'Total Nilai PO'}
                  </td>
                  <td className="px-3 py-3 text-right text-sm font-bold text-[#0B5E3B] tabular-nums">
                    {formatRupiah(
                      (editing ? editItems : po.items).reduce((s, i) => s + i.orderedQty * i.unitPrice, 0)
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
            <div className="space-y-1">
              <p className="font-semibold text-[#1F2937]">Tanggal Kirim Diminta</p>
              {editing ? (
                <Input
                  type="date"
                  value={editDeliveryDate}
                  onChange={(e) => setEditDeliveryDate(e.target.value)}
                  className="h-9"
                />
              ) : (
                <p className="text-[#52606D] tabular-nums">{formatDateId(po.requestedDeliveryDate)}</p>
              )}
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-[#1F2937]">Catatan PO</p>
              {editing ? (
                <Textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="resize-none"
                />
              ) : (
                <p className="text-[#52606D]">{po.notes || '—'}</p>
              )}
            </div>
          </div>

          {po.sourceOrderIds.length > 0 && (
            <div className="border-t border-[#EDF3EE] pt-3 text-xs">
              <span className="text-[#52606D]">Pesanan terkait: </span>
              {po.sourceOrderIds.map((oid) => (
                <Link key={oid} href={`/orders/${oid}`} className="mr-2 font-medium text-[#0B5E3B] hover:underline">
                  {oid}
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Supplier Info & Audit History */}
        <div className="space-y-4">
          <div className="rounded-xl border border-[#DCE6DF] bg-white p-4 space-y-2 text-xs">
            <h2 className="font-heading text-sm font-semibold text-[#1F2937]">Informasi Supplier</h2>
            <p className="font-semibold text-[#0B5E3B]">{po.supplierName}</p>
            <p className="text-[#52606D]">PIC: {supplier?.contactPerson ?? '—'}</p>
            <p className="text-[#52606D] tabular-nums">Telp/WA: {supplier?.phone ?? '—'}</p>
            <p className="text-[#52606D]">Area: {supplier?.serviceArea ?? '—'}</p>
          </div>

          <div className="rounded-xl border border-[#DCE6DF] bg-white p-4 space-y-3">
            <div className="flex items-center gap-1.5">
              <History className="h-4 w-4 text-[#0B5E3B]" />
              <h2 className="font-heading text-sm font-semibold text-[#1F2937]">Audit History</h2>
            </div>
            <div className="space-y-3">
              {po.auditHistory.slice().reverse().map((aud) => (
                <div key={aud.id} className="border-l-2 border-[#0B5E3B]/30 pl-3 text-xs">
                  <p className="font-semibold text-[#1F2937]">{aud.actorName}</p>
                  <p className="text-[#374151]">{aud.note}</p>
                  <p className="text-[11px] text-[#64748B] tabular-nums">{formatDateTimeId(aud.timestamp)}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Approve Confirm */}
      <ConfirmActionDialog
        open={approveOpen}
        onOpenChange={setApproveOpen}
        title={`Setujui Purchase Order ${po.id}?`}
        description="Persetujuan Anda akan tercatat bersama identitas dan waktu pada log audit. PO tetap harus dikirim secara manual ke supplier."
        confirmLabel="Ya, Setujui PO"
        onConfirm={() => {
          const res = approvePO(po.id);
          if (!res.ok) toast.error(res.error ?? 'Gagal menyetujui PO.');
          else toast.success(`${po.id} berhasil disetujui oleh Owner / Manager.`);
        }}
      >
        <div className="space-y-1 text-xs">
          <p><strong>Supplier:</strong> {po.supplierName}</p>
          <p><strong>Jumlah item:</strong> {po.items.length} jenis bahan</p>
          <p className="font-semibold text-[#0B5E3B] tabular-nums">
            Total Estimasi: {formatRupiah(totalCost)}
          </p>
        </div>
      </ConfirmActionDialog>

      {/* Reject Confirm */}
      <ConfirmActionDialog
        open={rejectOpen}
        onOpenChange={setRejectOpen}
        title={`Tolak Purchase Order ${po.id}?`}
        description="PO akan ditandai Rejected dan alasan penolakan dicatat dalam riwayat audit."
        confirmLabel="Tolak PO"
        variant="destructive"
        requireReason
        reasonLabel="Alasan Penolakan"
        onConfirm={(reason) => {
          const res = rejectPO(po.id, reason);
          if (!res.ok) toast.error(res.error ?? 'Gagal menolak PO.');
          else toast.success(`${po.id} ditolak dan tercatat di log audit.`);
        }}
      />

      {/* Sent Confirm */}
      <ConfirmActionDialog
        open={sentOpen}
        onOpenChange={setSentOpen}
        title={`Tandai ${po.id} Telah Dikirim?`}
        description="Gunakan aksi ini setelah Anda mengirim rincian PO ke supplier di luar sistem (mis. via WhatsApp atau telepon)."
        confirmLabel="Ya, Tandai Dikirim"
        onConfirm={() => {
          markPOSent(po.id);
          toast.success(`${po.id} ditandai Sent to Supplier.`);
        }}
      />

      {/* Cancel Confirm */}
      <ConfirmActionDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title={`Batalkan ${po.id}?`}
        description="Purchase Order yang dibatalkan tidak dapat diaktifkan kembali."
        confirmLabel="Batalkan PO"
        variant="destructive"
        requireReason
        reasonLabel="Alasan Pembatalan"
        onConfirm={(reason) => {
          cancelPO(po.id, reason);
          toast.success(`${po.id} dibatalkan.`);
        }}
      />

      {/* Goods Received Modal (Full & Partial Receipt) */}
      <Dialog open={receiveOpen} onOpenChange={setReceiveOpen}>
        <DialogContent className="sm:max-w-lg bg-white">
          <DialogHeader>
            <DialogTitle className="font-heading">Catat Barang Diterima ({po.id})</DialogTitle>
            <DialogDescription>
              Mendukung penerimaan parsial atau penuh. Stok fisik di modul Persediaan akan bertambah secara otomatis.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {po.items.map((item) => {
              const remaining = Math.max(0, item.orderedQty - item.receivedQty);
              const val = receiptInputs[item.ingredientId] ?? { qty: '0', note: '' };
              return (
                <div key={item.ingredientId} className="rounded-lg border border-[#DCE6DF] bg-[#F8FAF6] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#1F2937]">{item.ingredientName}</span>
                    <span className="text-[#52606D] tabular-nums">
                      Sisa: {formatQty(remaining, item.unit)} (sudah diterima {formatQty(item.receivedQty)})
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <Label className="text-[11px]">Diterima ({item.unit})</Label>
                      <Input
                        type="number"
                        step="any"
                        min="0"
                        value={val.qty}
                        onChange={(e) =>
                          setReceiptInputs((prev) => ({
                            ...prev,
                            [item.ingredientId]: { ...val, qty: e.target.value },
                          }))
                        }
                        className="h-8 bg-white tabular-nums"
                      />
                    </div>
                    <div className="col-span-2 space-y-1">
                      <Label className="text-[11px]">Catatan / Selisih</Label>
                      <Input
                        value={val.note}
                        onChange={(e) =>
                          setReceiptInputs((prev) => ({
                            ...prev,
                            [item.ingredientId]: { ...val, note: e.target.value },
                          }))
                        }
                        placeholder="Mis. sesuai pesanan / kurang 0,5 kg"
                        className="h-8 bg-white text-xs"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReceiveOpen(false)}>Batal</Button>
            <Button onClick={handleConfirmReceive} className="bg-[#0B5E3B] text-white hover:bg-[#08492E]">
              Simpan Penerimaan &amp; Tambah Stok
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
