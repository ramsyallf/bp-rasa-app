'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Edit3, PackagePlus, Phone, Plus, Truck } from 'lucide-react';
import { useRasaStore } from '@/store/rasaStore';
import { isPriceStale } from '@/lib/engine/calculations';
import { formatDateId, formatQty, formatRupiah } from '@/lib/format';
import type { Supplier, SupplierAvailability, SupplierProduct, Unit } from '@/types/rasa';
import { DataTable, type DataTableColumn } from '@/components/shared/DataTable';
import { AvailabilityBadge } from '@/components/shared/StatusBadges';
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

export default function SuppliersPage() {
  const { state, createSupplier, updateSupplier, upsertSupplierProduct } = useRasaStore();

  // Supplier Dialog
  const [supDialogOpen, setSupDialogOpen] = useState(false);
  const [editingSupId, setEditingSupId] = useState<string | null>(null);
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supArea, setSupArea] = useState('');
  const [supNote, setSupNote] = useState('');
  const [supActive, setSupActive] = useState(true);
  const [supError, setSupError] = useState('');

  // Detail Drawer
  const [selectedSupId, setSelectedSupId] = useState<string | null>(null);
  const selectedSupplier = useMemo(
    () => state.suppliers.find((s) => s.id === selectedSupId) ?? null,
    [state.suppliers, selectedSupId]
  );

  // Product Form Dialog
  const [prodDialogOpen, setProdDialogOpen] = useState(false);
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [prodIngId, setProdIngId] = useState(state.ingredients[0]?.id ?? '');
  const [prodPrice, setProdPrice] = useState('');
  const [prodUnit, setProdUnit] = useState<Unit>('kg');
  const [prodEffectiveDate, setProdEffectiveDate] = useState(state.referenceDate);
  const [prodLeadTime, setProdLeadTime] = useState('1');
  const [prodMoq, setProdMoq] = useState('1');
  const [prodAvail, setProdAvail] = useState<SupplierAvailability>('available');
  const [prodNote, setProdNote] = useState('');
  const [prodError, setProdError] = useState('');

  const openCreateSupplier = () => {
    setEditingSupId(null);
    setSupName('');
    setSupContact('');
    setSupPhone('');
    setSupArea('Surabaya');
    setSupNote('');
    setSupActive(true);
    setSupError('');
    setSupDialogOpen(true);
  };

  const openEditSupplier = (s: Supplier) => {
    setEditingSupId(s.id);
    setSupName(s.name);
    setSupContact(s.contactPerson);
    setSupPhone(s.phone);
    setSupArea(s.serviceArea);
    setSupNote(s.reliabilityNote);
    setSupActive(s.isActive);
    setSupError('');
    setSupDialogOpen(true);
  };

  const handleSaveSupplier = () => {
    if (!supName.trim() || !supPhone.trim()) {
      setSupError('Nama supplier dan nomor kontak wajib diisi.');
      return;
    }
    if (editingSupId) {
      updateSupplier(editingSupId, {
        name: supName.trim(),
        contactPerson: supContact.trim() || '-',
        phone: supPhone.trim(),
        serviceArea: supArea.trim() || '-',
        reliabilityNote: supNote.trim(),
        isActive: supActive,
      });
      toast.success(`Data supplier "${supName.trim()}" berhasil diperbarui.`);
    } else {
      createSupplier({
        name: supName.trim(),
        contactPerson: supContact.trim() || '-',
        phone: supPhone.trim(),
        serviceArea: supArea.trim() || '-',
        reliabilityNote: supNote.trim(),
        isActive: supActive,
      });
      toast.success(`Supplier "${supName.trim()}" berhasil didaftarkan.`);
    }
    setSupDialogOpen(false);
  };

  const openAddProduct = (supplierId: string) => {
    setSelectedSupId(supplierId);
    setEditingProdId(null);
    const firstIng = state.ingredients[0];
    setProdIngId(firstIng?.id ?? '');
    setProdUnit(firstIng?.baseUnit ?? 'kg');
    setProdPrice('');
    setProdEffectiveDate(state.referenceDate);
    setProdLeadTime('1');
    setProdMoq('1');
    setProdAvail('available');
    setProdNote('');
    setProdError('');
    setProdDialogOpen(true);
  };

  const openEditProduct = (sp: SupplierProduct) => {
    setEditingProdId(sp.id);
    setProdIngId(sp.ingredientId);
    setProdPrice(String(sp.pricePerUnit));
    setProdUnit(sp.unit);
    setProdEffectiveDate(sp.priceEffectiveDate);
    setProdLeadTime(String(sp.leadTimeDays));
    setProdMoq(String(sp.moq));
    setProdAvail(sp.availability);
    setProdNote(sp.notes ?? '');
    setProdError('');
    setProdDialogOpen(true);
  };

  const handleSaveProduct = () => {
    if (!selectedSupId) return;
    const price = Number(prodPrice);
    const lt = Number(prodLeadTime);
    const moq = Number(prodMoq);
    if (Number.isNaN(price) || price <= 0) {
      setProdError('Harga satuan harus lebih besar dari 0.');
      return;
    }
    if (Number.isNaN(lt) || lt < 0) {
      setProdError('Lead time harus angka >= 0 hari.');
      return;
    }
    if (Number.isNaN(moq) || moq <= 0) {
      setProdError('MOQ harus lebih besar dari 0.');
      return;
    }

    upsertSupplierProduct({
      id: editingProdId ?? undefined,
      supplierId: selectedSupId,
      ingredientId: prodIngId,
      pricePerUnit: price,
      unit: prodUnit,
      priceEffectiveDate: prodEffectiveDate,
      leadTimeDays: lt,
      moq,
      availability: prodAvail,
      notes: prodNote.trim() || undefined,
    });
    toast.success('Katalog harga supplier diperbarui. Estimasi di Intelijen Pengadaan ikut terhitung ulang.');
    setProdDialogOpen(false);
  };

  const supplierRows = useMemo(() => {
    return state.suppliers.map((s) => {
      const products = state.supplierProducts.filter((sp) => sp.supplierId === s.id);
      const staleCount = products.filter((sp) => isPriceStale(sp.priceEffectiveDate, state.referenceDate).stale).length;
      const avgLead =
        products.length > 0
          ? Math.round((products.reduce((sum, p) => sum + p.leadTimeDays, 0) / products.length) * 10) / 10
          : 0;
      return { supplier: s, products, staleCount, avgLead };
    });
  }, [state.suppliers, state.supplierProducts, state.referenceDate]);

  const totalStalePrices = supplierRows.reduce((s, r) => s + r.staleCount, 0);

  const columns: DataTableColumn<(typeof supplierRows)[number]>[] = [
    {
      key: 'name',
      header: 'Supplier',
      sortValue: (r) => r.supplier.name,
      render: (r) => (
        <div className="min-w-[180px]">
          <p className="font-semibold text-[#1F2937]">{r.supplier.name}</p>
          <p className="text-xs text-[#52606D]">{r.supplier.id} • {r.supplier.serviceArea}</p>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Kontak',
      render: (r) => (
        <div className="whitespace-nowrap">
          <p className="text-sm text-[#1F2937]">{r.supplier.contactPerson}</p>
          <p className="flex items-center gap-1 text-xs text-[#52606D] tabular-nums">
            <Phone className="h-3 w-3" /> {r.supplier.phone}
          </p>
        </div>
      ),
    },
    {
      key: 'products',
      header: 'Bahan Dipasok',
      align: 'center',
      sortValue: (r) => r.products.length,
      render: (r) => (
        <div className="flex flex-col items-center gap-0.5">
          <span className="font-semibold tabular-nums">{r.products.length} item</span>
          {r.staleCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-orange-300 bg-orange-50 px-1.5 py-0.5 text-[10px] font-medium text-orange-800 whitespace-nowrap">
              <AlertTriangle className="h-2.5 w-2.5" /> {r.staleCount} harga usang
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'lead',
      header: 'Rata-rata Lead Time',
      align: 'center',
      sortValue: (r) => r.avgLead,
      render: (r) => <span className="tabular-nums">{r.products.length > 0 ? `${r.avgLead} hari` : '—'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <span
          className={
            r.supplier.isActive
              ? 'inline-flex rounded-full border border-[#7ED957]/60 bg-[#E8F5EC] px-2.5 py-0.5 text-xs font-medium text-[#0B5E3B]'
              : 'inline-flex rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600'
          }
        >
          {r.supplier.isActive ? 'Aktif' : 'Nonaktif'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Aksi',
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1.5 whitespace-nowrap">
          <Button variant="outline" size="xs" onClick={() => setSelectedSupId(r.supplier.id)}>
            Katalog Harga
          </Button>
          <Button variant="ghost" size="icon-xs" onClick={() => openEditSupplier(r.supplier)} title="Edit Supplier">
            <Edit3 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    },
  ];

  const selectedProducts = useMemo(
    () =>
      selectedSupId
        ? state.supplierProducts.filter((sp) => sp.supplierId === selectedSupId)
        : [],
    [state.supplierProducts, selectedSupId]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-xl font-bold text-[#1F2937] sm:text-2xl">
            Manajemen Supplier
          </h1>
          <p className="mt-0.5 text-sm text-[#52606D]">
            Kelola direktori pemasok, katalog harga bahan, tanggal berlaku, lead time, MOQ, dan ketersediaan.
          </p>
        </div>
        <Button size="sm" onClick={openCreateSupplier} className="bg-[#0B5E3B] text-white hover:bg-[#08492E]">
          <Plus className="h-4 w-4" />
          Tambah Supplier
        </Button>
      </div>

      {totalStalePrices > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-orange-300 bg-orange-50 px-4 py-3 text-sm text-orange-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-700" />
          <div>
            <p className="font-semibold">
              Terdeteksi {totalStalePrices} harga bahan supplier yang berusia lebih dari 30 hari
            </p>
            <p className="text-xs text-orange-800">
              Buka &ldquo;Katalog Harga&rdquo; pada supplier bertanda peringatan untuk memperbarui harga terbaru sebelum menyetujui PO.
            </p>
          </div>
        </div>
      )}

      <DataTable
        data={supplierRows}
        columns={columns}
        getRowKey={(r) => r.supplier.id}
        searchPlaceholder="Cari nama supplier, kontak, atau area..."
        searchFn={(r, q) =>
          r.supplier.name.toLowerCase().includes(q) ||
          r.supplier.contactPerson.toLowerCase().includes(q) ||
          r.supplier.serviceArea.toLowerCase().includes(q)
        }
        emptyIcon={Truck}
        emptyTitle="Belum ada data supplier"
        emptyDescription="Tambahkan supplier bahan baku untuk mengaktifkan perbandingan harga dan lead time."
        emptyActionLabel="Tambah Supplier"
        onEmptyAction={openCreateSupplier}
        mobileCardRender={(r) => (
          <div className="rounded-xl border border-[#DCE6DF] bg-white p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold text-[#1F2937]">{r.supplier.name}</p>
                <p className="text-xs text-[#52606D]">{r.supplier.contactPerson} • {r.supplier.phone}</p>
              </div>
              {r.staleCount > 0 && (
                <span className="rounded-full border border-orange-300 bg-orange-50 px-2 py-0.5 text-[10px] font-medium text-orange-800">
                  {r.staleCount} usang
                </span>
              )}
            </div>
            <p className="text-xs text-[#52606D]">{r.products.length} bahan • Avg lead time {r.avgLead} hari</p>
            <Button variant="outline" size="sm" className="w-full" onClick={() => setSelectedSupId(r.supplier.id)}>
              Lihat Katalog & Harga
            </Button>
          </div>
        )}
      />

      {/* Supplier Catalog Side Drawer */}
      <Sheet open={Boolean(selectedSupplier)} onOpenChange={(o) => !o && setSelectedSupId(null)}>
        <SheetContent side="right" className="w-full sm:max-w-xl overflow-y-auto bg-white p-5">
          {selectedSupplier && (
            <div className="space-y-5">
              <SheetHeader className="p-0">
                <SheetTitle className="font-heading text-lg text-[#1F2937]">
                  {selectedSupplier.name}
                </SheetTitle>
                <SheetDescription>
                  {selectedSupplier.contactPerson} • {selectedSupplier.phone} • {selectedSupplier.serviceArea}
                </SheetDescription>
              </SheetHeader>

              <div className="rounded-lg border border-[#DCE6DF] bg-[#F8FAF6] p-3 text-xs text-[#374151]">
                <p className="font-semibold text-[#0B5E3B]">Catatan Performa & Keandalan</p>
                <p className="mt-1">{selectedSupplier.reliabilityNote || 'Belum ada catatan performa.'}</p>
              </div>

              <div className="flex items-center justify-between">
                <h3 className="font-heading text-sm font-semibold text-[#1F2937]">
                  Katalog Bahan & Harga ({selectedProducts.length})
                </h3>
                <Button
                  size="xs"
                  onClick={() => openAddProduct(selectedSupplier.id)}
                  className="bg-[#0B5E3B] text-white hover:bg-[#08492E]"
                >
                  <PackagePlus className="h-3.5 w-3.5" />
                  Tambah Bahan
                </Button>
              </div>

              <div className="space-y-2.5">
                {selectedProducts.map((sp) => {
                  const ing = state.ingredients.find((i) => i.id === sp.ingredientId);
                  const age = isPriceStale(sp.priceEffectiveDate, state.referenceDate);
                  return (
                    <div
                      key={sp.id}
                      className="rounded-xl border border-[#DCE6DF] bg-white p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-sm text-[#1F2937]">
                            {ing?.name ?? sp.ingredientId}
                          </p>
                          <p className="text-xs font-semibold text-[#0B5E3B] tabular-nums">
                            {formatRupiah(sp.pricePerUnit)} / {sp.unit}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <AvailabilityBadge availability={sp.availability} />
                          <Button variant="ghost" size="icon-xs" onClick={() => openEditProduct(sp)} title="Ubah Harga">
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F8FAF6] px-2.5 py-2 text-[11px]">
                        <div>
                          <p className="text-[#52606D]">Lead Time</p>
                          <p className="font-semibold tabular-nums">{sp.leadTimeDays} hari</p>
                        </div>
                        <div>
                          <p className="text-[#52606D]">MOQ</p>
                          <p className="font-semibold tabular-nums">{formatQty(sp.moq, sp.unit)}</p>
                        </div>
                        <div>
                          <p className="text-[#52606D]">Berlaku Sejak</p>
                          <p className={`font-semibold tabular-nums ${age.stale ? 'text-orange-700' : 'text-[#1F2937]'}`}>
                            {formatDateId(sp.priceEffectiveDate)}
                          </p>
                        </div>
                      </div>
                      {age.stale && (
                        <p className="flex items-center gap-1.5 text-[11px] font-medium text-orange-700">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          Harga usang ({age.ageDays} hari lalu). Klik ikon edit untuk memperbarui harga hari ini.
                        </p>
                      )}
                      {sp.notes && <p className="text-[11px] text-[#52606D]">{sp.notes}</p>}
                    </div>
                  );
                })}
                {selectedProducts.length === 0 && (
                  <p className="rounded-lg border border-dashed border-[#CBDACE] p-6 text-center text-xs text-[#52606D]">
                    Belum ada bahan yang dipasok oleh supplier ini.
                  </p>
                )}
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* Create/Edit Supplier Dialog */}
      <Dialog open={supDialogOpen} onOpenChange={setSupDialogOpen}>
        <DialogContent className="sm:max-w-md bg-white">
          <DialogHeader>
            <DialogTitle className="font-heading">
              {editingSupId ? 'Ubah Data Supplier' : 'Tambah Supplier Baru'}
            </DialogTitle>
            <DialogDescription>Lengkapi identitas dan area layanan supplier.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="sup-name">Nama Supplier *</Label>
              <Input id="sup-name" value={supName} onChange={(e) => setSupName(e.target.value)} placeholder="Mis. CV Pangan Segar" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="sup-cp">Kontak Person</Label>
                <Input id="sup-cp" value={supContact} onChange={(e) => setSupContact(e.target.value)} placeholder="Nama PIC" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sup-phone">No. Telepon / WA *</Label>
                <Input id="sup-phone" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} placeholder="0812-xxxx-xxxx" />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="sup-area">Area Layanan</Label>
              <Input id="sup-area" value={supArea} onChange={(e) => setSupArea(e.target.value)} placeholder="Surabaya Timur" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="sup-note">Catatan Performa</Label>
              <Textarea id="sup-note" rows={2} value={supNote} onChange={(e) => setSupNote(e.target.value)} className="resize-none" />
            </div>
            <label className="flex items-center gap-2 text-xs text-[#1F2937]">
              <input type="checkbox" checked={supActive} onChange={(e) => setSupActive(e.target.checked)} />
              Supplier aktif dan dapat dipilih pada rekomendasi pengadaan
            </label>
            {supError && <p className="text-xs text-red-600">{supError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSupDialogOpen(false)}>Batal</Button>
            <Button onClick={handleSaveSupplier} className="bg-[#0B5E3B] text-white hover:bg-[#08492E]">
              Simpan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add/Edit Supplier Product Dialog */}
      <Dialog open={prodDialogOpen} onOpenChange={setProdDialogOpen}>
        <DialogContent className="sm:max-w-md bg-white">
          <DialogHeader>
            <DialogTitle className="font-heading">
              {editingProdId ? 'Perbarui Harga & Ketentuan Bahan' : 'Tambah Bahan ke Supplier'}
            </DialogTitle>
            <DialogDescription>
              Tanggal berlaku harga digunakan untuk mendeteksi informasi harga usang (&gt;30 hari).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="sp-ing">Bahan Baku</Label>
              <select
                id="sp-ing"
                value={prodIngId}
                onChange={(e) => {
                  setProdIngId(e.target.value);
                  const ing = state.ingredients.find((i) => i.id === e.target.value);
                  if (ing) setProdUnit(ing.baseUnit);
                }}
                disabled={Boolean(editingProdId)}
                className="h-9 w-full rounded-md border border-[#CFDCD3] bg-white px-2 text-sm"
              >
                {state.ingredients.map((i) => (
                  <option key={i.id} value={i.id}>{i.name} ({i.baseUnit})</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1">
                <Label htmlFor="sp-price">Harga per Unit (Rp) *</Label>
                <Input id="sp-price" type="number" min="1" value={prodPrice} onChange={(e) => setProdPrice(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sp-unit">Satuan</Label>
                <select
                  id="sp-unit"
                  value={prodUnit}
                  onChange={(e) => setProdUnit(e.target.value as Unit)}
                  className="h-9 w-full rounded-md border border-[#CFDCD3] bg-white px-2 text-sm"
                >
                  {['kg', 'g', 'L', 'ml', 'butir', 'pcs', 'ikat'].map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label htmlFor="sp-lead">Lead Time (hr)</Label>
                <Input id="sp-lead" type="number" min="0" value={prodLeadTime} onChange={(e) => setProdLeadTime(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sp-moq">MOQ</Label>
                <Input id="sp-moq" type="number" step="any" min="0.1" value={prodMoq} onChange={(e) => setProdMoq(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sp-avail">Ketersediaan</Label>
                <select
                  id="sp-avail"
                  value={prodAvail}
                  onChange={(e) => setProdAvail(e.target.value as SupplierAvailability)}
                  className="h-9 w-full rounded-md border border-[#CFDCD3] bg-white px-2 text-sm"
                >
                  <option value="available">Tersedia</option>
                  <option value="limited">Terbatas</option>
                  <option value="unconfirmed">Belum Dikonfirmasi</option>
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="sp-date">Tanggal Berlaku Harga</Label>
              <Input
                id="sp-date"
                type="date"
                value={prodEffectiveDate}
                onChange={(e) => setProdEffectiveDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="sp-note">Catatan</Label>
              <Input id="sp-note" value={prodNote} onChange={(e) => setProdNote(e.target.value)} placeholder="Opsional" />
            </div>
            {prodError && <p className="text-xs text-red-600">{prodError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setProdDialogOpen(false)}>Batal</Button>
            <Button onClick={handleSaveProduct} className="bg-[#0B5E3B] text-white hover:bg-[#08492E]">
              Simpan Harga
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
