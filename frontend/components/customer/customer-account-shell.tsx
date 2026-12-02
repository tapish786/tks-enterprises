'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-provider';

export function CustomerAccountShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { state, signOut } = useAuth();
  const [signOutError, setSignOutError] = useState<string | null>(null);

  useEffect(() => {
    if (state.status === 'authenticated' && state.user.roleCode !== 'CUSTOMER') {
      router.replace('/dashboard');
    }
  }, [router, state]);

  async function handleSignOut() {
    setSignOutError(null);
    try {
      await signOut();
      router.replace('/login');
    } catch {
      setSignOutError('We could not sign you out. Please try again.');
    }
  }

  if (state.status === 'loading') {
    return <main aria-busy="true" aria-label="Restoring your account session" className="grid min-h-screen place-items-center bg-slate-50 p-6"><div className="w-full max-w-3xl space-y-4"><div className="h-12 rounded-xl bg-slate-200 motion-safe:animate-pulse motion-reduce:animate-none" /><div className="h-64 rounded-3xl bg-white motion-safe:animate-pulse motion-reduce:animate-none" /><span className="sr-only">Restoring your account session</span></div></main>;
  }

  if (state.status === 'unavailable') {
    return <main className="grid min-h-screen place-items-center bg-slate-50 p-6"><section className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm"><h1 className="text-xl font-semibold text-slate-950">Account session unavailable</h1><p role="status" className="mt-3 text-sm leading-6 text-slate-600">{state.message}</p><Link href="/login" className="mt-6 inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700">Sign in</Link></section></main>;
  }

  if (state.user.roleCode !== 'CUSTOMER') {
    return <main aria-busy="true" aria-label="Opening your workspace" className="grid min-h-screen place-items-center bg-slate-50 p-6"><p className="text-sm text-slate-600">Opening your workspace…</p></main>;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" className="inline-flex min-h-11 items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2">
            <span aria-hidden="true" className="grid size-9 place-items-center rounded-xl bg-blue-600 text-xs font-bold text-white">TKS</span>
            <span className="text-sm font-semibold tracking-tight">TKS Enterprises</span>
          </Link>
          <div className="flex items-center gap-2 sm:gap-4">
            <Link href="/" className="hidden min-h-11 items-center rounded-lg px-3 text-sm font-medium text-slate-600 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 sm:inline-flex">Main website</Link>
            <button type="button" onClick={() => void handleSignOut()} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">Sign out</button>
          </div>
        </div>
      </header>
      {signOutError && <p role="alert" className="mx-auto mt-4 max-w-5xl px-4 text-sm text-red-700 sm:px-6">{signOutError}</p>}
      {children}
    </div>
  );
}
