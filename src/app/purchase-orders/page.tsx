'use client';

import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ClipboardCheck, Sparkles } from 'lucide-react';
import { useRasaStore } from '@/store/rasaStore';
import { formatDateId, formatRupiah } from '@/lib/format';
import { DataTable, type DataTableColumn } from '@/components/shared/DataTable';
import { OutdatedBadge, POStatusBadge } from '@/components/shared/StatusBadges';
import { Button } from '@/components/ui/button';

function PurchaseOrdersContent() {
  const searchParams = useSearchParams();
  const initialStatus = searchParams.get('status') ?? 'all';
  const { state } = useRasaStore();

  const [statusFilter, setStatusFilter] = useState(initialStatus);

  const filteredPOs = useMemo(() => {
    return state.purchaseOrders.filter((po) => statusFilter === 'all' || po.status === statusFilter);
  }, [state.purchaseOrders, statusFilter]);

  const counts = useMemo(() => {
    return {
      all: state.purchaseOrders.length,
      draft: state.purchaseOrders.filter((p) => p.status === 'draft').length,
      pending_approval: state.purchaseOrders.filter((p) => p.status === 'pending_approval').length,
      approved: state.purchaseOrders.filter((p) => p.status === 'approved').length,
      sent_to_supplier: state.purchaseOrders.filter((p) => p.status === 'sent_to_supplier').length,
      received: state.purchaseOrders.filter((p) => p.status === 'received').length,
    };
  }, [state.purchaseOrders]);

  const columns: DataTableColumn<(typeof state.purchaseOrders)[number]>[] = [
    {
      key: 'id',
      header: 'PO ID',
      sortValue: (po) => po.id,
      render: (po) => (
        <div className="space-y-0.5 whitespace-nowrap">
          <Link href={`/purchase-orders/${po.id}`} className="font-semibold text-[#0B5E3B] hover:underline">
            {po.id}
          </Link>
          {po.isOutdated && <div><OutdatedBadge reason={po.outdatedReason} /></div>}
        </div>
      ),
    },
    {
      key: 'supplier',
      header: 'Supplier',
      sortValue: (po) => po.supplierName,
      render: (po) => (
        <div className="min-w-[170px]">
          <p className="font-medium text-[#1F2937]">{po.supplierName}</p>
          <p className="text-xs text-[#52606D]">{po.items.length} jenis bahan</p>
        </div>
      ),
    },
    {
      key: 'delivery',
      header: 'Tgl Kirim Diminta',
      sortValue: (po) => po.requestedDeliveryDate,
      render: (po) => (
        <span className="text-xs whitespace-nowrap tabular-nums">
          {formatDateId(po.requestedDeliveryDate)}
        </span>
      ),
    },
    {
      key: 'total',
      header: 'Estimasi Total',
      align: 'right',
      sortValue: (po) => po.items.reduce((s, i) => s + i.orderedQty * i.unitPrice, 0),
      render: (po) => {
        const total = po.items.reduce((s, i) => s + i.orderedQty * i.unitPrice, 0);
        return (
          <div className="text-right tabular-nums whitespace-nowrap">
            <p className="font-semibold text-[#1F2937]">{formatRupiah(total)}</p>
            <p className="text-[10px] text-[#52606D]">
              {['draft', 'pending_approval'].includes(po.status) ? 'Estimasi Draft' : 'Nilai PO'}
            </p>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status Transaksi',
      sortValue: (po) => po.status,
      render: (po) => <POStatusBadge status={po.status} />,
    },
    {
      key: 'approver',
      header: 'Persetujuan',
      render: (po) => (
        <span className="text-xs text-[#52606D] whitespace-nowrap">
          {po.approvedByName ? po.approvedByName : 'Belum disetujui'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Aksi',
      align: 'right',
      render: (po) => (
        <Link href={`/purchase-orders/${po.id}`}>
          <Button variant="outline" size="xs">
            {po.status === 'pending_approval' ? 'Tinjau Approval' : 'Detail PO'}
          </Button>
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-xl font-bold text-[#1F2937] sm:text-2xl">
            Purchase Order &amp; Approval
          </h1>
          <p className="mt-0.5 text-sm text-[#52606D]">
            Semua PO dari AI selalu dimulai sebagai Draft dan wajib disetujui manusia berwenang (Owner / Manager).
          </p>
        </div>
        <Link href="/procurement">
          <Button size="sm" className="bg-[#0B5E3B] text-white hover:bg-[#08492E]">
            <Sparkles className="h-4 w-4" />
            Buat dari Intelijen Pengadaan
          </Button>
        </Link>
      </div>

      {/* Status Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        {[
          { key: 'all', label: `Semua (${counts.all})` },
          { key: 'draft', label: `Draft (${counts.draft})` },
          { key: 'pending_approval', label: `Pending Approval (${counts.pending_approval})` },
          { key: 'approved', label: `Approved (${counts.approved})` },
          { key: 'sent_to_supplier', label: `Sent (${counts.sent_to_supplier})` },
          { key: 'received', label: `Received (${counts.received})` },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusFilter(tab.key)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              statusFilter === tab.key
                ? 'border-[#0B5E3B] bg-[#0B5E3B] text-white'
                : 'border-[#DCE6DF] bg-white text-[#52606D] hover:border-[#0B5E3B] hover:text-[#0B5E3B]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <DataTable
        data={filteredPOs}
        columns={columns}
        getRowKey={(po) => po.id}
        searchPlaceholder="Cari PO ID atau nama supplier..."
        searchFn={(po, q) =>
          po.id.toLowerCase().includes(q) || po.supplierName.toLowerCase().includes(q)
        }
        hasActiveExternalFilter={statusFilter !== 'all'}
        onResetFilters={() => setStatusFilter('all')}
        emptyIcon={ClipboardCheck}
        emptyTitle="Belum ada Purchase Order"
        emptyDescription="Buat Draft PO dari halaman Intelijen Pengadaan berdasarkan kebutuhan bersih pesanan Confirmed."
        emptyActionLabel="Buka Intelijen Pengadaan"
        mobileCardRender={(po) => {
          const total = po.items.reduce((s, i) => s + i.orderedQty * i.unitPrice, 0);
          return (
            <Link
              href={`/purchase-orders/${po.id}`}
              className="block rounded-xl border border-[#DCE6DF] bg-white p-3.5 space-y-2 hover:border-[#0B5E3B]"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#0B5E3B] text-sm">{po.id}</p>
                  <p className="text-sm font-medium text-[#1F2937]">{po.supplierName}</p>
                </div>
                <POStatusBadge status={po.status} />
              </div>
              <div className="flex items-center justify-between text-xs text-[#52606D] tabular-nums">
                <span>Kirim: {formatDateId(po.requestedDeliveryDate)}</span>
                <span className="font-semibold text-[#1F2937]">{formatRupiah(total)}</span>
              </div>
              {po.isOutdated && <OutdatedBadge reason={po.outdatedReason} />}
            </Link>
          );
        }}
      />
    </div>
  );
}

export default function PurchaseOrdersPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-[#52606D]">Memuat daftar Purchase Order...</div>}>
      <PurchaseOrdersContent />
    </Suspense>
  );
}
