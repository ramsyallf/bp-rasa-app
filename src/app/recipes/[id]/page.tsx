'use client';

import { use, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowLeft,
  Calculator,
  History,
  Lock,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { useRasaStore } from '@/store/rasaStore';
import { convertUnit, roundQty } from '@/lib/engine/calculations';
import { formatDateTimeId, formatQty } from '@/lib/format';
import { UNIT_OPTIONS, type RecipeItem, type Unit } from '@/types/rasa';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

export default function RecipeDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { state, saveRecipe } = useRasaStore();

  const menu = state.menus.find((m) => m.id === id);
  const existingRecipe = state.recipes.find((r) => r.menuId === id);

  const [servingBasis, setServingBasis] = useState<string>(String(existingRecipe?.servingBasis ?? 100));
  const [notes, setNotes] = useState<string>(existingRecipe?.notes ?? '');
  const [summary, setSummary] = useState<string>('');
  const [items, setItems] = useState<RecipeItem[]>(
    existingRecipe?.items ??
      (state.ingredients[0] ? [{ ingredientId: state.ingredients[0].id, quantity: 1, unit: state.ingredients[0].baseUnit }] : [])
  );
  const [simPortions, setSimPortions] = useState<string>('200');
  const [formError, setFormError] = useState('');

  const isOwner = state.activeRole === 'owner';

  const unitIssues = useMemo(() => {
    const map: Record<number, string> = {};
    items.forEach((item, idx) => {
      const ing = state.ingredients.find((i) => i.id === item.ingredientId);
      if (!ing) {
        map[idx] = 'Bahan tidak valid.';
        return;
      }
      const res = convertUnit(item.quantity || 0, item.unit, ing.baseUnit);
      if (!res.ok) map[idx] = res.message;
    });
    return map;
  }, [items, state.ingredients]);

  const simulationRows = useMemo(() => {
    const yieldVal = Number(servingBasis) || 0;
    const portionVal = Number(simPortions) || 0;
    if (yieldVal <= 0 || portionVal <= 0) return [];
    return items.map((item) => {
      const ing = state.ingredients.find((i) => i.id === item.ingredientId);
      if (!ing) return null;
      const raw = (item.quantity / yieldVal) * portionVal;
      const conv = convertUnit(raw, item.unit, ing.baseUnit);
      return {
        name: ing.name,
        formula: `(${item.quantity} ${item.unit} / ${yieldVal}) × ${portionVal}`,
        result: conv.ok ? `${formatQty(roundQty(conv.value), ing.baseUnit)}` : null,
        error: conv.ok ? null : conv.message,
      };
    }).filter(Boolean) as Array<{ name: string; formula: string; result: string | null; error: string | null }>;
  }, [items, servingBasis, simPortions, state.ingredients]);

  if (!menu) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Menu tidak ditemukan"
        description={`Tidak ditemukan menu dengan kode ${id}.`}
        actionLabel="Kembali ke Menu & Resep"
        onAction={() => window.history.back()}
      />
    );
  }

  const updateItem = (idx: number, patch: Partial<RecipeItem>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
    setFormError('');
  };

  const handleAddItem = () => {
    const unused = state.ingredients.find((ing) => !items.some((i) => i.ingredientId === ing.id)) ?? state.ingredients[0];
    if (!unused) return;
    setItems((prev) => [...prev, { ingredientId: unused.id, quantity: 1, unit: unused.baseUnit }]);
  };

  const handleRemoveItem = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = () => {
    if (!isOwner) {
      setFormError('Hanya Owner / Manager yang berwenang menyimpan perubahan resep.');
      return;
    }
    const yieldNum = Number(servingBasis);
    if (Number.isNaN(yieldNum) || yieldNum <= 0) {
      setFormError('Basis porsi (yield) harus lebih besar dari 0.');
      return;
    }
    if (items.length === 0) {
      setFormError('Tambahkan minimal 1 bahan baku pada resep.');
      return;
    }
    if (Object.keys(unitIssues).length > 0) {
      setFormError('Perbaiki satuan yang tidak kompatibel sebelum menyimpan resep.');
      return;
    }
    const res = saveRecipe({
      menuId: menu.id,
      servingBasis: yieldNum,
      items,
      notes,
      status: 'active',
      summary: summary.trim() || `Pembaruan resep (${items.length} bahan, yield ${yieldNum} porsi).`,
    });
    if (!res.ok) {
      setFormError(res.error ?? 'Gagal menyimpan resep.');
      return;
    }
    setSummary('');
    toast.success(`Resep "${menu.name}" disimpan. Kebutuhan pesanan aktif diperbarui otomatis.`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/recipes">
            <Button variant="outline" size="icon-sm" aria-label="Kembali">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <h1 className="font-heading text-xl font-bold text-[#1F2937]">{menu.name}</h1>
            <p className="text-xs text-[#52606D]">{menu.id} • {menu.category} — {menu.description}</p>
          </div>
        </div>
        <Button
          onClick={handleSave}
          disabled={!isOwner}
          className="bg-[#0B5E3B] text-white hover:bg-[#08492E] disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          Simpan Resep
        </Button>
      </div>

      {!isOwner && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <Lock className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Anda masuk sebagai <strong>Operational Staff</strong>. Perubahan resep hanya dapat disimpan oleh{' '}
            <strong>Owner / Manager</strong> (ganti peran di sidebar untuk menguji pengeditan).
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Editor Column */}
        <div className="lg:col-span-2 space-y-4">
          <div className="rounded-xl border border-[#DCE6DF] bg-white p-4 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="yield-basis">Basis Porsi (Yield) *</Label>
                <Input
                  id="yield-basis"
                  type="number"
                  min="1"
                  disabled={!isOwner}
                  value={servingBasis}
                  onChange={(e) => setServingBasis(e.target.value)}
                  className="tabular-nums"
                />
              </div>
              <div className="sm:col-span-2 space-y-1">
                <Label htmlFor="rcp-summary">Ringkasan Revisi (opsional)</Label>
                <Input
                  id="rcp-summary"
                  disabled={!isOwner}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Mis. Penyesuaian takaran ayam dari 15 kg ke 16 kg"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-semibold">Komposisi Bahan Baku (Tanpa Kemasan)</Label>
                {isOwner && (
                  <Button variant="outline" size="xs" onClick={handleAddItem}>
                    <Plus className="h-3.5 w-3.5" />
                    Tambah Bahan
                  </Button>
                )}
              </div>

              <div className="space-y-2">
                {items.map((item, idx) => {
                  const issue = unitIssues[idx];
                  const ing = state.ingredients.find((i) => i.id === item.ingredientId);
                  return (
                    <div
                      key={idx}
                      className={`rounded-lg border p-3 ${issue ? 'border-red-300 bg-red-50/40' : 'border-[#DCE6DF] bg-[#F8FAF6]'}`}
                    >
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-center">
                        <div className="sm:col-span-6">
                          <select
                            disabled={!isOwner}
                            value={item.ingredientId}
                            onChange={(e) => {
                              const nextIng = state.ingredients.find((i) => i.id === e.target.value);
                              updateItem(idx, {
                                ingredientId: e.target.value,
                                unit: nextIng?.baseUnit ?? item.unit,
                              });
                            }}
                            className="h-9 w-full rounded-md border border-[#CFDCD3] bg-white px-2 text-sm"
                          >
                            {state.ingredients.map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.name} (satuan dasar: {i.baseUnit})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-3">
                          <Input
                            type="number"
                            step="any"
                            min="0.01"
                            disabled={!isOwner}
                            value={item.quantity}
                            onChange={(e) => updateItem(idx, { quantity: Number(e.target.value) })}
                            className="h-9 bg-white tabular-nums"
                          />
                        </div>
                        <div className="flex items-center gap-1.5 sm:col-span-3">
                          <select
                            disabled={!isOwner}
                            value={item.unit}
                            onChange={(e) => updateItem(idx, { unit: e.target.value as Unit })}
                            className="h-9 flex-1 rounded-md border border-[#CFDCD3] bg-white px-2 text-sm"
                          >
                            {UNIT_OPTIONS.map((u) => (
                              <option key={u} value={u}>{u}</option>
                            ))}
                          </select>
                          {isOwner && (
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => handleRemoveItem(idx)}
                              title="Hapus bahan"
                              className="text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>
                      {issue ? (
                        <p className="mt-1.5 flex items-center gap-1 text-xs font-medium text-red-700">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          {issue}
                        </p>
                      ) : (
                        ing && (
                          <p className="mt-1 text-[11px] text-[#52606D] tabular-nums">
                            Setara {formatQty(convertUnit(item.quantity, item.unit, ing.baseUnit).ok ? (convertUnit(item.quantity, item.unit, ing.baseUnit) as { ok: true; value: number }).value : 0, ing.baseUnit)} per {servingBasis || 0} porsi
                          </p>
                        )
                      )}
                    </div>
                  );
                })}
                {items.length === 0 && (
                  <p className="rounded-lg border border-dashed border-[#CBDACE] p-6 text-center text-xs text-[#52606D]">
                    Belum ada bahan pada resep ini. Klik &ldquo;Tambah Bahan&rdquo; untuk memulai.
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="rcp-notes">Catatan Produksi Resep</Label>
              <Textarea
                id="rcp-notes"
                rows={2}
                disabled={!isOwner}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="resize-none"
                placeholder="Catatan pengolahan atau standar mutu..."
              />
            </div>

            {formError && (
              <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {formError}
              </p>
            )}
          </div>

          {/* Revision History (BOM-08) */}
          <div className="rounded-xl border border-[#DCE6DF] bg-white p-4">
            <div className="flex items-center gap-2 mb-3">
              <History className="h-4 w-4 text-[#0B5E3B]" />
              <h2 className="font-heading text-sm font-semibold text-[#1F2937]">Riwayat Revisi Resep</h2>
            </div>
            {existingRecipe && existingRecipe.revisions.length > 0 ? (
              <div className="space-y-2">
                {existingRecipe.revisions.slice().reverse().map((rev) => (
                  <div key={rev.version} className="flex items-start justify-between gap-2 rounded-lg bg-[#F8FAF6] px-3 py-2 text-xs">
                    <div>
                      <span className="font-semibold text-[#0B5E3B]">v{rev.version}</span>{' '}
                      <span className="text-[#1F2937]">{rev.summary}</span>
                      <p className="text-[11px] text-[#52606D] mt-0.5">Oleh {rev.updatedBy}</p>
                    </div>
                    <span className="text-[11px] text-[#52606D] whitespace-nowrap tabular-nums">
                      {formatDateTimeId(rev.updatedAt)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#52606D]">Belum ada riwayat revisi tersimpan.</p>
            )}
          </div>
        </div>

        {/* Portion Calculator Sidebar */}
        <div className="space-y-4">
          <div className="rounded-xl border border-[#0B5E3B]/20 bg-[#E8F5EC] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-[#0B5E3B]" />
              <h2 className="font-heading text-sm font-semibold text-[#0B5E3B]">
                Kalkulator Simulasi Porsi
              </h2>
            </div>
            <p className="text-xs text-[#334E41]">
              Uji perhitungan deterministik kebutuhan bahan untuk jumlah porsi tertentu.
            </p>
            <div className="space-y-1">
              <Label htmlFor="sim-portions" className="text-xs text-[#0B5E3B]">Jumlah Porsi Uji Coba</Label>
              <Input
                id="sim-portions"
                type="number"
                min="1"
                value={simPortions}
                onChange={(e) => setSimPortions(e.target.value)}
                className="bg-white tabular-nums"
              />
            </div>
            <div className="space-y-2 rounded-lg bg-white p-3 border border-[#0B5E3B]/15">
              {simulationRows.length === 0 ? (
                <p className="text-xs text-[#52606D]">Isi yield &amp; bahan untuk melihat hasil hitung.</p>
              ) : (
                simulationRows.map((row, idx) => (
                  <div key={idx} className="flex items-start justify-between gap-2 text-xs border-b border-[#EDF3EE] pb-1.5 last:border-none last:pb-0">
                    <div className="min-w-0">
                      <p className="font-medium text-[#1F2937] truncate">{row.name}</p>
                      <p className="text-[10px] text-[#52606D] tabular-nums">{row.formula}</p>
                    </div>
                    <span className={`font-semibold tabular-nums whitespace-nowrap ${row.error ? 'text-red-600' : 'text-[#0B5E3B]'}`}>
                      {row.result ?? 'Error Satuan'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
