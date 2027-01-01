'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPlus,
  Eye,
  Info,
  Loader2,
  Sparkles,
  Truck,
} from 'lucide-react';
import { useRasaStore } from '@/store/rasaStore';
import { calculateProcurementPlan, type ProcurementPlanItem } from '@/lib/engine/calculations';
import { SimulatedRuleAiAdapter } from '@/lib/ai/agentAdapter';
import {
  explainProcurementLiveOrFallback,
  formatModelShortName,
  getDailyAiUsage,
  type AiMeta,
} from '@/lib/ai/liveAiClient';
import { addDaysIso, formatDateId, formatQty, formatRupiah } from '@/lib/format';
import { DataTable, type DataTableColumn } from '@/components/shared/DataTable';
import {
  AiRecommendationBadge,
  AvailabilityBadge,
  LeadTimeFitBadge,
} from '@/components/shared/StatusBadges';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

export default function ProcurementPage() {
  const router = useRouter();
  const {
    state,
    setSupplierOverride,
    generateDraftPOs,
    markWalkthroughStep,
    appendAgentLog,
  } = useRasaStore();

  const [includeDraft, setIncludeDraft] = useState(false);
  const [includeSafetyStock, setIncludeSafetyStock] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [drawerItemIngId, setDrawerItemIngId] = useState<string | null>(null);
  const [liveExplanations, setLiveExplanations] = useState<Record<string, { text: string; meta: AiMeta }>>({});
  const [analyzingDrawer, setAnalyzingDrawer] = useState(false);
  const [quotaInfo, setQuotaInfo] = useState<{ count: number; limit: number }>({ count: 0, limit: 50 });

  const plan = useMemo(
    () =>
      calculateProcurementPlan(state, {
        includeDraftSimulation: includeDraft,
        includeSafetyStock,
      }),
    [state, includeDraft, includeSafetyStock]
  );

  useEffect(() => {
    if (drawerItemIngId) {
      markWalkthroughStep('review_procurement_plan');
    }
  }, [drawerItemIngId, markWalkthroughStep]);

  const drawerItem: ProcurementPlanItem | null = useMemo(
    () => plan.items.find((i) => i.ingredient.id === drawerItemIngId) ?? null,
    [plan.items, drawerItemIngId]
  );

  const drawerLiveEntry = drawerItem ? liveExplanations[drawerItem.ingredient.id] : undefined;
  const drawerExplanation = useMemo(() => {
    if (!drawerItem) return '';
    if (drawerLiveEntry) return drawerLiveEntry.text;
    return SimulatedRuleAiAdapter.explainProcurementRecommendation(drawerItem);
  }, [drawerItem, drawerLiveEntry]);

  const handleAnalyzeWithAi = async () => {
    if (!drawerItem) return;
    setAnalyzingDrawer(true);
    try {
      const res = await explainProcurementLiveOrFallback(drawerItem);
      setLiveExplanations((prev) => ({
        ...prev,
        [drawerItem.ingredient.id]: {
          text: res.explanation,
          meta: {
            mode: res.mode,
            modelUsed: res.modelUsed,
            cached: res.cached,
            fallbackReason: res.fallbackReason,
          },
        },
      }));
      setQuotaInfo(getDailyAiUsage());
      appendAgentLog({
        agent: 'procurement_intelligence',
        mode: res.mode,
        summary: `Menjelaskan rekomendasi pengadaan ${drawerItem.ingredient.name}${res.modelUsed ? ` via ${formatModelShortName(res.modelUsed)}` : ''}.`,
        referenceIds: [drawerItem.ingredient.id],
      });
      if (res.mode === 'live_llm') {
        toast.success(res.cached ? 'Menampilkan analisis AI dari cache (0 kuota terpakai).' : 'Analisis trade-off Live AI berhasil diperbarui.');
      } else if (res.fallbackReason) {
        toast.info(res.fallbackReason);
      }
    } finally {
      setAnalyzingDrawer(false);
    }
  };

  const toggleSelect = (ingId: string) => {
    setSelectedIds((prev) =>
      prev.includes(ingId) ? prev.filter((id) => id !== ingId) : [...prev, ingId]
    );
  };

  const toggleSelectAll = () => {
    const eligibleIds = plan.items
      .filter((i) => Boolean(i.selectedOption))
      .map((i) => i.ingredient.id);
    if (selectedIds.length === eligibleIds.length && eligibleIds.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(eligibleIds);
    }
  };

  const selectedEstimatedTotal = useMemo(() => {
    return plan.items
      .filter((i) => selectedIds.includes(i.ingredient.id))
      .reduce((sum, i) => sum + (i.estimatedTotalCost ?? 0), 0);
  }, [plan.items, selectedIds]);

  const handleGenerateDraftPOs = () => {
    const payload = plan.items
      .filter((i) => selectedIds.includes(i.ingredient.id) && i.selectedOption)
      .map((i) => {
        const sel = i.selectedOption!;
        return {
          ingredientId: i.ingredient.id,
          ingredientName: i.ingredient.name,
          supplierId: sel.supplier.id,
          supplierName: sel.supplier.name,
          orderedQty: sel.recommendedQty,
          unit: sel.baseUnit,
          unitPrice: sel.unitPriceInBaseUnit,
          requestedDeliveryDate: addDaysIso(i.earliestProductionDate, -1) < state.referenceDate
            ? state.referenceDate
            : addDaysIso(i.earliestProductionDate, -1),
          sourceOrderIds: i.contributingOrders
            .filter((o) => o.status === 'confirmed')
            .map((o) => o.orderId),
        };
      });

    if (payload.length === 0) {
      toast.error('Pilih minimal satu bahan yang memiliki supplier valid.');
      return;
    }

    const { createdPoIds, skippedDuplicates } = generateDraftPOs(payload);
    setSelectedIds([]);

    if (createdPoIds.length > 0) {
      appendAgentLog({
        agent: 'procurement_intelligence',
        mode: 'simulated_rule_preview',
        summary: `Menyiapkan ${createdPoIds.length} Draft PO (${createdPoIds.join(', ')}) untuk ditinjau manusia.`,
        referenceIds: createdPoIds,
      });
      toast.success(`Berhasil membuat ${createdPoIds.length} Draft PO: ${createdPoIds.join(', ')}`, {
        description:
          skippedDuplicates.length > 0
            ? `Dilewati (sudah ada PO aktif): ${skippedDuplicates.join(', ')}`
            : 'Seluruh Draft PO wajib ditinjau dan disetujui oleh Owner / Manager.',
        action: {
          label: 'Buka PO',
          onClick: () => router.push('/purchase-orders'),
        },
      });
    } else if (skippedDuplicates.length > 0) {
      toast.info('Tidak ada Draft PO baru yang dibuat', {
        description: `Kebutuhan sudah tercakup pada PO aktif: ${skippedDuplicates.join(', ')}`,
      });
    }
  };

  const columns: DataTableColumn<ProcurementPlanItem>[] = [
    {
      key: 'ingredient',
      header: 'Bahan Baku',
      sortValue: (i) => i.ingredient.name,
      render: (i) => (
        <div className="min-w-[165px]">
          <p className="font-semibold text-[#1F2937]">{i.ingredient.name}</p>
          <p className="text-[11px] text-[#52606D]">
            Tenggat: <span className="font-medium text-[#0B5E3B]">{formatDateId(i.earliestProductionDate)}</span> ({i.daysUntilDeadline}h lagi)
          </p>
        </div>
      ),
    },
    {
      key: 'required',
      header: 'Dibutuhkan',
      align: 'right',
      sortValue: (i) => i.totalRequired,
      render: (i) => (
        <div className="text-right tabular-nums">
          <p className="font-medium">{formatQty(i.totalRequired, i.ingredient.baseUnit)}</p>
          {i.draftProvisionalRequired > 0 && (
            <p className="text-[10px] text-amber-700">+{formatQty(i.draftProvisionalRequired)} provisional</p>
          )}
        </div>
      ),
    },
    {
      key: 'allocatable',
      header: 'Stok Fisik',
      align: 'right',
      sortValue: (i) => i.allocatableStock,
      render: (i) => (
        <span className="text-xs text-[#52606D] tabular-nums">
          {formatQty(i.allocatableStock, i.ingredient.baseUnit)}
        </span>
      ),
    },
    {
      key: 'net',
      header: 'Net Requirement',
      align: 'right',
      sortValue: (i) => i.netRequirement,
      render: (i) => (
        <span className="font-bold text-red-700 tabular-nums">
          {formatQty(i.netRequirement, i.ingredient.baseUnit)}
        </span>
      ),
    },
    {
      key: 'buyQty',
      header: 'Saran Beli',
      align: 'right',
      sortValue: (i) => i.recommendedPurchaseQty,
      render: (i) => (
        <div className="text-right tabular-nums">
          <p className="font-semibold text-[#0B5E3B]">
            {formatQty(i.recommendedPurchaseQty, i.ingredient.baseUnit)}
          </p>
          {i.recommendedPurchaseQty > i.netRequirement && (
            <p className="text-[10px] text-[#52606D]">Disesuaikan MOQ</p>
          )}
          {i.alreadyOnOpenPOQty > 0 && (
            <p className="text-[10px] font-medium text-sky-700">
              Ada di PO: {formatQty(i.alreadyOnOpenPOQty)} ({i.openPoIds[0]})
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'supplier',
      header: 'Supplier Terpilih',
      render: (i) => {
        if (!i.selectedOption) {
          return <span className="text-xs font-medium text-red-600">Belum ada supplier</span>;
        }
        const sel = i.selectedOption;
        return (
          <div className="min-w-[180px] space-y-1">
            <select
              value={sel.supplier.id}
              onChange={(e) => {
                setSupplierOverride(i.ingredient.id, e.target.value);
                toast.success(`Supplier ${i.ingredient.name} diperbarui.`);
              }}
              className="h-8 w-full rounded-md border border-[#CFDCD3] bg-white px-2 text-xs text-[#1F2937] focus:border-[#0B5E3B] focus:outline-none"
            >
              {i.supplierOptions.map((opt) => (
                <option key={opt.supplier.id} value={opt.supplier.id}>
                  {opt.supplier.name} — {formatRupiah(opt.unitPriceInBaseUnit)}/{opt.baseUnit} ({opt.supplierProduct.leadTimeDays}h)
                </option>
              ))}
            </select>
            <div className="flex flex-wrap gap-1">
              <LeadTimeFitBadge
                fits={sel.fitsSchedule}
                leadTimeDays={sel.supplierProduct.leadTimeDays}
                daysUntilDeadline={sel.daysUntilDeadline}
              />
              {sel.isStalePrice && (
                <span className="inline-flex items-center gap-0.5 rounded-full border border-orange-300 bg-orange-50 px-1.5 py-0.5 text-[10px] font-medium text-orange-800">
                  <AlertTriangle className="h-2.5 w-2.5" /> Harga Usang
                </span>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: 'cost',
      header: 'Estimasi Biaya',
      align: 'right',
      sortValue: (i) => i.estimatedTotalCost ?? 0,
      render: (i) => (
        <div className="text-right tabular-nums whitespace-nowrap">
          <p className="font-semibold text-[#1F2937]">{formatRupiah(i.estimatedTotalCost)}</p>
          <p className="text-[10px] text-[#52606D]">Estimasi</p>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Transparansi',
      align: 'right',
      render: (i) => (
        <Button
          variant="outline"
          size="xs"
          onClick={() => setDrawerItemIngId(i.ingredient.id)}
          className="border-[#0B5E3B]/30 text-[#0B5E3B] hover:bg-[#E8F5EC]"
        >
          <Eye className="h-3.5 w-3.5" />
          Dasar Hitung
        </Button>
      ),
    },
  ];

  const eligibleAllCount = plan.items.filter((i) => Boolean(i.selectedOption)).length;

  return (
    <div className="space-y-5 pb-20">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <AiRecommendationBadge label="Rekomendasi Pengadaan • Belum Disetujui" />
          </div>
          <h1 className="font-heading text-xl font-bold text-[#1F2937] sm:text-2xl">
            Intelijen Pengadaan (Net Procurement)
          </h1>
          <p className="mt-0.5 text-sm text-[#52606D]">
            Dihitung deterministik dari pesanan Confirmed, resep/BOM, dan stok tersedia. Pilih bahan untuk membuat Draft PO.
          </p>
        </div>
      </div>

      {/* Controls & KPI Strip */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="lg:col-span-5 rounded-xl border border-[#DCE6DF] bg-white p-4 space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#52606D]">
            Cakupan Perhitungan
          </p>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-[#1F2937]">Sertakan Simulasi Order Draft (Provisional)</p>
              <p className="text-[11px] text-[#52606D]">Pratinjau dampak bila pesanan Draft ikut dikonfirmasi</p>
            </div>
            <Switch checked={includeDraft} onCheckedChange={setIncludeDraft} />
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-[#EDF3EE] pt-2.5">
            <div>
              <p className="text-xs font-medium text-[#1F2937]">Tambahkan Safety Stock (Batas Min.)</p>
              <p className="text-[11px] text-[#52606D]">Rumus: (Butuh + Min. Stok) − Stok Fisik</p>
            </div>
            <Switch checked={includeSafetyStock} onCheckedChange={setIncludeSafetyStock} />
          </div>
        </div>

        <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-[#DCE6DF] bg-white p-4">
            <p className="text-xs font-medium text-[#52606D]">Bahan Perlu Dibeli</p>
            <p className="mt-1 font-heading text-2xl font-bold text-[#0B5E3B] tabular-nums">
              {plan.itemsNeedingPurchase}
            </p>
            <p className="mt-0.5 text-[11px] text-[#52606D]">Net requirement &gt; 0</p>
          </div>
          <div className="rounded-xl border border-[#DCE6DF] bg-white p-4">
            <p className="text-xs font-medium text-[#52606D]">Estimasi Total Biaya</p>
            <p className="mt-1 font-heading text-xl font-bold text-[#1F2937] tabular-nums">
              {formatRupiah(plan.totalEstimatedCost)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#52606D]">Estimasi (bukan PO disetujui)</p>
          </div>
          <div className="col-span-2 sm:col-span-1 rounded-xl border border-[#DCE6DF] bg-white p-4">
            <p className="text-xs font-medium text-[#52606D]">Peringatan Data</p>
            <p className="mt-1 font-heading text-2xl font-bold text-amber-700 tabular-nums">
              {plan.leadTimeConflicts + plan.stalePriceWarnings}
            </p>
            <p className="mt-0.5 text-[11px] text-[#52606D]">
              {plan.leadTimeConflicts} lead time • {plan.stalePriceWarnings} harga usang
            </p>
          </div>
        </div>
      </div>

      {/* Global Exceptions Banner */}
      {plan.exceptions.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div className="space-y-1">
            <p className="font-semibold">
              Catatan Validasi Data ({plan.exceptions.length} temuan):
            </p>
            <p>
              Sistem menandai risiko secara transparan agar tidak mengambil keputusan pembelian dari data usang atau supplier yang melewati tenggat.
              Klik <strong>Dasar Hitung</strong> pada baris bahan untuk melihat perbandingan lengkap.
            </p>
          </div>
        </div>
      )}

      {/* Main Net Requirements Table */}
      <DataTable
        data={plan.items}
        columns={columns}
        getRowKey={(i) => i.ingredient.id}
        searchPlaceholder="Cari nama bahan atau supplier..."
        searchFn={(i, q) =>
          i.ingredient.name.toLowerCase().includes(q) ||
          (i.selectedOption?.supplier.name ?? '').toLowerCase().includes(q)
        }
        leadingColumn={{
          header: (
            <input
              type="checkbox"
              aria-label="Pilih semua bahan"
              checked={eligibleAllCount > 0 && selectedIds.length === eligibleAllCount}
              onChange={toggleSelectAll}
              className="h-4 w-4 accent-[#0B5E3B]"
            />
          ),
          render: (i) => (
            <input
              type="checkbox"
              aria-label={`Pilih ${i.ingredient.name}`}
              disabled={!i.selectedOption}
              checked={selectedIds.includes(i.ingredient.id)}
              onChange={() => toggleSelect(i.ingredient.id)}
              className="h-4 w-4 accent-[#0B5E3B]"
            />
          ),
        }}
        emptyIcon={CheckCircle2}
        emptyTitle="Semua kebutuhan bahan terpenuhi"
        emptyDescription="Seluruh kebutuhan bahan baku untuk pesanan Confirmed saat ini sudah tercukupi oleh stok fisik yang tersedia."
        mobileCardRender={(i) => (
          <div className="rounded-xl border border-[#DCE6DF] bg-white p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <input
                  type="checkbox"
                  disabled={!i.selectedOption}
                  checked={selectedIds.includes(i.ingredient.id)}
                  onChange={() => toggleSelect(i.ingredient.id)}
                  className="mt-1 h-4 w-4 accent-[#0B5E3B]"
                />
                <div>
                  <p className="font-semibold text-[#1F2937]">{i.ingredient.name}</p>
                  <p className="text-xs text-[#52606D]">
                    Net: <strong className="text-red-700 tabular-nums">{formatQty(i.netRequirement, i.ingredient.baseUnit)}</strong>
                    {' '}• Beli: <strong className="text-[#0B5E3B] tabular-nums">{formatQty(i.recommendedPurchaseQty, i.ingredient.baseUnit)}</strong>
                  </p>
                </div>
              </div>
              <p className="text-xs font-semibold tabular-nums">{formatRupiah(i.estimatedTotalCost)}</p>
            </div>
            {i.selectedOption && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#52606D] truncate">{i.selectedOption.supplier.name}</span>
                <LeadTimeFitBadge
                  fits={i.selectedOption.fitsSchedule}
                  leadTimeDays={i.selectedOption.supplierProduct.leadTimeDays}
                  daysUntilDeadline={i.selectedOption.daysUntilDeadline}
                />
              </div>
            )}
            <Button
              variant="outline"
              size="sm"
              className="w-full text-[#0B5E3B]"
              onClick={() => setDrawerItemIngId(i.ingredient.id)}
            >
              Lihat Dasar Hitung &amp; Bandingkan Supplier
            </Button>
          </div>
        )}
      />

      {/* Sticky Action Bar for Draft PO Generation */}
      {selectedIds.length > 0 && (
        <div className="fixed right-4 bottom-4 left-4 z-40 mx-auto max-w-3xl rounded-xl border border-[#0B5E3B]/30 bg-[#0B5E3B] p-3.5 text-white shadow-lg flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm">
            <p className="font-semibold tabular-nums">
              {selectedIds.length} bahan dipilih • Estimasi {formatRupiah(selectedEstimatedTotal)}
            </p>
            <p className="text-[11px] text-[#E8F5EC]">
              Item akan dikelompokkan otomatis per supplier menjadi <strong>Draft PO</strong> (wajib persetujuan Owner).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedIds([])}
              className="text-white hover:bg-white/10"
            >
              Batal
            </Button>
            <Button
              size="sm"
              onClick={handleGenerateDraftPOs}
              className="bg-[#7ED957] text-[#0B5E3B] font-semibold hover:bg-[#6ec749]"
            >
              <ClipboardPlus className="h-4 w-4" />
              Buat Draft PO
            </Button>
          </div>
        </div>
      )}

      {/* Explainability & Supplier Comparison Drawer */}
      <Sheet open={Boolean(drawerItem)} onOpenChange={(o) => !o && setDrawerItemIngId(null)}>
        <SheetContent side="right" className="w-full sm:max-w-xl overflow-y-auto bg-white p-5">
          {drawerItem && (
            <div className="space-y-5">
              <SheetHeader className="p-0">
                <AiRecommendationBadge
                  mode={drawerLiveEntry?.meta.mode}
                  modelName={formatModelShortName(drawerLiveEntry?.meta.modelUsed)}
                  cached={drawerLiveEntry?.meta.cached}
                  label="Explainability & Trade-off • Siap Live AI"
                  className="w-fit mb-1"
                />
                <SheetTitle className="font-heading text-lg text-[#1F2937]">
                  {drawerItem.ingredient.name}
                </SheetTitle>
                <SheetDescription>
                  Tenggat produksi terdekat: {formatDateId(drawerItem.earliestProductionDate)} ({drawerItem.daysUntilDeadline} hari lagi)
                </SheetDescription>
              </SheetHeader>

              {/* Soft Mint AI Explanation Block */}
              <div className="rounded-xl border border-[#0B5E3B]/20 bg-[#E8F5EC] p-3.5 text-xs leading-relaxed text-[#1F2937] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-[#0B5E3B]">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Penjelasan Rekomendasi</span>
                  </div>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={analyzingDrawer}
                    onClick={handleAnalyzeWithAi}
                    className="border-[#0B5E3B]/30 bg-white text-[#0B5E3B] hover:bg-[#F8FAF6]"
                  >
                    {analyzingDrawer ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Menganalisis...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3 w-3" />
                        Analisis dengan AI
                      </>
                    )}
                  </Button>
                </div>
                <p>{drawerExplanation}</p>
                {drawerLiveEntry?.meta.fallbackReason && (
                  <p className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-900">
                    {drawerLiveEntry.meta.fallbackReason}
                  </p>
                )}
                {drawerLiveEntry && (
                  <p className="text-[10px] text-[#334E41] tabular-nums">
                    Sumber: {drawerLiveEntry.meta.mode === 'live_llm' ? formatModelShortName(drawerLiveEntry.meta.modelUsed) : 'Fallback Berbasis Aturan'} • Penggunaan API AI hari ini: {quotaInfo.count}/{quotaInfo.limit} req
                  </p>
                )}
              </div>

              <Tabs defaultValue="trace" className="space-y-3">
                <TabsList className="w-full grid grid-cols-2">
                  <TabsTrigger value="trace">Jejak Perhitungan</TabsTrigger>
                  <TabsTrigger value="suppliers">
                    Perbandingan Supplier ({drawerItem.supplierOptions.length})
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="trace" className="space-y-3">
                  {/* Deterministic Summary Box */}
                  <div className="rounded-xl border border-[#DCE6DF] bg-[#F8FAF6] p-3.5 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[#52606D]">Total Kebutuhan (Confirmed{drawerItem.draftProvisionalRequired > 0 ? ' + Draft' : ''})</span>
                      <span className="font-semibold tabular-nums">{formatQty(drawerItem.totalRequired, drawerItem.ingredient.baseUnit)}</span>
                    </div>
                    {drawerItem.safetyStockApplied > 0 && (
                      <div className="flex justify-between">
                        <span className="text-[#52606D]">+ Safety Stock (Batas Min.)</span>
                        <span className="font-semibold tabular-nums">{formatQty(drawerItem.safetyStockApplied, drawerItem.ingredient.baseUnit)}</span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-[#52606D]">− Stok Dapat Dialokasikan (Fisik)</span>
                      <span className="font-semibold tabular-nums">{formatQty(drawerItem.allocatableStock, drawerItem.ingredient.baseUnit)}</span>
                    </div>
                    <div className="flex justify-between border-t border-[#DCE6DF] pt-2 text-sm">
                      <span className="font-semibold text-[#1F2937]">Net Requirement</span>
                      <span className="font-bold text-red-700 tabular-nums">
                        {formatQty(drawerItem.netRequirement, drawerItem.ingredient.baseUnit)}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs text-[#0B5E3B]">
                      <span>Saran Qty Beli (mempertimbangkan MOQ)</span>
                      <span className="font-bold tabular-nums">
                        {formatQty(drawerItem.recommendedPurchaseQty, drawerItem.ingredient.baseUnit)}
                      </span>
                    </div>
                  </div>

                  {/* Contributing Orders */}
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[#1F2937]">
                      Pesanan Pembentuk Demand ({drawerItem.contributingOrders.length})
                    </p>
                    {drawerItem.contributingOrders.map((ord) => (
                      <div key={ord.orderId} className="rounded-lg border border-[#DCE6DF] p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <Link href={`/orders/${ord.orderId}`} className="font-semibold text-[#0B5E3B] hover:underline">
                            {ord.orderId} — {ord.customerName}
                          </Link>
                          <span className="font-semibold tabular-nums">
                            {formatQty(ord.quantity, drawerItem.ingredient.baseUnit)}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#52606D]">
                          Produksi: {formatDateId(ord.productionDate)} • Status: {ord.status === 'draft' ? 'Draft (Provisional)' : 'Confirmed'}
                        </p>
                        {ord.formulaLines.map((line, i) => (
                          <p key={i} className="rounded bg-[#F8FAF6] px-2 py-1 text-[11px] text-[#374151] tabular-nums">
                            {line}
                          </p>
                        ))}
                      </div>
                    ))}
                  </div>
                </TabsContent>

                <TabsContent value="suppliers" className="space-y-2.5">
                  {drawerItem.supplierOptions.map((opt) => {
                    const isSelected = drawerItem.selectedOption?.supplier.id === opt.supplier.id;
                    return (
                      <div
                        key={opt.supplier.id}
                        className={`rounded-xl border p-3.5 space-y-2 ${
                          isSelected ? 'border-[#0B5E3B] bg-[#E8F5EC]/40' : 'border-[#DCE6DF] bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-sm text-[#1F2937] flex items-center gap-1.5">
                              <Truck className="h-3.5 w-3.5 text-[#0B5E3B]" />
                              {opt.supplier.name}
                            </p>
                            <p className="text-xs font-semibold text-[#0B5E3B] tabular-nums">
                              {formatRupiah(opt.unitPriceInBaseUnit)} / {opt.baseUnit}
                              {' '}• Est. {formatRupiah(opt.estimatedCost)}
                            </p>
                          </div>
                          <Button
                            size="xs"
                            variant={isSelected ? 'default' : 'outline'}
                            className={isSelected ? 'bg-[#0B5E3B] text-white' : ''}
                            onClick={() => {
                              setSupplierOverride(drawerItem.ingredient.id, opt.supplier.id);
                              toast.success(`${opt.supplier.name} dipilih untuk ${drawerItem.ingredient.name}.`);
                            }}
                          >
                            {isSelected ? 'Dipilih' : 'Pilih'}
                          </Button>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          <LeadTimeFitBadge
                            fits={opt.fitsSchedule}
                            leadTimeDays={opt.supplierProduct.leadTimeDays}
                            daysUntilDeadline={opt.daysUntilDeadline}
                          />
                          <AvailabilityBadge availability={opt.supplierProduct.availability} />
                          {opt.isStalePrice && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-orange-300 bg-orange-50 px-2 py-0.5 text-[11px] font-medium text-orange-800">
                              <AlertTriangle className="h-3 w-3" /> Harga Usang ({opt.priceAgeDays} hari)
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F8FAF6] px-2.5 py-1.5 text-[11px]">
                          <div>
                            <p className="text-[#52606D]">MOQ</p>
                            <p className="font-semibold tabular-nums">{formatQty(opt.moqInBaseUnit, opt.baseUnit)}</p>
                          </div>
                          <div>
                            <p className="text-[#52606D]">Qty Beli</p>
                            <p className="font-semibold tabular-nums">{formatQty(opt.recommendedQty, opt.baseUnit)}</p>
                          </div>
                          <div>
                            <p className="text-[#52606D]">Tgl Harga</p>
                            <p className="font-semibold tabular-nums">{formatDateId(opt.supplierProduct.priceEffectiveDate)}</p>
                          </div>
                        </div>

                        {opt.disqualificationReason && (
                          <p className="text-[11px] font-medium text-red-700">
                            Alasan tidak direkomendasikan: {opt.disqualificationReason}
                          </p>
                        )}
                      </div>
                    );
                  })}
                  {drawerItem.supplierOptions.length === 0 && (
                    <div className="rounded-lg border border-dashed border-[#CBDACE] p-6 text-center text-xs text-[#52606D]">
                      Belum ada supplier terdaftar untuk bahan ini.{' '}
                      <Link href="/suppliers" className="font-semibold text-[#0B5E3B] underline">
                        Tambahkan di halaman Supplier
                      </Link>
                      .
                    </div>
                  )}
                </TabsContent>
              </Tabs>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
