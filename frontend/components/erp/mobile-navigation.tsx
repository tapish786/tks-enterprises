'use client';

import { useEffect, useRef, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { NavigationLinks } from './erp-sidebar';

interface MobileNavigationProps {
  open: boolean;
  onClose(): void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
}

export function MobileNavigation({ open, onClose, triggerRef }: MobileNavigationProps) {
  const drawerRef = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open) {
      drawerRef.current?.querySelector<HTMLElement>('a, button')?.focus();
    } else if (wasOpen.current) {
      triggerRef.current?.focus();
    }
    wasOpen.current = open;
  }, [open, triggerRef]);

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !drawerRef.current) return;

    const focusable = Array.from(
      drawerRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'),
    );
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 md:hidden">
      <button
        type="button"
        aria-label="Close navigation"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-slate-950/40"
      />
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label="ERP navigation menu"
        onKeyDown={handleKeyDown}
        className="absolute inset-y-0 left-0 flex w-[min(19rem,calc(100vw-3rem))] flex-col border-r border-slate-200 bg-white px-4 py-4 shadow-2xl shadow-slate-950/20"
      >
        <div className="mb-6 flex min-h-11 items-center justify-between">
          <Link href="/dashboard" onClick={onClose} className="flex min-h-11 items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
            <span aria-hidden="true" className="grid size-10 place-items-center rounded-xl bg-blue-600 text-xs font-bold text-white">TKS</span>
            <span className="text-sm font-semibold text-slate-900">TKS Enterprises</span>
          </Link>
          <button type="button" onClick={onClose} className="grid size-11 place-items-center rounded-xl text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600" aria-label="Close navigation menu">
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-5"><path d="m5 5 10 10M15 5 5 15" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <NavigationLinks onNavigate={onClose} />
        </div>
      </aside>
    </div>
  );
}
