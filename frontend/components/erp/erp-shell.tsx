'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-provider';
import { ErpSidebar } from './erp-sidebar';
import { ErpHeader } from './erp-header';
import { MobileNavigation } from './mobile-navigation';

export function ErpShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { state, refresh, signOut } = useAuth();
  const [navigationOpenForPath, setNavigationOpenForPath] = useState<string | null>(null);
  const navigationOpen = navigationOpenForPath === pathname;
  const navigationButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (state.status === 'authenticated' && state.user.roleCode === 'CUSTOMER') {
      router.replace('/account');
    }
  }, [router, state]);

  if (state.status === 'loading') {
    return (
      <main aria-busy="true" aria-label="Restoring your workspace session" className="grid min-h-screen place-items-center bg-slate-50 p-6">
        <div className="w-full max-w-sm space-y-4">
          <div className="h-6 w-44 animate-pulse rounded-lg bg-slate-200 motion-reduce:animate-none" />
          <div className="h-4 w-64 max-w-full animate-pulse rounded bg-slate-200 motion-reduce:animate-none" />
          <div className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white motion-reduce:animate-none" />
          <span className="sr-only">Restoring your workspace session</span>
        </div>
      </main>
    );
  }

  if (state.status === 'unavailable') {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-50 p-5">
        <section aria-labelledby="session-heading" className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <span aria-hidden="true" className="grid size-11 place-items-center rounded-xl bg-blue-50 text-blue-700">
            <svg viewBox="0 0 24 24" fill="none" className="size-5"><path d="M12 3 4.5 6v5.2c0 4.5 3 8.1 7.5 9.8 4.5-1.7 7.5-5.3 7.5-9.8V6z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /><path d="M12 8v4m0 3h.01" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </span>
          <h1 id="session-heading" className="mt-5 text-xl font-semibold tracking-tight text-slate-950">Workspace session unavailable</h1>
          <p role="status" className="mt-2 text-sm leading-6 text-slate-600">{state.message}</p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button type="button" onClick={refresh} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2">Try again</button>
            <Link href="/login" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2">Go to sign in</Link>
          </div>
          <p className="mt-5 text-xs leading-5 text-slate-500">This screen checks your session for the interface. The API must authorize every protected request separately.</p>
        </section>
      </main>
    );
  }

  if (state.status === 'authenticated' && state.user.roleCode === 'CUSTOMER') {
    return <main aria-busy="true" aria-label="Opening your customer account" className="grid min-h-screen place-items-center bg-slate-50 p-6"><p className="text-sm text-slate-600">Opening your customer account…</p></main>;
  }

  if (state.status === 'authenticated' && state.user.permissions.length === 0) {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-50 p-5">
        <section aria-labelledby="customer-access-heading" className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 id="customer-access-heading" className="text-xl font-semibold tracking-tight text-slate-950">Workspace access unavailable</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">No employee workspace permissions are assigned to this account.</p>
          <button type="button" onClick={async () => { await signOut(); router.replace('/login'); }} className="mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2">Sign out</button>
        </section>
      </main>
    );
  }

  return (
    <div className="flex min-h-screen bg-slate-50 font-sans text-slate-900">
      <ErpSidebar />
      <div className="flex min-w-0 flex-1 flex-col" inert={navigationOpen}>
        <ErpHeader
          onOpenNavigation={() => setNavigationOpenForPath(pathname)}
          navigationButtonRef={navigationButtonRef}
        />
        <main id="erp-main-content" className="w-full flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <div className="mx-auto w-full max-w-[1440px]">{children}</div>
        </main>
      </div>
      <MobileNavigation
        open={navigationOpen}
        onClose={() => setNavigationOpenForPath(null)}
        triggerRef={navigationButtonRef}
      />
    </div>
  );
}
