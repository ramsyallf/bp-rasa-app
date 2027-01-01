'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  CalendarClock,
  ClipboardEdit,
  History,
  Layers,
  Plus,
  Trash2,
} from 'lucide-react';
import { useRasaStore } from '@/store/rasaStore';
import { SimulatedRuleAiAdapter } from '@/lib/ai/agentAdapter';
import { formatDateId, formatDateTimeId, formatQty } from '@/lib/format';
import { diffDays, getCompatibleUnits } from '@/lib/engine/calculations';
import {
  INGREDIENT_CATEGORIES,
  UNIT_OPTIONS,
  type IngredientCategory,
  type InventoryMovementType,
  type Unit,
  type WasteRecord,
} from '@/types/rasa';
import { DataTable, type DataTableColumn } from '@/components/shared/DataTable';
import { AiRecommendationBadge, StockStatusBadge } from '@/components/shared/StatusBadges';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

const MOVEMENT_LABELS: Record<InventoryMovementType, { label: string; badge: string }> = {
  opening_stock: { label: 'Stok Awal', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
  purchase_received: { label: 'Purchase Received', badge: 'bg-[#E8F5EC] text-[#0B5E3B] border-[#7ED957]/60' },
  production_consumption: { label: 'Pemakaian Produksi', badge: 'bg-sky-50 text-sky-800 border-sky-200' },
  manual_adjustment: { label: 'Penyesuaian Stok', badge: 'bg-amber-50 text-amber-800 border-amber-300' },
  damaged_expired: { label: 'Rusak / Kedaluwarsa', badge: 'bg-red-50 text-red-700 border-red-200' },
  return: { label: 'Retur', badge: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
};

function InventoryContent() {
  const searchParams = useSearchParams();
  const initialFilter = searchParams.get('filter') ?? 'all';
  const initialTab = searchParams.get('tab') ?? 'stock';

  const {
    state,
    inventorySnapshot,
    defaultProcurementPlan,
    createIngredient,
    recordStockMovement,
    markWalkthroughStep,
  } = useRasaStore();

  const [activeTab, setActiveTab] = useState(initialTab);
  const [statusFilter, setStatusFilter] = useState<string>(initialFilter);

  useEffect(() => {
    if (activeTab === 'allocations') {
      markWalkthroughStep('check_inventory_allocation');
    }
  }, [activeTab, markWalkthroughStep]);

  // Create Ingredient Dialog
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCat, setNewCat] = useState<IngredientCategory>('Bahan Masak');
  const [newUnit, setNewUnit] = useState<Unit>('kg');
  const [newOpening, setNewOpening] = useState('0');
  const [newMin, setNewMin] = useState('2');
  const [newLoc, setNewLoc] = useState('Gudang Kering');
  const [addError, setAddError] = useState('');

  // Stock Movement Modal
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveType, setMoveType] = useState<InventoryMovementType>('purchase_received');
  const [moveIngId, setMoveIngId] = useState(state.ingredients[0]?.id ?? '');
  const [moveQty, setMoveQty] = useState('');
  const [moveUnit, setMoveUnit] = useState<Unit>('kg');
  const [moveAdjNegative, setMoveAdjNegative] = useState(false);
  const [moveReason, setMoveReason] = useState('');
  const [moveWasteReason, setMoveWasteReason] = useState<WasteRecord['reason']>('expired');
  const [moveError, setMoveError] = useState('');

  const openMovementModal = (type: InventoryMovementType, ingredientId?: string) => {
    const targetId = ingredientId ?? state.ingredients[0]?.id ?? '';
    const ing = state.ingredients.find((i) => i.id === targetId);
    setMoveType(type);
    setMoveIngId(targetId);
    setMoveUnit(ing?.baseUnit ?? 'kg');
    setMoveQty('');
    setMoveAdjNegative(false);
    setMoveReason('');
    setMoveError('');
    setMoveOpen(true);
  };

  const handleMoveIngredientChange = (id: string) => {
    setMoveIngId(id);
    const ing = state.ingredients.find((i) => i.id === id);
    if (ing) setMoveUnit(ing.baseUnit);
  };

  const handleCreateIngredient = () => {
    if (!newName.trim()) {
      setAddError('Nama bahan wajib diisi.');
      return;
    }
    const min = Number(newMin);
    const openQty = Number(newOpening);
    if (Number.isNaN(min) || min < 0) {
      setAddError('Batas stok minimum harus berupa angka >= 0.');
      return;
    }
    if (Number.isNaN(openQty) || openQty < 0) {
      setAddError('Stok awal harus berupa angka >= 0.');
      return;
    }
    const created = createIngredient({
      name: newName.trim(),
      category: newCat,
      baseUnit: newUnit,
      minStockThreshold: min,
      storageLocation: newLoc.trim() || 'Gudang Utama',
      needsPhysicalCheck: false,
      isActive: true,
      openingStock: openQty,
    });
    toast.success(`Bahan "${created.name}" berhasil ditambahkan ke master persediaan.`);
    setNewName('');
    setNewOpening('0');
    setNewMin('2');
    setAddError('');
    setAddOpen(false);
  };

  const handleSubmitMovement = () => {
    const qty = Number(moveQty);
    if (!moveIngId) {
      setMoveError('Pilih bahan terlebih dahulu.');
      return;
    }
    if (Number.isNaN(qty) || qty <= 0) {
      setMoveError('Kuantitas harus lebih besar dari 0.');
      return;
    }
    if (!moveReason.trim()) {
      setMoveError('Alasan wajib diisi untuk pencatatan audit.');
      return;
    }
    const res = recordStockMovement({
      ingredientId: moveIngId,
      type: moveType,
      quantity: qty,
      isNegativeAdjustment: moveAdjNegative,
      unit: moveUnit,
      reason: moveReason,
      wasteReason: moveType === 'damaged_expired' ? moveWasteReason : undefined,
    });
    if (!res.ok) {
      setMoveError(res.error ?? 'Gagal mencatat pergerakan stok.');
      return;
    }
    const ingName = state.ingredients.find((i) => i.id === moveIngId)?.name ?? 'bahan';
    toast.success(`Pergerakan stok ${ingName} berhasil dicatat. Kebutuhan pengadaan diperbarui otomatis.`);
    setMoveOpen(false);
  };

  const insights = useMemo(
    () =>
      SimulatedRuleAiAdapter.generateOperationalInsights({
        snapshot: inventorySnapshot,
        plan: defaultProcurementPlan,
        wasteRecords: state.wasteRecords,
        purchaseOrders: state.purchaseOrders,
        referenceDate: state.referenceDate,
      }).filter((i) => i.agent === 'inventory_intelligence' || i.agent === 'waste_intelligence'),
    [inventorySnapshot, defaultProcurementPlan, state.wasteRecords, state.purchaseOrders, state.referenceDate]
  );

  const filteredSnapshots = useMemo(() => {
    return inventorySnapshot.list.filter((row) => {
      if (statusFilter === 'low') return row.isLowStock || row.isDeficit;
      if (statusFilter === 'deficit') return row.isDeficit;
      if (statusFilter === 'check') return row.ingredient.needsPhysicalCheck;
      if (statusFilter === 'expiring') {
        if (!row.ingredient.nearestExpiryDate) return false;
        return diffDays(state.referenceDate, row.ingredient.nearestExpiryDate) <= 3;
      }
      return true;
    });
  }, [inventorySnapshot.list, statusFilter, state.referenceDate]);

  const allocationsList = useMemo(() => {
    return inventorySnapshot.list.flatMap((snap) =>
      snap.reservations.map((r) => ({
        key: `${snap.ingredient.id}-${r.orderId}`,
        ingredientId: snap.ingredient.id,
        ingredientName: snap.ingredient.name,
        category: snap.ingredient.category,
        orderId: r.orderId,
        customerName: r.customerName,
        productionDate: r.productionDate,
        requiredQty: r.requiredQty,
        allocatedQty: r.allocatedQty,
        shortageQty: r.shortageQty,
        baseUnit: r.baseUnit,
      }))
    );
  }, [inventorySnapshot.list]);

  const stockColumns: DataTableColumn<(typeof inventorySnapshot.list)[number]>[] = [
    {
      key: 'name',
      header: 'Bahan Baku',
      sortValue: (r) => r.ingredient.name,
      render: (r) => (
        <div className="min-w-[170px]">
          <p className="font-medium text-[#1F2937]">{r.ingredient.name}</p>
          <p className="text-xs text-[#52606D]">
            {r.ingredient.id} • {r.ingredient.category} • {r.ingredient.storageLocation}
          </p>
        </div>
      ),
    },
    {
      key: 'physical',
      header: 'Stok Fisik',
      align: 'right',
      sortValue: (r) => r.physicalStock,
      render: (r) => (
        <span className="font-medium tabular-nums text-[#1F2937]">
          {formatQty(r.physicalStock, r.ingredient.baseUnit)}
        </span>
      ),
    },
    {
      key: 'reserved',
      header: 'Dialokasikan',
      align: 'right',
      sortValue: (r) => r.reservedStock,
      render: (r) => (
        <span
          className={cn(
            'tabular-nums font-medium',
            r.reservedStock > 0 ? 'text-[#0B5E3B]' : 'text-[#94A3B8]'
          )}
        >
          {formatQty(r.reservedStock, r.ingredient.baseUnit)}
        </span>
      ),
    },
    {
      key: 'usable',
      header: 'Stok Usable',
      align: 'right',
      sortValue: (r) => r.usableStock,
      render: (r) => (
        <div className="text-right">
          <span
            className={cn(
              'font-semibold tabular-nums',
              r.isDeficit ? 'text-red-700' : r.isLowStock ? 'text-amber-700' : 'text-[#0B5E3B]'
            )}
          >
            {formatQty(r.usableStock, r.ingredient.baseUnit)}
          </span>
          {r.shortfall > 0 && (
            <p className="text-[11px] font-medium text-red-600 tabular-nums">
              Defisit {formatQty(r.shortfall, r.ingredient.baseUnit)}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'min',
      header: 'Batas Min.',
      align: 'right',
      sortValue: (r) => r.ingredient.minStockThreshold,
      render: (r) => (
        <span className="text-xs text-[#52606D] tabular-nums">
          {formatQty(r.ingredient.minStockThreshold, r.ingredient.baseUnit)}
        </span>
      ),
    },
    {
      key: 'expiry',
      header: 'Expiry Terdekat',
      sortValue: (r) => r.ingredient.nearestExpiryDate ?? '9999-12-31',
      render: (r) => {
        if (!r.ingredient.nearestExpiryDate) return <span className="text-xs text-[#94A3B8]">—</span>;
        const left = diffDays(state.referenceDate, r.ingredient.nearestExpiryDate);
        return (
          <div className="whitespace-nowrap">
            <p className={cn('text-xs font-medium tabular-nums', left <= 3 ? 'text-orange-700' : 'text-[#374151]')}>
              {formatDateId(r.ingredient.nearestExpiryDate)}
            </p>
            <p className="text-[11px] text-[#52606D]">
              {left <= 0 ? 'Kedaluwarsa' : `${left} hari lagi`}
            </p>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => r.status,
      render: (r) => <StockStatusBadge status={r.status} />,
    },
    {
      key: 'actions',
      header: 'Aksi Cepat',
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1 whitespace-nowrap">
          <Button
            variant="outline"
            size="xs"
            onClick={() => openMovementModal('purchase_received', r.ingredient.id)}
            title="Catat Stok Masuk"
          >
            <ArrowDownLeft className="h-3 w-3 text-[#0B5E3B]" />
            Masuk
          </Button>
          <Button
            variant="outline"
            size="xs"
            onClick={() => openMovementModal('manual_adjustment', r.ingredient.id)}
            title="Penyesuaian Stok Fisik"
          >
            <ClipboardEdit className="h-3 w-3 text-amber-700" />
            Sesuaikan
          </Button>
        </div>
      ),
    },
  ];

  const moveIng = state.ingredients.find((i) => i.id === moveIngId);
  const compatibleMoveUnits = moveIng ? getCompatibleUnits(moveIng.baseUnit) : UNIT_OPTIONS;

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-xl font-bold text-[#1F2937] sm:text-2xl">
            Persediaan Bahan Baku
          </h1>
          <p className="mt-0.5 text-sm text-[#52606D]">
            Pisahkan stok fisik, stok otomatis dialokasikan (Confirmed), dan stok tersedia untuk pesanan baru.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => openMovementModal('purchase_received')}>
            <ArrowDownLeft className="h-4 w-4 text-[#0B5E3B]" />
            Stok Masuk
          </Button>
          <Button variant="outline" size="sm" onClick={() => openMovementModal('production_consumption')}>
            <ArrowUpRight className="h-4 w-4 text-sky-700" />
            Stok Keluar
          </Button>
          <Button variant="outline" size="sm" onClick={() => openMovementModal('damaged_expired')}>
            <Trash2 className="h-4 w-4 text-red-600" />
            Catat Waste
          </Button>
          <Button
            size="sm"
            onClick={() => setAddOpen(true)}
            className="bg-[#0B5E3B] text-white hover:bg-[#08492E]"
          >
            <Plus className="h-4 w-4" />
            Tambah Bahan
          </Button>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[#DCE6DF] bg-white p-4">
          <p className="text-xs font-medium text-[#52606D]">Total Master Bahan</p>
          <p className="mt-1 font-heading text-2xl font-bold text-[#1F2937] tabular-nums">
            {state.ingredients.length}
          </p>
          <p className="mt-0.5 text-[11px] text-[#52606D]">Bahan pangan aktif (tanpa kemasan)</p>
        </div>
        <div className="rounded-xl border border-[#DCE6DF] bg-white p-4">
          <p className="text-xs font-medium text-[#52606D]">Stok Menipis / Defisit</p>
          <p className="mt-1 font-heading text-2xl font-bold text-red-700 tabular-nums">
            {inventorySnapshot.lowStockCount}
          </p>
          <p className="mt-0.5 text-[11px] text-[#52606D]">
            {inventorySnapshot.deficitCount} bahan kurang untuk order Confirmed
          </p>
        </div>
        <div className="rounded-xl border border-[#DCE6DF] bg-white p-4">
          <p className="text-xs font-medium text-[#52606D]">Bahan Dialokasikan</p>
          <p className="mt-1 font-heading text-2xl font-bold text-[#0B5E3B] tabular-nums">
            {inventorySnapshot.reservedItemCount}
          </p>
          <p className="mt-0.5 text-[11px] text-[#52606D]">Terkunci otomatis untuk pesanan Confirmed</p>
        </div>
        <div className="rounded-xl border border-[#DCE6DF] bg-white p-4">
          <p className="text-xs font-medium text-[#52606D]">Expiry ≤ 3 Hari / Waste</p>
          <p className="mt-1 font-heading text-2xl font-bold text-orange-700 tabular-nums">
            {inventorySnapshot.expiringSoonCount}
          </p>
          <p className="mt-0.5 text-[11px] text-[#52606D]">
            {state.wasteRecords.length} catatan waste terdokumentasi
          </p>
        </div>
      </div>

      {/* Inventory & Waste Intelligence Panel (Soft Mint) */}
      {insights.length > 0 && (
        <div className="rounded-xl border border-[#0B5E3B]/20 bg-[#E8F5EC] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AiRecommendationBadge label="Inventory & Waste Intelligence • Berbasis Aturan" />
            </div>
            <span className="text-[11px] text-[#334E41]">
              Berdasarkan catatan stok, batch expiry, dan riwayat waste aplikasi
            </span>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            {insights.map((ins) => (
              <div key={ins.id} className="rounded-lg border border-[#0B5E3B]/15 bg-white p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-[#1F2937]">{ins.title}</p>
                  <span className="rounded bg-[#F4F8F5] px-1.5 py-0.5 text-[10px] font-medium text-[#0B5E3B]">
                    {ins.agentLabel}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#52606D]">{ins.description}</p>
                <ul className="mt-2 space-y-0.5 text-[11px] text-[#374151]">
                  {ins.supportingFacts.map((f, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-600" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main 3 Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="bg-white border border-[#DCE6DF]">
          <TabsTrigger value="stock" className="gap-1.5">
            <Boxes className="h-3.5 w-3.5" />
            Stok Bahan ({inventorySnapshot.list.length})
          </TabsTrigger>
          <TabsTrigger value="movements" className="gap-1.5">
            <History className="h-3.5 w-3.5" />
            Riwayat Pergerakan ({state.inventoryMovements.length})
          </TabsTrigger>
          <TabsTrigger value="allocations" className="gap-1.5">
            <Layers className="h-3.5 w-3.5" />
            Alokasi Pesanan ({allocationsList.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="stock">
          <DataTable
            data={filteredSnapshots}
            columns={stockColumns}
            getRowKey={(r) => r.ingredient.id}
            searchPlaceholder="Cari nama bahan, kode, atau lokasi..."
            searchFn={(r, q) =>
              r.ingredient.name.toLowerCase().includes(q) ||
              r.ingredient.id.toLowerCase().includes(q) ||
              r.ingredient.category.toLowerCase().includes(q) ||
              r.ingredient.storageLocation.toLowerCase().includes(q)
            }
            hasActiveExternalFilter={statusFilter !== 'all'}
            onResetFilters={() => setStatusFilter('all')}
            filterSlot={
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 rounded-md border border-[#CFDCD3] bg-white px-2.5 text-sm text-[#1F2937] focus:border-[#0B5E3B] focus:outline-none"
              >
                <option value="all">Semua Status</option>
                <option value="low">Stok Menipis / Defisit</option>
                <option value="deficit">Defisit Order Confirmed</option>
                <option value="check">Perlu Cek Fisik</option>
                <option value="expiring">Mendekati Expiry (≤ 3 hari)</option>
              </select>
            }
            emptyIcon={Boxes}
            emptyTitle="Belum ada bahan baku"
            emptyDescription="Tambahkan bahan baku makanan untuk mulai melacak stok fisik dan alokasi produksi."
            emptyActionLabel="Tambah Bahan"
            onEmptyAction={() => setAddOpen(true)}
            mobileCardRender={(r) => (
              <div className="rounded-xl border border-[#DCE6DF] bg-white p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-[#1F2937]">{r.ingredient.name}</p>
                    <p className="text-xs text-[#52606D]">{r.ingredient.category} • {r.ingredient.storageLocation}</p>
                  </div>
                  <StockStatusBadge status={r.status} />
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F8FAF6] p-2 text-center text-xs">
                  <div>
                    <p className="text-[#52606D]">Fisik</p>
                    <p className="font-semibold tabular-nums">{formatQty(r.physicalStock, r.ingredient.baseUnit)}</p>
                  </div>
                  <div>
                    <p className="text-[#52606D]">Reserved</p>
                    <p className="font-semibold text-[#0B5E3B] tabular-nums">{formatQty(r.reservedStock, r.ingredient.baseUnit)}</p>
                  </div>
                  <div>
                    <p className="text-[#52606D]">Usable</p>
                    <p className={cn('font-semibold tabular-nums', r.isDeficit ? 'text-red-700' : 'text-[#1F2937]')}>
                      {formatQty(r.usableStock, r.ingredient.baseUnit)}
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="flex-1" onClick={() => openMovementModal('purchase_received', r.ingredient.id)}>
                    Stok Masuk
                  </Button>
                  <Button variant="outline" size="sm" className="flex-1" onClick={() => openMovementModal('manual_adjustment', r.ingredient.id)}>
                    Sesuaikan
                  </Button>
                </div>
              </div>
            )}
          />
        </TabsContent>

        <TabsContent value="movements">
          <DataTable
            data={state.inventoryMovements}
            getRowKey={(m) => m.id}
            searchPlaceholder="Cari bahan, referensi PO, atau alasan..."
            searchFn={(m, q) => {
              const name = state.ingredients.find((i) => i.id === m.ingredientId)?.name ?? '';
              return (
                name.toLowerCase().includes(q) ||
                m.reason.toLowerCase().includes(q) ||
                (m.referenceId ?? '').toLowerCase().includes(q)
              );
            }}
            columns={[
              {
                key: 'time',
                header: 'Waktu',
                sortValue: (m) => m.createdAt,
                render: (m) => (
                  <span className="text-xs whitespace-nowrap tabular-nums text-[#52606D]">
                    {formatDateTimeId(m.createdAt)}
                  </span>
                ),
              },
              {
                key: 'ingredient',
                header: 'Bahan',
                sortValue: (m) => state.ingredients.find((i) => i.id === m.ingredientId)?.name ?? '',
                render: (m) => (
                  <span className="font-medium text-[#1F2937]">
                    {state.ingredients.find((i) => i.id === m.ingredientId)?.name ?? m.ingredientId}
                  </span>
                ),
              },
              {
                key: 'type',
                header: 'Jenis Mutasi',
                render: (m) => {
                  const cfg = MOVEMENT_LABELS[m.type];
                  return (
                    <span className={cn('inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap', cfg.badge)}>
                      {cfg.label}
                    </span>
                  );
                },
              },
              {
                key: 'delta',
                header: 'Perubahan',
                align: 'right',
                sortValue: (m) => m.quantityDelta,
                render: (m) => (
                  <span
                    className={cn(
                      'font-semibold tabular-nums whitespace-nowrap',
                      m.quantityDelta > 0 ? 'text-[#0B5E3B]' : 'text-red-700'
                    )}
                  >
                    {m.quantityDelta > 0 ? '+' : ''}
                    {formatQty(m.quantityDelta, m.unit)}
                  </span>
                ),
              },
              {
                key: 'reason',
                header: 'Alasan & Referensi',
                render: (m) => (
                  <div className="min-w-[200px]">
                    <p className="text-xs text-[#1F2937]">{m.reason}</p>
                    {m.referenceId && (
                      <p className="text-[11px] font-medium text-[#0B5E3B]">Ref: {m.referenceId}</p>
                    )}
                  </div>
                ),
              },
              {
                key: 'actor',
                header: 'Dicatat Oleh',
                render: (m) => <span className="text-xs text-[#52606D] whitespace-nowrap">{m.createdByName}</span>,
              },
            ]}
            emptyIcon={History}
            emptyTitle="Belum ada riwayat pergerakan stok"
            emptyDescription="Setiap transaksi stok masuk, keluar, penyesuaian, dan penerimaan PO akan tercatat di sini."
          />
        </TabsContent>

        <TabsContent value="allocations">
          <div className="mb-3 rounded-lg border border-[#DCE6DF] bg-white p-3 text-xs text-[#52606D] flex flex-wrap items-center gap-2">
            <CalendarClock className="h-4 w-4 text-[#0B5E3B] shrink-0" />
            <span>
              Stok dialokasikan secara otomatis dan FIFO berdasarkan tanggal produksi pesanan berstatus{' '}
              <strong className="text-[#0B5E3B]">Confirmed</strong> agar stok yang sama tidak terhitung ganda untuk dua pesanan berbeda.
            </span>
          </div>
          <DataTable
            data={allocationsList}
            getRowKey={(a) => a.key}
            searchPlaceholder="Cari bahan atau Order ID..."
            searchFn={(a, q) =>
              a.ingredientName.toLowerCase().includes(q) ||
              a.orderId.toLowerCase().includes(q) ||
              a.customerName.toLowerCase().includes(q)
            }
            columns={[
              {
                key: 'ingredient',
                header: 'Bahan Baku',
                sortValue: (a) => a.ingredientName,
                render: (a) => (
                  <div>
                    <p className="font-medium text-[#1F2937]">{a.ingredientName}</p>
                    <p className="text-xs text-[#52606D]">{a.category}</p>
                  </div>
                ),
              },
              {
                key: 'order',
                header: 'Pesanan Confirmed',
                sortValue: (a) => a.orderId,
                render: (a) => (
                  <div>
                    <Link href={`/orders/${a.orderId}`} className="font-medium text-[#0B5E3B] hover:underline">
                      {a.orderId}
                    </Link>
                    <p className="text-xs text-[#52606D]">{a.customerName}</p>
                  </div>
                ),
              },
              {
                key: 'prodDate',
                header: 'Tgl Produksi',
                sortValue: (a) => a.productionDate,
                render: (a) => <span className="text-xs tabular-nums">{formatDateId(a.productionDate)}</span>,
              },
              {
                key: 'required',
                header: 'Dibutuhkan',
                align: 'right',
                sortValue: (a) => a.requiredQty,
                render: (a) => <span className="tabular-nums">{formatQty(a.requiredQty, a.baseUnit)}</span>,
              },
              {
                key: 'allocated',
                header: 'Teralokasi',
                align: 'right',
                sortValue: (a) => a.allocatedQty,
                render: (a) => (
                  <span className="font-semibold text-[#0B5E3B] tabular-nums">
                    {formatQty(a.allocatedQty, a.baseUnit)}
                  </span>
                ),
              },
              {
                key: 'shortage',
                header: 'Kekurangan',
                align: 'right',
                sortValue: (a) => a.shortageQty,
                render: (a) =>
                  a.shortageQty > 0 ? (
                    <span className="font-semibold text-red-700 tabular-nums">
                      {formatQty(a.shortageQty, a.baseUnit)}
                    </span>
                  ) : (
                    <span className="text-xs text-[#0B5E3B]">Terpenuhi</span>
                  ),
              },
            ]}
            emptyIcon={Layers}
            emptyTitle="Belum ada alokasi pesanan"
            emptyDescription="Konfirmasi pesanan katering agar stok dialokasikan secara otomatis."
          />
        </TabsContent>
      </Tabs>

      {/* Add Ingredient Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md bg-white">
          <DialogHeader>
            <DialogTitle className="font-heading">Tambah Bahan Baku Baru</DialogTitle>
            <DialogDescription>
              Daftarkan bahan baku makanan ke master persediaan (tanpa item kemasan).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="ing-name">Nama Bahan *</Label>
              <Input
                id="ing-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Mis. Bawang Putih Kating"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="ing-cat">Kategori</Label>
                <select
                  id="ing-cat"
                  value={newCat}
                  onChange={(e) => setNewCat(e.target.value as IngredientCategory)}
                  className="h-9 w-full rounded-md border border-[#CFDCD3] bg-white px-2 text-sm"
                >
                  {INGREDIENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ing-unit">Satuan Dasar</Label>
                <select
                  id="ing-unit"
                  value={newUnit}
                  onChange={(e) => setNewUnit(e.target.value as Unit)}
                  className="h-9 w-full rounded-md border border-[#CFDCD3] bg-white px-2 text-sm"
                >
                  {UNIT_OPTIONS.map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="ing-open">Stok Awal</Label>
                <Input
                  id="ing-open"
                  type="number"
                  step="any"
                  min="0"
                  value={newOpening}
                  onChange={(e) => setNewOpening(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ing-min">Batas Minimum</Label>
                <Input
                  id="ing-min"
                  type="number"
                  step="any"
                  min="0"
                  value={newMin}
                  onChange={(e) => setNewMin(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="ing-loc">Lokasi Penyimpanan</Label>
              <Input
                id="ing-loc"
                value={newLoc}
                onChange={(e) => setNewLoc(e.target.value)}
                placeholder="Mis. Chiller Utama"
              />
            </div>
            {addError && <p className="text-xs text-red-600">{addError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>Batal</Button>
            <Button onClick={handleCreateIngredient} className="bg-[#0B5E3B] text-white hover:bg-[#08492E]">
              Simpan Bahan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Record Stock Movement Dialog */}
      <Dialog open={moveOpen} onOpenChange={setMoveOpen}>
        <DialogContent className="sm:max-w-md bg-white">
          <DialogHeader>
            <DialogTitle className="font-heading">Catat Pergerakan Stok</DialogTitle>
            <DialogDescription>
              Setiap perubahan stok dicatat pada riwayat audit dan memperbarui kebutuhan pengadaan.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="mov-type">Jenis Pergerakan</Label>
              <select
                id="mov-type"
                value={moveType}
                onChange={(e) => setMoveType(e.target.value as InventoryMovementType)}
                className="h-9 w-full rounded-md border border-[#CFDCD3] bg-white px-2 text-sm"
              >
                <option value="purchase_received">Stok Masuk (Purchase Received)</option>
                <option value="production_consumption">Stok Keluar (Pemakaian Produksi)</option>
                <option value="manual_adjustment">Penyesuaian Fisik (Adjustment)</option>
                <option value="damaged_expired">Rusak / Kedaluwarsa (Waste)</option>
                <option value="return">Retur Masuk</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="mov-ing">Bahan Baku</Label>
              <select
                id="mov-ing"
                value={moveIngId}
                onChange={(e) => handleMoveIngredientChange(e.target.value)}
                className="h-9 w-full rounded-md border border-[#CFDCD3] bg-white px-2 text-sm"
              >
                {state.ingredients.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} (Fisik: {inventorySnapshot.byIngredientId[i.id]?.physicalStock ?? 0} {i.baseUnit})
                  </option>
                ))}
              </select>
            </div>
            {moveType === 'manual_adjustment' && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMoveAdjNegative(false)}
                  className={cn(
                    'rounded-md border px-2 py-1.5 text-xs font-medium',
                    !moveAdjNegative ? 'border-[#0B5E3B] bg-[#E8F5EC] text-[#0B5E3B]' : 'border-[#CFDCD3] text-[#52606D]'
                  )}
                >
                  + Tambah Koreksi
                </button>
                <button
                  type="button"
                  onClick={() => setMoveAdjNegative(true)}
                  className={cn(
                    'rounded-md border px-2 py-1.5 text-xs font-medium',
                    moveAdjNegative ? 'border-red-500 bg-red-50 text-red-700' : 'border-[#CFDCD3] text-[#52606D]'
                  )}
                >
                  - Kurangi Koreksi
                </button>
              </div>
            )}
            {moveType === 'damaged_expired' && (
              <div className="space-y-1">
                <Label htmlFor="mov-waste-reason">Kategori Waste</Label>
                <select
                  id="mov-waste-reason"
                  value={moveWasteReason}
                  onChange={(e) => setMoveWasteReason(e.target.value as WasteRecord['reason'])}
                  className="h-9 w-full rounded-md border border-[#CFDCD3] bg-white px-2 text-sm"
                >
                  <option value="expired">Kedaluwarsa</option>
                  <option value="spoiled">Layu / Busuk</option>
                  <option value="damaged">Kemasan Rusak</option>
                  <option value="overprep">Kelebihan Produksi</option>
                  <option value="other">Lainnya</option>
                </select>
              </div>
            )}
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1">
                <Label htmlFor="mov-qty">Kuantitas *</Label>
                <Input
                  id="mov-qty"
                  type="number"
                  step="any"
                  min="0.01"
                  value={moveQty}
                  onChange={(e) => setMoveQty(e.target.value)}
                  placeholder="Contoh: 5"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="mov-unit">Satuan</Label>
                <select
                  id="mov-unit"
                  value={moveUnit}
                  onChange={(e) => setMoveUnit(e.target.value as Unit)}
                  className="h-9 w-full rounded-md border border-[#CFDCD3] bg-white px-2 text-sm"
                >
                  {compatibleMoveUnits.map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="mov-reason">Alasan / Keterangan *</Label>
              <Textarea
                id="mov-reason"
                rows={2}
                value={moveReason}
                onChange={(e) => setMoveReason(e.target.value)}
                placeholder="Mis. Hasil stok opname sore / pembelian darurat pasar..."
                className="resize-none"
              />
            </div>
            {moveError && <p className="text-xs text-red-600">{moveError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoveOpen(false)}>Batal</Button>
            <Button onClick={handleSubmitMovement} className="bg-[#0B5E3B] text-white hover:bg-[#08492E]">
              Simpan Pergerakan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function InventoryPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-[#52606D]">Memuat persediaan...</div>}>
      <InventoryContent />
    </Suspense>
  );
}
