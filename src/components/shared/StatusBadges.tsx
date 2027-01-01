import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileEdit,
  PackageCheck,
  Send,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { OrderStatus, PurchaseOrderStatus, SupplierAvailability } from '@/types/rasa';

export function OrderStatusBadge({ status, className }: { status: OrderStatus; className?: string }) {
  const map: Record<OrderStatus, { label: string; style: string }> = {
    draft: { label: 'Draft', style: 'bg-slate-100 text-slate-700 border-slate-200' },
    confirmed: { label: 'Confirmed', style: 'bg-[#0B5E3B] text-white border-[#0B5E3B]' },
    in_production: { label: 'In Production', style: 'bg-sky-50 text-sky-800 border-sky-200' },
    completed: { label: 'Completed', style: 'bg-emerald-600 text-white border-emerald-600' },
    cancelled: { label: 'Cancelled', style: 'bg-red-50 text-red-700 border-red-200' },
  };
  const cfg = map[status];
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        cfg.style,
        className
      )}
    >
      {cfg.label}
    </span>
  );
}

export function POStatusBadge({ status, className }: { status: PurchaseOrderStatus; className?: string }) {
  const map: Record<
    PurchaseOrderStatus,
    { label: string; style: string; icon: React.ComponentType<{ className?: string }> }
  > = {
    draft: { label: 'Draft', style: 'bg-slate-100 text-slate-700 border-slate-200', icon: FileEdit },
    pending_approval: { label: 'Pending Approval', style: 'bg-amber-50 text-amber-800 border-amber-300', icon: Clock },
    approved: { label: 'Approved', style: 'bg-[#0B5E3B] text-white border-[#0B5E3B]', icon: CheckCircle2 },
    rejected: { label: 'Rejected', style: 'bg-red-50 text-red-700 border-red-200', icon: XCircle },
    sent_to_supplier: { label: 'Sent to Supplier', style: 'bg-sky-50 text-sky-800 border-sky-200', icon: Send },
    partially_received: { label: 'Partially Received', style: 'bg-indigo-50 text-indigo-800 border-indigo-200', icon: PackageCheck },
    received: { label: 'Received', style: 'bg-emerald-600 text-white border-emerald-600', icon: PackageCheck },
    cancelled: { label: 'Cancelled', style: 'bg-red-50 text-red-700 border-red-200', icon: XCircle },
  };
  const cfg = map[status];
  const Icon = cfg.icon;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        cfg.style,
        className
      )}
    >
      <Icon className="h-3 w-3 shrink-0" />
      {cfg.label}
    </span>
  );
}

export function StockStatusBadge({
  status,
  className,
}: {
  status: 'safe' | 'low' | 'deficit' | 'check_needed';
  className?: string;
}) {
  const map = {
    safe: { label: 'Aman', style: 'bg-[#E8F5EC] text-[#0B5E3B] border-[#7ED957]/60' },
    low: { label: 'Stok Menipis', style: 'bg-amber-50 text-amber-800 border-amber-300' },
    deficit: { label: 'Defisit Order', style: 'bg-red-50 text-red-700 border-red-200' },
    check_needed: { label: 'Perlu Cek Fisik', style: 'bg-orange-50 text-orange-800 border-orange-300' },
  };
  const cfg = map[status];
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        cfg.style,
        className
      )}
    >
      {cfg.label}
    </span>
  );
}

export function AvailabilityBadge({ availability }: { availability: SupplierAvailability }) {
  const map: Record<SupplierAvailability, { label: string; style: string }> = {
    available: { label: 'Tersedia', style: 'bg-[#E8F5EC] text-[#0B5E3B] border-[#7ED957]/60' },
    limited: { label: 'Terbatas', style: 'bg-amber-50 text-amber-800 border-amber-300' },
    unconfirmed: { label: 'Belum Dikonfirmasi', style: 'bg-slate-100 text-slate-600 border-slate-300' },
  };
  const cfg = map[availability];
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
        cfg.style
      )}
    >
      {cfg.label}
    </span>
  );
}

export function AiRecommendationBadge({
  label = 'Rekomendasi AI (Simulasi)',
  mode,
  modelName,
  cached,
  className,
}: {
  label?: string;
  mode?: 'live_llm' | 'simulated_rule_preview';
  modelName?: string;
  cached?: boolean;
  className?: string;
}) {
  const isLive = mode === 'live_llm';
  const computedLabel = isLive
    ? `Live AI • ${modelName ?? 'Gemma 4 26B'}${cached ? ' (Cache)' : ''}`
    : label;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap',
        isLive
          ? 'border-[#0B5E3B]/40 bg-white text-[#0B5E3B]'
          : 'border-[#0B5E3B]/25 bg-[#E8F5EC] text-[#0B5E3B]',
        className
      )}
    >
      {isLive ? (
        <span className="h-2 w-2 rounded-full bg-[#7ED957] ring-2 ring-[#0B5E3B]/30 shrink-0" />
      ) : (
        <Sparkles className="h-3 w-3 shrink-0" />
      )}
      {computedLabel}
    </span>
  );
}

export function OutdatedBadge({ reason }: { reason?: string }) {
  return (
    <span
      title={reason}
      className="inline-flex items-center gap-1 rounded-full border border-orange-300 bg-orange-50 px-2 py-0.5 text-[11px] font-medium text-orange-800 whitespace-nowrap"
    >
      <AlertTriangle className="h-3 w-3 shrink-0" />
      Perlu Hitung Ulang
    </span>
  );
}

export function LeadTimeFitBadge({
  fits,
  leadTimeDays,
  daysUntilDeadline,
}: {
  fits: boolean;
  leadTimeDays: number;
  daysUntilDeadline: number;
}) {
  if (fits) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#7ED957]/60 bg-[#E8F5EC] px-2 py-0.5 text-[11px] font-medium text-[#0B5E3B] whitespace-nowrap">
        Sesuai ({leadTimeDays}h ≤ {daysUntilDeadline}h)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700 whitespace-nowrap">
      <ShieldAlert className="h-3 w-3 shrink-0" />
      Melewati Jadwal ({leadTimeDays}h &gt; {daysUntilDeadline}h)
    </span>
  );
}
