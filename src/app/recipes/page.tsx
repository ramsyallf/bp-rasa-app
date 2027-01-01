'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { AlertTriangle, BookOpen, CheckCircle2, Plus } from 'lucide-react';
import { useRasaStore } from '@/store/rasaStore';
import { convertUnit } from '@/lib/engine/calculations';
import { DataTable, type DataTableColumn } from '@/components/shared/DataTable';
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

export default function RecipesPage() {
  const router = useRouter();
  const { state, createMenu } = useRasaStore();

  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Nasi Box');
  const [desc, setDesc] = useState('');
  const [error, setError] = useState('');

  const rows = useMemo(() => {
    return state.menus.map((menu) => {
      const recipe = state.recipes.find((r) => r.menuId === menu.id && r.status === 'active');
      let hasIncompatibleUnit = false;
      if (recipe) {
        for (const item of recipe.items) {
          const ing = state.ingredients.find((i) => i.id === item.ingredientId);
          if (!ing) {
            hasIncompatibleUnit = true;
            break;
          }
          if (!convertUnit(item.quantity, item.unit, ing.baseUnit).ok) {
            hasIncompatibleUnit = true;
            break;
          }
        }
      }
      return {
        menu,
        recipe,
        itemCount: recipe?.items.length ?? 0,
        yieldBasis: recipe?.servingBasis ?? 0,
        validity: !recipe || recipe.items.length === 0 ? 'missing' : hasIncompatibleUnit ? 'error' : 'valid',
      };
    });
  }, [state.menus, state.recipes, state.ingredients]);

  const missingCount = rows.filter((r) => r.validity !== 'valid').length;

  const handleCreateMenu = () => {
    if (!name.trim()) {
      setError('Nama menu wajib diisi.');
      return;
    }
    const created = createMenu({
      name: name.trim(),
      category: category.trim() || 'Nasi Box',
      description: desc.trim(),
      isActive: true,
    });
    toast.success(`Menu "${created.name}" dibuat. Lengkapi komposisi bahan/resepnya.`);
    setAddOpen(false);
    setName('');
    setDesc('');
    setError('');
    router.push(`/recipes/${created.id}`);
  };

  const columns: DataTableColumn<(typeof rows)[number]>[] = [
    {
      key: 'name',
      header: 'Menu Katering',
      sortValue: (r) => r.menu.name,
      render: (r) => (
        <div className="min-w-[200px]">
          <Link href={`/recipes/${r.menu.id}`} className="font-semibold text-[#1F2937] hover:text-[#0B5E3B] hover:underline">
            {r.menu.name}
          </Link>
          <p className="text-xs text-[#52606D]">{r.menu.id} • {r.menu.category}</p>
        </div>
      ),
    },
    {
      key: 'yield',
      header: 'Basis Porsi (Yield)',
      align: 'center',
      sortValue: (r) => r.yieldBasis,
      render: (r) => (
        <span className="tabular-nums font-medium">
          {r.yieldBasis > 0 ? `${r.yieldBasis} porsi` : '—'}
        </span>
      ),
    },
    {
      key: 'items',
      header: 'Jumlah Bahan',
      align: 'center',
      sortValue: (r) => r.itemCount,
      render: (r) => <span className="tabular-nums">{r.itemCount} bahan</span>,
    },
    {
      key: 'validity',
      header: 'Validitas BOM',
      sortValue: (r) => r.validity,
      render: (r) => {
        if (r.validity === 'valid') {
          return (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#7ED957]/60 bg-[#E8F5EC] px-2.5 py-0.5 text-xs font-medium text-[#0B5E3B]">
              <CheckCircle2 className="h-3 w-3" /> Lengkap & Valid
            </span>
          );
        }
        if (r.validity === 'error') {
          return (
            <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700">
              <AlertTriangle className="h-3 w-3" /> Error Satuan
            </span>
          );
        }
        return (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
            <AlertTriangle className="h-3 w-3" /> Belum Ada Resep
          </span>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <span className="inline-flex rounded-full border border-[#DCE6DF] bg-[#F8FAF6] px-2 py-0.5 text-xs text-[#374151]">
          {r.menu.isActive ? 'Active' : 'Inactive'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Aksi',
      align: 'right',
      render: (r) => (
        <Link href={`/recipes/${r.menu.id}`}>
          <Button variant="outline" size="xs">
            {r.validity === 'missing' ? 'Lengkapi Resep' : 'Buka Resep'}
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
            Menu &amp; Resep (Bill of Materials)
          </h1>
          <p className="mt-0.5 text-sm text-[#52606D]">
            Definisikan komposisi bahan baku makanan dan yield setiap menu sebagai dasar perhitungan deterministik.
          </p>
        </div>
        <Button size="sm" onClick={() => setAddOpen(true)} className="bg-[#0B5E3B] text-white hover:bg-[#08492E]">
          <Plus className="h-4 w-4" />
          Menu Baru
        </Button>
      </div>

      {missingCount > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div>
            <p className="font-semibold">
              {missingCount} menu belum memiliki resep/BOM valid
            </p>
            <p className="text-xs text-amber-800">
              Menu tanpa resep akan memicu peringatan exception pada Pesanan dan Intelijen Pengadaan hingga komposisi bahan dilengkapi.
            </p>
          </div>
        </div>
      )}

      <DataTable
        data={rows}
        columns={columns}
        getRowKey={(r) => r.menu.id}
        searchPlaceholder="Cari nama menu atau kategori..."
        searchFn={(r, q) =>
          r.menu.name.toLowerCase().includes(q) ||
          r.menu.category.toLowerCase().includes(q) ||
          r.menu.id.toLowerCase().includes(q)
        }
        emptyIcon={BookOpen}
        emptyTitle="Belum ada katalog menu"
        emptyDescription="Tambahkan menu katering pertama dan definisikan bahan bakunya."
        emptyActionLabel="Menu Baru"
        onEmptyAction={() => setAddOpen(true)}
        mobileCardRender={(r) => (
          <div className="rounded-xl border border-[#DCE6DF] bg-white p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold text-[#1F2937]">{r.menu.name}</p>
                <p className="text-xs text-[#52606D]">{r.menu.category} • {r.itemCount} bahan</p>
              </div>
              <span className={r.validity === 'valid' ? 'text-xs font-medium text-[#0B5E3B]' : 'text-xs font-medium text-amber-700'}>
                {r.validity === 'valid' ? 'Valid' : 'Belum Ada Resep'}
              </span>
            </div>
            <Link href={`/recipes/${r.menu.id}`} className="block">
              <Button variant="outline" size="sm" className="w-full">
                {r.validity === 'missing' ? 'Lengkapi Resep' : 'Buka & Simulasi Porsi'}
              </Button>
            </Link>
          </div>
        )}
      />

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md bg-white">
          <DialogHeader>
            <DialogTitle className="font-heading">Tambah Menu Katering Baru</DialogTitle>
            <DialogDescription>
              Setelah menu dibuat, Anda akan diarahkan untuk mengisi komposisi bahan baku.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="mnu-name">Nama Menu *</Label>
              <Input id="mnu-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Mis. Nasi Box Empal Gepuk" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mnu-cat">Kategori</Label>
              <Input id="mnu-cat" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Nasi Box / Paket Acara" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mnu-desc">Deskripsi</Label>
              <Textarea id="mnu-desc" rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} className="resize-none" />
            </div>
            {error && <p className="text-xs text-red-600">{error}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>Batal</Button>
            <Button onClick={handleCreateMenu} className="bg-[#0B5E3B] text-white hover:bg-[#08492E]">
              Buat Menu &amp; Lanjut Resep
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
