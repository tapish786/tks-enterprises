'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-provider';

interface ErpHeaderProps {
  onOpenNavigation(): void;
  navigationButtonRef: React.RefObject<HTMLButtonElement | null>;
}

const pageTitles: Record<string, string> = {
  dashboard: 'Dashboard',
  projects: 'Projects',
  users: 'Users',
  teams: 'Teams',
  roles: 'Roles',
  invoices: 'Invoices',
};

export function ErpHeader({ onOpenNavigation, navigationButtonRef }: ErpHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { state, signOut } = useAuth();
  const [accountOpen, setAccountOpen] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const accountRef = useRef<HTMLDivElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const title = pageTitles[pathname.split('/')[1] ?? ''] ?? 'Workspace';
  const user = state.status === 'authenticated' ? state.user : null;
  const initials = user?.displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') ?? 'T';

  useEffect(() => {
    function handlePointerDown(event: PointerEvent) {
      if (!accountRef.current?.contains(event.target as Node)) setAccountOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && accountOpen) {
        setAccountOpen(false);
        accountButtonRef.current?.focus();
      }
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountOpen]);

  async function handleSignOut() {
    setSignOutError(null);
    try {
      await signOut();
      router.replace('/login');
      router.refresh();
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : 'Unable to sign out. Please try again.');
    }
  }

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <button
          ref={navigationButtonRef}
          type="button"
          onClick={onOpenNavigation}
          aria-label="Open navigation menu"
          aria-haspopup="dialog"
          className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 md:hidden"
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-5"><path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
        </button>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">{title}</p>
          <p className="hidden text-xs text-slate-500 sm:block">TKS Enterprises workspace</p>
        </div>
      </div>

      <div ref={accountRef} className="relative flex shrink-0 items-center gap-3">
        <button
          ref={accountButtonRef}
          type="button"
          onClick={() => setAccountOpen((open) => !open)}
          aria-expanded={accountOpen}
          aria-controls="account-actions"
          aria-label={user ? `Account menu for ${user.displayName}` : 'Account menu'}
          className="flex min-h-11 items-center gap-2 rounded-xl px-1.5 text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        >
          <span aria-hidden="true" className="grid size-9 place-items-center rounded-full bg-blue-100 text-xs font-semibold text-blue-800">{initials}</span>
          <span className="hidden max-w-40 truncate text-sm font-medium text-slate-700 lg:block">{user?.displayName ?? 'Account'}</span>
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={`hidden size-4 text-slate-500 transition-transform motion-reduce:transition-none sm:block ${accountOpen ? 'rotate-180' : ''}`}><path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        {accountOpen && (
          <div id="account-actions" role="group" aria-label="Account actions" className="absolute right-0 top-full z-40 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl shadow-slate-900/10">
            <div className="border-b border-slate-100 px-3 py-2.5">
              <p className="truncate text-sm font-semibold text-slate-900">{user?.displayName}</p>
              <p className="truncate text-xs text-slate-500">{user?.email}</p>
            </div>
            {signOutError && <p role="alert" className="px-3 py-2 text-xs text-red-700">{signOutError}</p>}
            <button type="button" onClick={() => void handleSignOut()} className="mt-1 flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-4"><path d="M8 3.5H4.5v13H8m3-3 3.5-3.5L11 6.5M7 10h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              Sign out
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
