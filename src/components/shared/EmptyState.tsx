import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  secondaryAction,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryAction?: ReactNode;
}) {
  return (
    <div className="relative flex flex-col items-center justify-center rounded-xl border border-dashed border-[#CBDACE] bg-[#F8FAF6] px-6 py-12 text-center">
      {/* Subtle organic leaf accent */}
      <svg
        aria-hidden="true"
        viewBox="0 0 64 64"
        className="pointer-events-none mb-2 h-14 w-14 text-[#E8F5EC]"
        fill="currentColor"
      >
        <path d="M54 10C30 10 14 26 10 54c28-4 44-20 44-44Z" />
      </svg>
      <div className="-mt-11 mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-[#DCE6DF] bg-white text-[#0B5E3B]">
        <Icon className="h-5 w-5" />
      </div>
      <h3 className="font-heading text-base font-semibold text-[#1F2937]">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-[#52606D]">{description}</p>
      {(actionLabel || secondaryAction) && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {actionLabel && onAction && (
            <Button onClick={onAction} className="bg-[#0B5E3B] text-white hover:bg-[#08492E]">
              {actionLabel}
            </Button>
          )}
          {secondaryAction}
        </div>
      )}
    </div>
  );
}
