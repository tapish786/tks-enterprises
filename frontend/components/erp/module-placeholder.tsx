'use client';

import Link from 'next/link';
import { useAuth } from '@/components/auth/auth-provider';
import { ErpCard } from './erp-card';
import { ErpPageHeader } from './erp-page-header';

export function ModulePlaceholder({
  title,
  description,
  permission,
}: {
  title: string;
  description: string;
  permission: string;
}) {
  const { hasPermission } = useAuth();
  const canView = hasPermission(permission);

  return (
    <>
      <ErpPageHeader title={title} description={description} />
      <ErpCard className="p-6 sm:p-8">
        <div className="mx-auto flex max-w-xl flex-col items-center py-8 text-center sm:py-12">
          <span aria-hidden="true" className="grid size-12 place-items-center rounded-2xl bg-blue-50 text-blue-700">
            <svg viewBox="0 0 24 24" fill="none" className="size-6"><path d="M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18V6A1.5 1.5 0 0 1 5 4.5Z" stroke="currentColor" strokeWidth="1.6" /><path d="M8 9h8M8 12.5h8M8 16h4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </span>
          <h2 className="mt-4 text-lg font-semibold text-slate-950">
            {canView ? `${title} is not connected yet` : 'This area is not available to your account'}
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {canView
              ? 'The page is ready for its ERP data and workflows. No live records are available here yet.'
              : 'Your account does not currently have the permission needed to view this area.'}
          </p>
          <Link href="/dashboard" className="mt-6 inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2">
            Return to dashboard
          </Link>
        </div>
      </ErpCard>
    </>
  );
}
