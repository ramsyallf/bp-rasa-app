'use client';

import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Plus,
  ShoppingBag,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useRasaStore } from '@/store/rasaStore';
import { getOrderReadiness } from '@/lib/engine/calculations';
import { type ExtractedOrderDraft } from '@/lib/ai/agentAdapter';
import {
  extractOrderLiveOrFallback,
  formatModelShortName,
  getDailyAiUsage,
  type AiMeta,
} from '@/lib/ai/liveAiClient';
import { SAMPLE_WA_ORDER_AMBIGUOUS, SAMPLE_WA_ORDER_CLEAR } from '@/data/seedData';
import { addDaysIso, formatDateId, formatQty } from '@/lib/format';
import type { OrderItem, OrderStatus } from '@/types/rasa';
import { DataTable, type DataTableColumn } from '@/components/shared/DataTable';
import { AiRecommendationBadge, OrderStatusBadge } from '@/components/shared/StatusBadges';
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

function OrdersContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { state, inventorySnapshot, createOrder, appendAgentLog } = useRasaStore();

  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Manual Order Dialog
  const [createOpen, setCreateOpen] = useState<boolean>(searchParams.get('create') === '1');
  const [custName, setCustName] = useState('');
  const [prodDate, setProdDate] = useState(addDaysIso(state.referenceDate, 2));
  const [deliveryTime, setDeliveryTime] = useState(`${addDaysIso(state.referenceDate, 2)}T11:00`);
  const [orderItems, setOrderItems] = useState<OrderItem[]>([
    { menuId: state.menus[0]?.id ?? '', quantity: 50 },
  ]);
  const [orderNotes, setOrderNotes] = useState('');
  const [orderStatus, setOrderStatus] = useState<OrderStatus>('draft');
  const [formError, setFormError] = useState('');

  // AI Order Text Extractor Modal (ORD-09 & ORD-10)
  const [aiOpen, setAiOpen] = useState(false);
  const [rawText, setRawText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [extracted, setExtracted] = useState<ExtractedOrderDraft | null>(null);
  const [extractMeta, setExtractMeta] = useState<AiMeta | null>(null);
  const [quotaInfo, setQuotaInfo] = useState<{ count: number; limit: number }>({ count: 0, limit: 50 });
  const [editedExtractCust, setEditedExtractCust] = useState('');
  const [editedExtractDate, setEditedExtractDate] = useState('');
  const [editedExtractTime, setEditedExtractTime] = useState('');
  const [editedExtractItems, setEditedExtractItems] = useState<
    Array<{ menuId: string; quantity: number; rawLabel: string; issue?: string }>
  >([]);

  const filteredOrders = useMemo(() => {
    return state.orders.filter((o) => statusFilter === 'all' || o.status === statusFilter);
  }, [state.orders, statusFilter]);

  const handleSaveOrder = () => {
    if (!custName.trim()) {
      setFormError('Nama pelanggan wajib diisi.');
      return;
    }
    const validItems = orderItems.filter((i) => i.menuId && i.quantity > 0);
    if (validItems.length === 0) {
      setFormError('Tambahkan minimal 1 menu dengan jumlah porsi > 0.');
      return;
    }
    const created = createOrder({
      customerName: custName.trim(),
      orderDate: state.referenceDate,
      productionDate: prodDate,
      deliveryDateTime: deliveryTime || `${prodDate}T11:00`,
      items: validItems,
      notes: orderNotes.trim(),
      status: orderStatus,
      source: 'manual',
    });
    toast.success(
      created.status === 'confirmed'
        ? `Pesanan ${created.id} dikonfirmasi. Stok bahan otomatis dialokasikan.`
        : `Pesanan ${created.id} disimpan sebagai Draft.`
    );
    setCreateOpen(false);
    setCustName('');
    setOrderNotes('');
    setOrderStatus('draft');
    setFormError('');
    router.push(`/orders/${created.id}`);
  };

  const handleRunExtractor = async () => {
    if (!rawText.trim()) {
      toast.error('Tempelkan teks pesanan terlebih dahulu.');
      return;
    }
    setExtracting(true);
    try {
      const response = await extractOrderLiveOrFallback(
        rawText,
        state.menus,
        state.customers,
        state.referenceDate
      );
      const result = response.draft;
      setExtracted(result);
      setExtractMeta({
        mode: response.mode,
        modelUsed: response.modelUsed,
        cached: response.cached,
        fallbackReason: response.fallbackReason,
      });
      setQuotaInfo(getDailyAiUsage());
      setEditedExtractCust(result.customerName);
      setEditedExtractDate(result.productionDate);
      setEditedExtractTime(result.deliveryDateTime);
      setEditedExtractItems(
        result.items.map((it) => ({
          menuId: it.matchedMenuId ?? '',
          quantity: it.quantity ?? 0,
          rawLabel: it.rawMenuText,
          issue: it.issue,
        }))
      );
      appendAgentLog({
        agent: 'order_intelligence',
        mode: response.mode,
        summary: `Mengekstrak draft pesanan dari teks (${result.items.length} item, ${result.ambiguities.length} catatan ambiguitas)${response.modelUsed ? ` via ${formatModelShortName(response.modelUsed)}` : ''}.`,
        referenceIds: [],
      });
    } finally {
      setExtracting(false);
    }
  };

  const handleSaveExtractedDraft = () => {
    if (!editedExtractCust.trim()) {
      toast.error('Nama pelanggan wajib diisi sebelum menyimpan draft.');
      return;
    }
    const valid = editedExtractItems.filter((i) => i.menuId && i.quantity > 0);
    if (valid.length === 0) {
      toast.error('Pilih menu katalog & pastikan porsi > 0 untuk minimal 1 item.');
      return;
    }
    const created = createOrder({
      customerName: editedExtractCust.trim(),
      orderDate: state.referenceDate,
      productionDate: editedExtractDate || addDaysIso(state.referenceDate, 2),
      deliveryDateTime: editedExtractTime || `${editedExtractDate}T11:00`,
      items: valid.map((v) => ({ menuId: v.menuId, quantity: v.quantity })),
      notes: extracted?.notes ?? 'Draft dari ekstraksi teks (Simulasi AI).',
      status: 'draft', // NEVER auto-confirm AI-extracted orders!
      source: 'ai_extracted_draft',
    });
    toast.success(`Draft pesanan ${created.id} dibuat dari hasil ekstraksi. Tinjau sebelum konfirmasi.`);
    setAiOpen(false);
    setExtracted(null);
    setRawText('');
    router.push(`/orders/${created.id}`);
  };

  const columns: DataTableColumn<(typeof state.orders)[number]>[] = [
    {
      key: 'id',
      header: 'Order ID',
      sortValue: (o) => o.id,
      render: (o) => (
        <div className="whitespace-nowrap">
          <Link href={`/orders/${o.id}`} className="font-semibold text-[#0B5E3B] hover:underline">
            {o.id}
          </Link>
          {o.source === 'ai_extracted_draft' && (
            <p className="text-[10px] font-medium text-[#0B5E3B]">Draft dari Simulasi AI</p>
          )}
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Pelanggan',
      sortValue: (o) => o.customerName,
      render: (o) => (
        <div className="min-w-[160px]">
          <p className="font-medium text-[#1F2937]">{o.customerName}</p>
          <p className="truncate text-xs text-[#52606D] max-w-[230px]">
            {o.items
              .map((it) => `${it.quantity}× ${state.menus.find((m) => m.id === it.menuId)?.name ?? it.menuId}`)
              .join(', ')}
          </p>
        </div>
      ),
    },
    {
      key: 'prodDate',
      header: 'Tgl Produksi',
      sortValue: (o) => o.productionDate,
      render: (o) => (
        <span className="text-xs whitespace-nowrap tabular-nums">
          {formatDateId(o.productionDate)}
        </span>
      ),
    },
    {
      key: 'portions',
      header: 'Total Porsi',
      align: 'right',
      sortValue: (o) => o.items.reduce((s, i) => s + i.quantity, 0),
      render: (o) => (
        <span className="font-semibold tabular-nums">
          {formatQty(o.items.reduce((s, i) => s + i.quantity, 0))} porsi
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (o) => o.status,
      render: (o) => <OrderStatusBadge status={o.status} />,
    },
    {
      key: 'readiness',
      header: 'Kesiapan Bahan',
      render: (o) => {
        const rd = getOrderReadiness(o, inventorySnapshot, state.menus, state.recipes, state.ingredients);
        const color =
          rd.status === 'ready'
            ? 'text-[#0B5E3B]'
            : rd.status === 'shortage' || rd.status === 'missing_recipe'
            ? 'text-red-700 font-medium'
            : rd.status === 'provisional'
            ? 'text-amber-700'
            : 'text-[#52606D]';
        return <span className={`text-xs whitespace-nowrap ${color}`}>{rd.message}</span>;
      },
    },
    {
      key: 'actions',
      header: 'Aksi',
      align: 'right',
      render: (o) => (
        <Link href={`/orders/${o.id}`}>
          <Button variant="outline" size="xs">
            Detail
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
            Pesanan Katering
          </h1>
          <p className="mt-0.5 text-sm text-[#52606D]">
            Pesanan berstatus <strong>Confirmed</strong> otomatis mengalokasikan stok dan membentuk kebutuhan pengadaan.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setQuotaInfo(getDailyAiUsage());
              setAiOpen(true);
            }}
            className="border-[#0B5E3B]/30 bg-[#E8F5EC] text-[#0B5E3B] hover:bg-[#d7eee0]"
          >
            <Sparkles className="h-4 w-4" />
            Ekstrak Teks WA (AI)
          </Button>
          <Button
            size="sm"
            onClick={() => setCreateOpen(true)}
            className="bg-[#0B5E3B] text-white hover:bg-[#08492E]"
          >
            <Plus className="h-4 w-4" />
            Pesanan Baru
          </Button>
        </div>
      </div>

      <DataTable
        data={filteredOrders}
        columns={columns}
        getRowKey={(o) => o.id}
        searchPlaceholder="Cari ID pesanan atau nama pelanggan..."
        searchFn={(o, q) =>
          o.id.toLowerCase().includes(q) || o.customerName.toLowerCase().includes(q)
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
            <option value="draft">Draft</option>
            <option value="confirmed">Confirmed</option>
            <option value="in_production">In Production</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        }
        emptyIcon={ShoppingBag}
        emptyTitle="Belum ada pesanan katering"
        emptyDescription="Catat pesanan baru secara manual atau ekstrak dari teks pesan pelanggan."
        emptyActionLabel="Buat Pesanan Baru"
        onEmptyAction={() => setCreateOpen(true)}
        mobileCardRender={(o) => {
          const totalPortions = o.items.reduce((s, i) => s + i.quantity, 0);
          return (
            <Link
              href={`/orders/${o.id}`}
              className="block rounded-xl border border-[#DCE6DF] bg-white p-3.5 space-y-2 hover:border-[#0B5E3B]"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#0B5E3B] text-sm">{o.id}</p>
                  <p className="font-medium text-[#1F2937] text-sm">{o.customerName}</p>
                </div>
                <OrderStatusBadge status={o.status} />
              </div>
              <div className="flex items-center justify-between text-xs text-[#52606D] tabular-nums">
                <span>Produksi: {formatDateId(o.productionDate)}</span>
                <span className="font-semibold text-[#1F2937]">{totalPortions} porsi</span>
              </div>
            </Link>
          );
        }}
      />

      {/* Manual Create Order Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto bg-white">
          <DialogHeader>
            <DialogTitle className="font-heading">Buat Pesanan Katering Baru</DialogTitle>
            <DialogDescription>
              Pilih pelanggan, jadwal produksi, serta satu atau lebih menu. Status Draft tidak mengunci stok hingga dikonfirmasi.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="ord-cust">Nama Pelanggan / Organisasi *</Label>
              <Input
                id="ord-cust"
                list="customer-suggestions"
                value={custName}
                onChange={(e) => setCustName(e.target.value)}
                placeholder="Mis. PT Maju Bersama Surabaya"
              />
              <datalist id="customer-suggestions">
                {state.customers.map((c) => (
                  <option key={c.id} value={c.name} />
                ))}
              </datalist>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="ord-prod">Tanggal Produksi *</Label>
                <Input
                  id="ord-prod"
                  type="date"
                  value={prodDate}
                  onChange={(e) => {
                    setProdDate(e.target.value);
                    setDeliveryTime(`${e.target.value}T11:00`);
                  }}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ord-deliv">Waktu Pengiriman</Label>
                <Input
                  id="ord-deliv"
                  type="datetime-local"
                  value={deliveryTime}
                  onChange={(e) => setDeliveryTime(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Daftar Menu *</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() =>
                    setOrderItems((prev) => [...prev, { menuId: state.menus[0]?.id ?? '', quantity: 50 }])
                  }
                >
                  <Plus className="h-3 w-3" /> Tambah Menu
                </Button>
              </div>
              {orderItems.map((it, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <select
                    value={it.menuId}
                    onChange={(e) =>
                      setOrderItems((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, menuId: e.target.value } : row))
                      )
                    }
                    className="h-9 flex-1 rounded-md border border-[#CFDCD3] bg-white px-2 text-sm"
                  >
                    {state.menus.filter((m) => m.isActive).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} {!state.recipes.some((r) => r.menuId === m.id) ? '(Belum ada resep)' : ''}
                      </option>
                    ))}
                  </select>
                  <Input
                    type="number"
                    min="1"
                    value={it.quantity}
                    onChange={(e) =>
                      setOrderItems((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, quantity: Number(e.target.value) } : row))
                      )
                    }
                    className="h-9 w-24 tabular-nums"
                    placeholder="Porsi"
                  />
                  {orderItems.length > 1 && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => setOrderItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
            <div className="space-y-1">
              <Label htmlFor="ord-status">Simpan Sebagai</Label>
              <select
                id="ord-status"
                value={orderStatus}
                onChange={(e) => setOrderStatus(e.target.value as OrderStatus)}
                className="h-9 w-full rounded-md border border-[#CFDCD3] bg-white px-2 text-sm"
              >
                <option value="draft">Draft (belum mengunci stok)</option>
                <option value="confirmed">Confirmed (otomatis alokasikan stok)</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="ord-notes">Catatan Khusus</Label>
              <Textarea
                id="ord-notes"
                rows={2}
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
                className="resize-none"
                placeholder="Instruksi pengiriman, tingkat kepedasan, dll."
              />
            </div>
            {formError && <p className="text-xs text-red-600">{formError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Batal</Button>
            <Button onClick={handleSaveOrder} className="bg-[#0B5E3B] text-white hover:bg-[#08492E]">
              Simpan Pesanan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* AI Order Text Extractor Dialog (ORD-09 & ORD-10) */}
      <Dialog open={aiOpen} onOpenChange={setAiOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[92vh] overflow-y-auto bg-white">
          <DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1 pr-8">
              <AiRecommendationBadge
                mode={extractMeta?.mode}
                modelName={formatModelShortName(extractMeta?.modelUsed)}
                cached={extractMeta?.cached}
                label="Order Intelligence • On-Demand Gemma 4"
              />
              <span className="text-[11px] text-[#52606D] tabular-nums">
                Kuota AI lokal hari ini: {quotaInfo.count}/{quotaInfo.limit} req
              </span>
            </div>
            <DialogTitle className="font-heading">Ekstrak Pesanan dari Teks Pelanggan</DialogTitle>
            <DialogDescription>
              Tempel teks chat WhatsApp atau email pesanan. Hasil ekstraksi selalu disimpan sebagai{' '}
              <strong>Draft</strong> dan wajib dikonfirmasi manusia bila ada ambiguitas.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-[#52606D]">Coba contoh teks:</span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  setRawText(SAMPLE_WA_ORDER_CLEAR);
                  setExtracted(null);
                }}
              >
                Contoh 1: Pesanan Jelas
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  setRawText(SAMPLE_WA_ORDER_AMBIGUOUS);
                  setExtracted(null);
                }}
              >
                Contoh 2: Ambigu &amp; Menu Baru
              </Button>
            </div>

            <Textarea
              rows={5}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Tempel pesan WhatsApp pelanggan di sini..."
              className="font-sans text-sm"
            />

            <Button
              onClick={handleRunExtractor}
              disabled={extracting || !rawText.trim()}
              className="bg-[#0B5E3B] text-white hover:bg-[#08492E]"
            >
              {extracting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Mengekstrak Informasi...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Jalankan Ekstraksi Draft
                </>
              )}
            </Button>

            {extracted && (
              <div className="space-y-3 rounded-xl border border-[#0B5E3B]/25 bg-[#E8F5EC]/60 p-4">
                {extractMeta?.fallbackReason && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                    <strong>Mode Fallback Simulasi:</strong> {extractMeta.fallbackReason}
                  </p>
                )}
                <div className="flex items-center justify-between">
                  <p className="font-heading text-sm font-semibold text-[#0B5E3B]">
                    Hasil Ekstraksi Terstruktur (Periksa Sebelum Simpan)
                  </p>
                  {extracted.ambiguities.length === 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-[#0B5E3B]">
                      <CheckCircle2 className="h-3 w-3" /> Siap Disimpan sebagai Draft
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                      <AlertTriangle className="h-3 w-3" /> {extracted.ambiguities.length} Hal Perlu Konfirmasi
                    </span>
                  )}
                </div>

                {extracted.ambiguities.length > 0 && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900 space-y-1">
                    <p className="font-semibold">Tanda Ambiguitas / Data Kurang:</p>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {extracted.ambiguities.map((a, idx) => (
                        <li key={idx}>{a}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label className="text-xs">Pelanggan</Label>
                    <Input
                      value={editedExtractCust}
                      onChange={(e) => setEditedExtractCust(e.target.value)}
                      className="bg-white h-9"
                      placeholder="Lengkapi nama pelanggan"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Tanggal Produksi</Label>
                    <Input
                      type="date"
                      value={editedExtractDate}
                      onChange={(e) => setEditedExtractDate(e.target.value)}
                      className="bg-white h-9"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-xs">Menu &amp; Jumlah Porsi</Label>
                  {editedExtractItems.map((it, idx) => (
                    <div
                      key={idx}
                      className={`rounded-lg border bg-white p-2.5 space-y-1.5 ${it.issue || !it.menuId ? 'border-amber-300' : 'border-[#DCE6DF]'}`}
                    >
                      <p className="text-[11px] text-[#52606D]">
                        Teks asli: <strong className="text-[#1F2937]">&ldquo;{it.rawLabel}&rdquo;</strong>
                      </p>
                      <div className="flex items-center gap-2">
                        <select
                          value={it.menuId}
                          onChange={(e) =>
                            setEditedExtractItems((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, menuId: e.target.value } : row))
                            )
                          }
                          className="h-8 flex-1 rounded border border-[#CFDCD3] bg-white px-2 text-xs"
                        >
                          <option value="">-- Pilih menu katalog --</option>
                          {state.menus.map((m) => (
                            <option key={m.id} value={m.id}>{m.name}</option>
                          ))}
                        </select>
                        <Input
                          type="number"
                          min="1"
                          value={it.quantity || ''}
                          onChange={(e) =>
                            setEditedExtractItems((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, quantity: Number(e.target.value) } : row))
                            )
                          }
                          placeholder="Porsi"
                          className="h-8 w-20 text-xs tabular-nums"
                        />
                      </div>
                      {it.issue && <p className="text-[11px] text-amber-700">{it.issue}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setAiOpen(false)}>Tutup</Button>
            {extracted && (
              <Button onClick={handleSaveExtractedDraft} className="bg-[#0B5E3B] text-white hover:bg-[#08492E]">
                Simpan sebagai Draft Pesanan
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function OrdersPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-[#52606D]">Memuat daftar pesanan...</div>}>
      <OrdersContent />
    </Suspense>
  );
}
