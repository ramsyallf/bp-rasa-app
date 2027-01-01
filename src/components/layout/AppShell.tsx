'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  BookOpen,
  Boxes,
  ClipboardCheck,
  Compass,
  LayoutDashboard,
  Menu as MenuIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
  UserCheck,
} from 'lucide-react';
import { useRasaStore } from '@/store/rasaStore';
import { ROLE_LABELS, type UserRole } from '@/types/rasa';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { ConfirmActionDialog } from '@/components/shared/ConfirmActionDialog';
import { WalkthroughBar } from '@/components/walkthrough/WalkthroughBar';
import { cn } from '@/lib/utils';

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeKey?: 'procurement' | 'pending_po' | 'low_stock';
}

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Ringkasan',
    items: [{ label: 'Dashboard', href: '/', icon: LayoutDashboard }],
  },
  {
    title: 'Alur Pengadaan',
    items: [
      { label: 'Pesanan', href: '/orders', icon: ShoppingBag },
      { label: 'Intelijen Pengadaan', href: '/procurement', icon: Sparkles, badgeKey: 'procurement' },
      { label: 'Purchase Order', href: '/purchase-orders', icon: ClipboardCheck, badgeKey: 'pending_po' },
    ],
  },
  {
    title: 'Operasional & Master',
    items: [
      { label: 'Persediaan', href: '/inventory', icon: Boxes, badgeKey: 'low_stock' },
      { label: 'Menu & Resep', href: '/recipes', icon: BookOpen },
      { label: 'Supplier', href: '/suppliers', icon: Truck },
    ],
  },
];

function getPageTitle(pathname: string): string {
  if (pathname === '/') return 'Dashboard Operasional';
  if (pathname.startsWith('/orders/')) return 'Detail Pesanan';
  if (pathname.startsWith('/orders')) return 'Pesanan Katering';
  if (pathname.startsWith('/procurement')) return 'Intelijen Pengadaan';
  if (pathname.startsWith('/purchase-orders/')) return 'Detail & Persetujuan PO';
  if (pathname.startsWith('/purchase-orders')) return 'Purchase Order & Approval';
  if (pathname.startsWith('/inventory')) return 'Persediaan Bahan Baku';
  if (pathname.startsWith('/recipes/')) return 'Editor Resep & BOM';
  if (pathname.startsWith('/recipes')) return 'Menu & Resep (BOM)';
  if (pathname.startsWith('/suppliers')) return 'Manajemen Supplier';
  return 'RASA';
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    state,
    inventorySnapshot,
    defaultProcurementPlan,
    pendingApprovalCount,
    setActiveRole,
    resetDemoData,
    setWalkthroughOpen,
  } = useRasaStore();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);

  const badgeCount = (key?: NavItem['badgeKey']) => {
    if (key === 'procurement') return defaultProcurementPlan.itemsNeedingPurchase;
    if (key === 'pending_po') return pendingApprovalCount;
    if (key === 'low_stock') return inventorySnapshot.lowStockCount;
    return 0;
  };

  const doneSteps = Object.values(state.walkthroughCompleted).filter(Boolean).length;

  const isActiveRoute = (href: string) => {
    if (href === '/') return pathname === '/';
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const handleRoleSwitch = (nextRole: UserRole) => {
    if (nextRole === state.activeRole) return;
    setActiveRole(nextRole);
    toast.success(`Peran aktif diubah ke ${ROLE_LABELS[nextRole].label}`, {
      description: ROLE_LABELS[nextRole].description,
    });
  };

  const renderSidebarContent = (isMobile: boolean) => {
    const isNarrow = !isMobile && collapsed;
    return (
      <div className="flex h-full flex-col bg-white">
        {/* Brand Header on light surface so official RASA logo maintains crisp contrast */}
        <div
          className={cn(
            'flex h-16 items-center border-b border-[#DCE6DF] px-4',
            isNarrow ? 'justify-center px-2' : 'justify-between'
          )}
        >
          <Link
            href="/"
            onClick={() => isMobile && setMobileOpen(false)}
            className="flex items-center gap-2 focus:outline-none"
            title="RASA — From Every Order to Smarter Purchasing."
          >
            {isNarrow ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src="/brand/rasa-icon.png"
                alt="RASA"
                className="h-8 w-8 object-contain"
              />
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src="/brand/rasa-logo.png"
                alt="RASA — Order-to-Procurement Intelligence"
                className="h-8 w-auto object-contain"
              />
            )}
          </Link>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="space-y-1">
              {!isNarrow && (
                <p className="px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-[#64748B] uppercase">
                  {group.title}
                </p>
              )}
              {group.items.map((item) => {
                const active = isActiveRoute(item.href);
                const count = badgeCount(item.badgeKey);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => isMobile && setMobileOpen(false)}
                    title={isNarrow ? item.label : undefined}
                    className={cn(
                      'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
                      active
                        ? 'bg-[#0B5E3B] text-white'
                        : 'text-[#374151] hover:bg-[#E8F5EC] hover:text-[#0B5E3B]',
                      isNarrow && 'justify-center px-2'
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {!isNarrow && (
                      <>
                        <span className="flex-1 truncate">{item.label}</span>
                        {count > 0 && (
                          <span
                            className={cn(
                              'inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
                              active
                                ? 'bg-[#7ED957] text-[#0B5E3B]'
                                : item.badgeKey === 'pending_po'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-[#E8F5EC] text-[#0B5E3B]'
                            )}
                          >
                            {count}
                          </span>
                        )}
                      </>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Footer Role Card */}
        <div className="border-t border-[#DCE6DF] p-3">
          {isNarrow ? (
            <button
              type="button"
              onClick={() => handleRoleSwitch(state.activeRole === 'owner' ? 'staff' : 'owner')}
              title={`Role: ${ROLE_LABELS[state.activeRole].label} (klik untuk ganti)`}
              className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE6DF] bg-[#F8FAF6] text-[#0B5E3B] hover:bg-[#E8F5EC]"
            >
              {state.activeRole === 'owner' ? (
                <ShieldCheck className="h-4 w-4" />
              ) : (
                <UserCheck className="h-4 w-4" />
              )}
            </button>
          ) : (
            <div className="rounded-lg border border-[#DCE6DF] bg-[#F8FAF6] p-2.5">
              <p className="text-[11px] font-medium text-[#52606D]">Peran Aktif (Simulasi RBAC)</p>
              <p className="mt-0.5 text-xs font-semibold text-[#1F2937]">
                {ROLE_LABELS[state.activeRole].actorName}
              </p>
              <div className="mt-2 grid grid-cols-2 gap-1 rounded-md bg-white p-0.5 border border-[#DCE6DF]">
                {(['owner', 'staff'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => handleRoleSwitch(r)}
                    className={cn(
                      'rounded px-1.5 py-1 text-[11px] font-medium transition-colors',
                      state.activeRole === r
                        ? 'bg-[#0B5E3B] text-white'
                        : 'text-[#52606D] hover:text-[#0B5E3B]'
                    )}
                  >
                    {r === 'owner' ? 'Owner' : 'Staff'}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen w-full bg-[#F8FAF6]">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'no-print sticky top-0 hidden h-screen shrink-0 border-r border-[#DCE6DF] transition-[width] duration-200 lg:block',
          collapsed ? 'w-[72px]' : 'w-64'
        )}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile / Tablet Slide-over Drawer */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" showCloseButton={false} className="w-64 p-0 bg-white">
          <SheetTitle className="sr-only">Navigasi RASA</SheetTitle>
          {renderSidebarContent(true)}
        </SheetContent>
      </Sheet>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Utility Bar */}
        <header className="no-print sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[#DCE6DF] bg-white/95 px-4 backdrop-blur-xs sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <Button
              variant="ghost"
              size="icon-sm"
              className="lg:hidden text-[#1F2937]"
              onClick={() => setMobileOpen(true)}
              aria-label="Buka menu navigasi"
            >
              <MenuIcon className="h-5 w-5" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="hidden lg:inline-flex text-[#52606D] hover:text-[#0B5E3B]"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? 'Perlebar sidebar' : 'Ciutkan sidebar'}
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </Button>
            <div className="min-w-0">
              <p className="truncate font-heading text-sm font-bold text-[#1F2937] sm:text-base">
                {getPageTitle(pathname)}
              </p>
              <p className="hidden truncate text-[11px] text-[#52606D] sm:block">
                {state.businessName}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Prototype Demo Indicator */}
            <span className="hidden items-center gap-1.5 rounded-full border border-[#0B5E3B]/20 bg-[#E8F5EC] px-2.5 py-1 text-[11px] font-medium text-[#0B5E3B] xl:inline-flex">
              Mode Prototipe • Data Simulasi
            </span>

            {/* Walkthrough Toggle */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setWalkthroughOpen(!state.walkthroughOpen)}
              className="hidden h-8 gap-1.5 border-[#DCE6DF] text-xs text-[#0B5E3B] hover:bg-[#E8F5EC] sm:inline-flex"
            >
              <Compass className="h-3.5 w-3.5" />
              <span className="tabular-nums">Panduan ({doneSteps}/5)</span>
            </Button>

            {/* Reset Demo Data */}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setResetDialogOpen(true)}
              className="h-8 gap-1.5 px-2 text-xs text-[#52606D] hover:text-[#1F2937]"
              title="Kembalikan seluruh data simulasi ke kondisi awal"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Reset Demo</span>
            </Button>

            {/* Quick Create Order CTA */}
            <Button
              size="sm"
              onClick={() => router.push('/orders?create=1')}
              className="h-8 gap-1.5 bg-[#0B5E3B] px-3 text-xs font-medium text-white hover:bg-[#08492E]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Pesanan Baru</span>
            </Button>
          </div>
        </header>

        {/* Page Body */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 sm:px-6 sm:py-6">
          <WalkthroughBar />
          {children}
        </main>
      </div>

      <ConfirmActionDialog
        open={resetDialogOpen}
        onOpenChange={setResetDialogOpen}
        title="Reset Data Simulasi?"
        description="Seluruh perubahan pesanan, resep, stok, supplier, dan Purchase Order pada browser ini akan dikembalikan ke data demo awal RASA."
        confirmLabel="Ya, Reset Data"
        variant="destructive"
        onConfirm={() => {
          resetDemoData();
          toast.success('Data simulasi berhasil dikembalikan ke kondisi awal.');
        }}
      />
    </div>
  );
}
