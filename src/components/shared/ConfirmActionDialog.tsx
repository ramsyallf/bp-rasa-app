'use client';

import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

interface ConfirmActionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'default' | 'destructive';
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  children?: React.ReactNode;
  onConfirm: (reason: string) => void;
}

export function ConfirmActionDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Konfirmasi',
  cancelLabel = 'Batal',
  variant = 'default',
  requireReason = false,
  reasonLabel = 'Alasan',
  reasonPlaceholder = 'Tuliskan alasan tindakan ini...',
  children,
  onConfirm,
}: ConfirmActionDialogProps) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const handleClose = (next: boolean) => {
    if (!next) {
      setReason('');
      setError('');
    }
    onOpenChange(next);
  };

  const handleConfirm = () => {
    if (requireReason && !reason.trim()) {
      setError(`${reasonLabel} wajib diisi.`);
      return;
    }
    onConfirm(reason.trim());
    setReason('');
    setError('');
    onOpenChange(false);
  };

  return (
    <AlertDialog open={open} onOpenChange={handleClose}>
      <AlertDialogContent className="sm:max-w-md bg-white">
        <AlertDialogHeader>
          <AlertDialogTitle className="font-heading text-[#1F2937]">{title}</AlertDialogTitle>
          <AlertDialogDescription className="text-[#52606D]">{description}</AlertDialogDescription>
        </AlertDialogHeader>

        {children && <div className="rounded-lg border border-[#DCE6DF] bg-[#F8FAF6] p-3 text-sm">{children}</div>}

        {requireReason && (
          <div className="space-y-1.5">
            <Label htmlFor="confirm-reason" className="text-xs font-medium text-[#1F2937]">
              {reasonLabel} <span className="text-red-600">*</span>
            </Label>
            <Textarea
              id="confirm-reason"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError('');
              }}
              placeholder={reasonPlaceholder}
              rows={3}
              className="resize-none bg-white"
            />
            {error && <p className="text-xs text-red-600">{error}</p>}
          </div>
        )}

        <AlertDialogFooter>
          <Button variant="outline" onClick={() => handleClose(false)}>
            {cancelLabel}
          </Button>
          <Button
            onClick={handleConfirm}
            className={
              variant === 'destructive'
                ? 'bg-red-600 text-white hover:bg-red-700'
                : 'bg-[#0B5E3B] text-white hover:bg-[#08492E]'
            }
          >
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
