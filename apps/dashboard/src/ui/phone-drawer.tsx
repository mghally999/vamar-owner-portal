/**
 * The phone menu drawer: a Radix dialog, so Escape and a tap outside close it and focus stays
 * inside while it is open. Loaded the first time the menu opens, so the dialog code stays out of
 * the startup download.
 */
import { X } from 'lucide-react';
import { Dialog as RadixDialog } from 'radix-ui';
import type { ReactNode } from 'react';

export function PhoneDrawer({
  open,
  onOpenChange,
  title,
  closeLabel,
  brand,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  closeLabel: string;
  brand: ReactNode;
  children: ReactNode;
}) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-50 bg-[rgba(37,50,58,0.35)] lg:hidden" />
        <RadixDialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 start-0 z-50 flex h-dvh w-72 flex-col gap-6 overflow-y-auto bg-header px-3 py-5 text-on-header focus:outline-none lg:hidden"
        >
          <RadixDialog.Title className="sr-only">{title}</RadixDialog.Title>
          <div className="flex items-center justify-between">
            {brand}
            <RadixDialog.Close
              className="flex size-11 items-center justify-center rounded-md"
              aria-label={closeLabel}
            >
              <X className="size-6" aria-hidden />
            </RadixDialog.Close>
          </div>
          {children}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
