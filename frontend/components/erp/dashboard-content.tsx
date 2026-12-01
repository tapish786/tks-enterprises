'use client';

import Link from 'next/link';
import { useAuth } from '@/components/auth/auth-provider';
import { ErpCard } from './erp-card';
import { ErpPageHeader } from './erp-page-header';

const modules = [
  { title: 'Projects', description: 'Project planning and delivery workspace.', href: '/projects', permission: 'projects.read' },
  { title: 'Users', description: 'Workspace accounts and access.', href: '/users', permission: 'users.read' },
  { title: 'Teams', description: 'Teams and memberships.', href: '/teams', permission: 'teams.read' },
  { title: 'Invoices', description: 'Finance and invoice workspace.', href: '/invoices', permission: 'finance.invoices.read' },
];

export function DashboardContent() {
  const { state, hasPermission } = useAuth();
  const name = state.status === 'authenticated' ? state.user.displayName.split(/\s+/)[0] : 'there';
  const visibleModules = modules.filter(({ permission }) => hasPermission(permission));

  return (
    <>
      <ErpPageHeader
        title={`Welcome, ${name}`}
        description="Your TKS Enterprises workspace is ready. Choose a module to get started."
      />

      <section aria-labelledby="modules-heading">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <h2 id="modules-heading" className="text-base font-semibold text-slate-900">Your workspace</h2>
            <p className="mt-1 text-sm text-slate-500">Available areas based on your account permissions.</p>
          </div>
        </div>
        {visibleModules.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {visibleModules.map((module) => (
              <Link key={module.href} href={module.href} className="group block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2">
                <ErpCard className="h-full p-5 transition-colors group-hover:border-blue-200 group-hover:bg-blue-50/30 motion-reduce:transition-none">
                  <div className="flex items-start justify-between gap-3">
                    <span aria-hidden="true" className="grid size-10 place-items-center rounded-xl bg-blue-50 text-blue-700">
                      <svg viewBox="0 0 20 20" fill="none" className="size-5"><path d="M3.5 5h5l1.5 1.5h6.5v8a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 3.5 14.5z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>
                    </span>
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-blue-700 motion-reduce:transition-none"><path d="M4 10h11m-4-4 4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </div>
                  <h3 className="mt-5 text-sm font-semibold text-slate-900">{module.title}</h3>
                  <p className="mt-1 text-sm leading-5 text-slate-500">{module.description}</p>
                  <p className="mt-4 text-xs font-medium text-slate-500">Module data is not connected yet</p>
                </ErpCard>
              </Link>
            ))}
          </div>
        ) : (
          <ErpCard className="p-6 text-sm text-slate-600">No workspace modules are currently assigned to your account.</ErpCard>
        )}
      </section>

      <section aria-labelledby="activity-heading" className="mt-7">
        <div className="mb-4">
          <h2 id="activity-heading" className="text-base font-semibold text-slate-900">Recent activity</h2>
          <p className="mt-1 text-sm text-slate-500">A view of recent changes across your workspace.</p>
        </div>
        <ErpCard className="flex min-h-40 items-center justify-center p-6">
          <div className="text-center">
            <span aria-hidden="true" className="mx-auto grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-500">
              <svg viewBox="0 0 20 20" fill="none" className="size-5"><circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.4" /><path d="M10 6v4l2.5 1.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </span>
            <p className="mt-3 text-sm font-medium text-slate-700">Activity feed unavailable</p>
            <p className="mt-1 text-sm text-slate-500">Recent activity will appear here when connected to the ERP data service.</p>
          </div>
        </ErpCard>
      </section>
    </>
  );
}
