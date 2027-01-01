'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CalendarClock,
  ClipboardCheck,
  Loader2,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import { useRasaStore } from '@/store/rasaStore';
import { getOrderReadiness } from '@/lib/engine/calculations';
import { SimulatedRuleAiAdapter, type OperationalInsight } from '@/lib/ai/agentAdapter';
import {
  formatModelShortName,
  generateInsightsLiveOrFallback,
  getDailyAiUsage,
  type AiMeta,
} from '@/lib/ai/liveAiClient';
import { formatDateId, formatDateTimeId, formatQty, formatRupiah } from '@/lib/format';
import { AiRecommendationBadge, OrderStatusBadge } from '@/components/shared/StatusBadges';
import { Button } from '@/components/ui/button';

export default function DashboardPage() {
  const { state, inventorySnapshot, defaultProcurementPlan, pendingApprovalCount, appendAgentLog } = useRasaStore();

  const [liveInsights, setLiveInsights] = useState<OperationalInsight[] | null>(null);
  const [insightMeta, setInsightMeta] = useState<AiMeta | null>(null);
  const [refreshingInsights, setRefreshingInsights] = useState(false);
  const [quotaInfo, setQuotaInfo] = useState<{ count: number; limit: number }>({ count: 0, limit: 50 });

  const activeOrders = useMemo(
    () =>
      state.orders
        .filter((o) => o.status === 'confirmed' || o.status === 'in_production')
        .sort((a, b) => a.productionDate.localeCompare(b.productionDate)),
    [state.orders]
  );

  const draftOrdersCount = state.orders.filter((o) => o.status === 'draft').length;
  const totalActivePortions = activeOrders.reduce(
    (sum, o) => sum + o.items.reduce((s, i) => s + i.quantity, 0),
    0
  );

  const defaultInsights = useMemo(
    () =>
      SimulatedRuleAiAdapter.generateOperationalInsights({
        snapshot: inventorySnapshot,
        plan: defaultProcurementPlan,
        wasteRecords: state.wasteRecords,
        purchaseOrders: state.purchaseOrders,
        referenceDate: state.referenceDate,
      }),
    [inventorySnapshot, defaultProcurementPlan, state.wasteRecords, state.purchaseOrders, state.referenceDate]
  );

  const insights = liveInsights ?? defaultInsights;

  const handleRefreshAiInsights = async () => {
    setRefreshingInsights(true);
    try {
      const res = await generateInsightsLiveOrFallback({
        snapshot: inventorySnapshot,
        plan: defaultProcurementPlan,
        wasteRecords: state.wasteRecords,
        purchaseOrders: state.purchaseOrders,
        referenceDate: state.referenceDate,
      });
      setLiveInsights(res.insights);
      setInsightMeta({
        mode: res.mode,
        modelUsed: res.modelUsed,
        cached: res.cached,
        fallbackReason: res.fallbackReason,
      });
      setQuotaInfo(getDailyAiUsage());
      appendAgentLog({
        agent: 'inventory_intelligence',
        mode: res.mode,
        summary: `Merangkum ${res.insights.length} insight operasional dashboard${res.modelUsed ? ` via ${formatModelShortName(res.modelUsed)}` : ''}.`,
        referenceIds: [],
      });
      if (res.mode === 'live_llm') {
        toast.success(
          res.cached
            ? 'Insight AI dimuat dari cache (0 kuota terpakai).'
            : `Insight diperbarui oleh Live AI (${formatModelShortName(res.modelUsed)}).`
        );
      } else if (res.fallbackReason) {
        toast.info(res.fallbackReason);
      }
    } finally {
      setRefreshingInsights(false);
    }
  };

  const recentActivities = useMemo(() => {
    const movs = state.inventoryMovements.slice(0, 4).map((m) => ({
      id: m.id,
      timestamp: m.createdAt,
      title: `${state.ingredients.find((i) => i.id === m.ingredientId)?.name ?? m.ingredientId} (${m.quantityDelta > 0 ? '+' : ''}${formatQty(m.quantityDelta, m.unit)})`,
      detail: m.reason,
      href: '/inventory?tab=movements',
    }));
    const poLogs = state.purchaseOrders
      .flatMap((po) =>
        po.auditHistory.map((a) => ({
          id: `${po.id}-${a.id}`,
          timestamp: a.timestamp,
          title: `${po.id} — ${a.actorName}`,
          detail: a.note,
          href: `/purchase-orders/${po.id}`,
        }))
      )
      .slice(0, 6);

    return [...movs, ...poLogs]
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, 6);
  }, [state.inventoryMovements, state.ingredients, state.purchaseOrders]);

  const urgentAlerts = useMemo(() => {
    const list: Array<{ id: string; severity: 'critical' | 'warning'; title: string; href: string }> = [];
    for (const s of inventorySnapshot.list.filter((x) => x.isDeficit).slice(0, 3)) {
      list.push({
        id: `def-${s.ingredient.id}`,
        severity: 'critical',
        title: `${s.ingredient.name} kurang ${formatQty(s.shortfall, s.ingredient.baseUnit)} untuk pesanan Confirmed`,
        href: '/procurement',
      });
    }
    if (pendingApprovalCount > 0) {
      list.push({
        id: 'po-pending',
        severity: 'warning',
        title: `${pendingApprovalCount} Purchase Order menunggu persetujuan Owner`,
        href: '/purchase-orders?status=pending_approval',
      });
    }
    for (const po of state.purchaseOrders.filter((p) => p.isOutdated)) {
      list.push({
        id: `out-${po.id}`,
        severity: 'warning',
        title: `${po.id} perlu dihitung ulang (${po.outdatedReason ?? 'data hulu berubah'})`,
        href: `/purchase-orders/${po.id}`,
      });
    }
    if (defaultProcurementPlan.stalePriceWarnings > 0) {
      list.push({
        id: 'stale-price',
        severity: 'warning',
        title: `${defaultProcurementPlan.stalePriceWarnings} harga supplier berusia >30 hari`,
        href: '/suppliers',
      });
    }
    return list.slice(0, 5);
  }, [inventorySnapshot.list, pendingApprovalCount, state.purchaseOrders, defaultProcurementPlan.stalePriceWarnings]);

  return (
    <div className="space-y-5">
      {/* Page Title */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-heading text-xl font-bold text-[#1F2937] sm:text-2xl">
            Ringkasan Operasional
          </h1>
          <p className="mt-0.5 text-sm text-[#52606D]">
            From Every Order to Smarter Purchasing — seluruh angka ditarik langsung dari catatan aplikasi.
          </p>
        </div>
        <Link href="/procurement">
          <Button size="sm" className="bg-[#0B5E3B] text-white hover:bg-[#08492E]">
            <Sparkles className="h-4 w-4" />
            Buka Intelijen Pengadaan
          </Button>
        </Link>
      </div>

      {/* 4 Live KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Link
          href="/orders"
          className="group rounded-xl border border-[#DCE6DF] bg-white p-4 transition-colors hover:border-[#0B5E3B]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#52606D]">Pesanan Aktif &amp; Porsi</span>
            <ShoppingBag className="h-4 w-4 text-[#0B5E3B]" />
          </div>
          <p className="mt-2 font-heading text-2xl font-bold text-[#1F2937] tabular-nums">
            {activeOrders.length} <span className="text-sm font-medium text-[#52606D]">pesanan</span>
          </p>
          <p className="mt-1 text-xs text-[#52606D] tabular-nums">
            Total <strong className="text-[#0B5E3B]">{formatQty(totalActivePortions)} porsi</strong> aktif
            {draftOrdersCount > 0 ? ` • ${draftOrdersCount} draft` : ''}
          </p>
        </Link>

        <Link
          href="/inventory?filter=low"
          className="group rounded-xl border border-[#DCE6DF] bg-white p-4 transition-colors hover:border-[#0B5E3B]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#52606D]">Bahan Stok Rendah / Defisit</span>
            <Boxes className="h-4 w-4 text-red-600" />
          </div>
          <p className="mt-2 font-heading text-2xl font-bold text-red-700 tabular-nums">
            {inventorySnapshot.lowStockCount} <span className="text-sm font-medium text-[#52606D]">bahan</span>
          </p>
          <p className="mt-1 text-xs text-[#52606D] tabular-nums">
            {inventorySnapshot.deficitCount} defisit order • {inventorySnapshot.expiringSoonCount} expiry ≤ 3 hari
          </p>
        </Link>

        <Link
          href="/procurement"
          className="group rounded-xl border border-[#DCE6DF] bg-white p-4 transition-colors hover:border-[#0B5E3B]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#52606D]">Kebutuhan Pengadaan</span>
            <Sparkles className="h-4 w-4 text-[#0B5E3B]" />
          </div>
          <p className="mt-2 font-heading text-2xl font-bold text-[#0B5E3B] tabular-nums">
            {defaultProcurementPlan.itemsNeedingPurchase} <span className="text-sm font-medium text-[#52606D]">bahan</span>
          </p>
          <p className="mt-1 text-xs text-[#52606D] tabular-nums">
            Estimasi biaya: <strong className="text-[#1F2937]">{formatRupiah(defaultProcurementPlan.totalEstimatedCost)}</strong>
          </p>
        </Link>

        <Link
          href="/purchase-orders?status=pending_approval"
          className="group rounded-xl border border-[#DCE6DF] bg-white p-4 transition-colors hover:border-[#0B5E3B]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#52606D]">PO Menunggu Approval</span>
            <ClipboardCheck className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 font-heading text-2xl font-bold text-amber-700 tabular-nums">
            {pendingApprovalCount} <span className="text-sm font-medium text-[#52606D]">PO</span>
          </p>
          <p className="mt-1 text-xs text-[#52606D]">
            Wajib persetujuan Owner / Manager
          </p>
        </Link>
      </div>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Upcoming Production Schedule */}
        <div className="lg:col-span-2 rounded-xl border border-[#DCE6DF] bg-white p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-[#0B5E3B]" />
              <h2 className="font-heading text-sm font-semibold text-[#1F2937]">
                Jadwal Produksi &amp; Pengiriman Terdekat
              </h2>
            </div>
            <Link href="/orders" className="text-xs font-medium text-[#0B5E3B] hover:underline">
              Lihat Semua
            </Link>
          </div>

          <div className="space-y-2.5">
            {activeOrders.map((ord) => {
              const total = ord.items.reduce((s, i) => s + i.quantity, 0);
              const readiness = getOrderReadiness(
                ord,
                inventorySnapshot,
                state.menus,
                state.recipes,
                state.ingredients
              );
              return (
                <Link
                  key={ord.id}
                  href={`/orders/${ord.id}`}
                  className="flex flex-col gap-2 rounded-lg border border-[#EDF3EE] bg-[#F8FAF6] p-3 transition-colors hover:border-[#0B5E3B]/40 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-[#0B5E3B]">{ord.id}</span>
                      <OrderStatusBadge status={ord.status} />
                    </div>
                    <p className="mt-0.5 truncate text-sm font-medium text-[#1F2937]">{ord.customerName}</p>
                    <p className="text-xs text-[#52606D] tabular-nums">
                      Produksi: {formatDateId(ord.productionDate)} • {total} porsi
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                        readiness.status === 'ready'
                          ? 'border-[#7ED957]/60 bg-[#E8F5EC] text-[#0B5E3B]'
                          : 'border-red-200 bg-red-50 text-red-700'
                      }`}
                    >
                      {readiness.message}
                    </span>
                    <ArrowRight className="h-4 w-4 text-[#88A092]" />
                  </div>
                </Link>
              );
            })}
            {activeOrders.length === 0 && (
              <p className="rounded-lg border border-dashed border-[#CBDACE] p-6 text-center text-xs text-[#52606D]">
                Belum ada pesanan aktif yang terjadwal.
              </p>
            )}
          </div>
        </div>

        {/* Actionable Alerts */}
        <div className="rounded-xl border border-[#DCE6DF] bg-white p-4 space-y-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <h2 className="font-heading text-sm font-semibold text-[#1F2937]">
              Peringatan Operasional
            </h2>
          </div>
          <div className="space-y-2">
            {urgentAlerts.map((al) => (
              <Link
                key={al.id}
                href={al.href}
                className={`block rounded-lg border px-3 py-2.5 text-xs transition-colors ${
                  al.severity === 'critical'
                    ? 'border-red-200 bg-red-50 text-red-900 hover:bg-red-100/70'
                    : 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100/70'
                }`}
              >
                <p className="font-medium leading-snug">{al.title}</p>
              </Link>
            ))}
            {urgentAlerts.length === 0 && (
              <p className="rounded-lg bg-[#E8F5EC] px-3 py-4 text-center text-xs text-[#0B5E3B]">
                Tidak ada peringatan kritis saat ini.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* AI Operational Insights Panel (Soft Mint) */}
      <div className="rounded-xl border border-[#0B5E3B]/20 bg-[#E8F5EC] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <AiRecommendationBadge
              mode={insightMeta?.mode}
              modelName={formatModelShortName(insightMeta?.modelUsed)}
              cached={insightMeta?.cached}
              label="Insight Operasional • Berbasis Aturan (Siap Live AI)"
            />
            {insightMeta && (
              <span className="text-[11px] text-[#334E41] tabular-nums">
                Penggunaan API AI hari ini: {quotaInfo.count}/{quotaInfo.limit} req
              </span>
            )}
          </div>
          <Button
            size="xs"
            variant="outline"
            disabled={refreshingInsights}
            onClick={handleRefreshAiInsights}
            className="border-[#0B5E3B]/30 bg-white text-[#0B5E3B] hover:bg-[#F8FAF6]"
          >
            {refreshingInsights ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Menganalisis...
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                Perbarui Analisis AI
              </>
            )}
          </Button>
        </div>
        {insightMeta?.fallbackReason && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-900">
            <strong>Fallback Berbasis Aturan:</strong> {insightMeta.fallbackReason}
          </p>
        )}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {insights.map((ins) => (
            <div key={ins.id} className="flex flex-col justify-between rounded-xl border border-[#0B5E3B]/15 bg-white p-3.5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-heading text-sm font-semibold text-[#1F2937]">{ins.title}</h3>
                  <span className="rounded bg-[#F4F8F5] px-1.5 py-0.5 text-[10px] font-medium text-[#0B5E3B] whitespace-nowrap">
                    {ins.agentLabel}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#52606D]">{ins.description}</p>
                <ul className="mt-2 space-y-1 text-[11px] text-[#374151]">
                  {ins.supportingFacts.slice(0, 3).map((fact, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0B5E3B]" />
                      <span>{fact}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Link
                href={ins.actionHref}
                className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#0B5E3B] hover:underline"
              >
                {ins.actionLabel}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          ))}
        </div>
      </div>

      {/* Recent Operational Activity */}
      <div className="rounded-xl border border-[#DCE6DF] bg-white p-4 space-y-3">
        <h2 className="font-heading text-sm font-semibold text-[#1F2937]">Aktivitas Operasional Terbaru</h2>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {recentActivities.map((act) => (
            <Link
              key={act.id}
              href={act.href}
              className="flex items-start justify-between gap-3 rounded-lg border border-[#EDF3EE] bg-[#F8FAF6] px-3 py-2.5 text-xs hover:border-[#0B5E3B]/30"
            >
              <div className="min-w-0">
                <p className="font-semibold text-[#1F2937] truncate">{act.title}</p>
                <p className="text-[#52606D] line-clamp-1">{act.detail}</p>
              </div>
              <span className="text-[10px] text-[#64748B] whitespace-nowrap tabular-nums">
                {formatDateTimeId(act.timestamp)}
              </span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
