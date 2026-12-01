'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-provider';
import { getVisibleNavigationGroups, type ErpIconName } from '@/lib/erp-navigation';

function NavigationIcon({ name }: { name: ErpIconName }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" {...common}>
      {name === 'dashboard' && <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>}
      {name === 'projects' && <><path d="M3.5 7.5h7l2 2h8v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" /><path d="M3.5 7.5v-2a2 2 0 0 1 2-2h4l2 2h6" /></>}
      {name === 'users' && <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.5-3.5 2.7-5.5 6.5-5.5s6 2 6.5 5.5" /><path d="M16 5a3.5 3.5 0 0 1 0 6.5M17 14.5c2.5.6 3.9 2.4 4.5 5.5" /></>}
      {name === 'teams' && <><circle cx="8" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M2.5 20c.4-3.4 2.2-5 5.5-5s5.1 1.6 5.5 5M15 15c3.7-.4 5.8 1.2 6.5 5" /></>}
      {name === 'roles' && <><path d="M12 3 20 6v5c0 5-3.3 8.2-8 10-4.7-1.8-8-5-8-10V6z" /><path d="m9 12 2 2 4-4" /></>}
      {name === 'invoices' && <><path d="M6 3.5h12v17l-3-1.8-3 1.8-3-1.8-3 1.8z" /><path d="M9 8h6m-6 4h6m-6 4h3" /></>}
    </svg>
  );
}

function NavigationLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { state } = useAuth();
  const permissions = state.status === 'authenticated' ? state.user.permissions : [];
  const groups = getVisibleNavigationGroups(permissions);

  return (
    <nav aria-label="ERP navigation" className="space-y-6">
      {groups.map((group) => {
        return (
          <div key={group.label}>
            <h2 className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-[.12em] text-slate-400 xl:px-3">
              <span className="hidden xl:inline">{group.label}</span>
              <span className="sr-only xl:hidden">{group.label}</span>
            </h2>
            <ul className="space-y-1">
              {group.items.map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? 'page' : undefined}
                      title={item.label}
                      className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 motion-reduce:transition-none ${
                        active
                          ? 'bg-blue-50 text-blue-700'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
                      }`}
                    >
                      <NavigationIcon name={item.icon} />
                      <span className="hidden xl:inline">{item.label}</span>
                      <span className="sr-only xl:hidden">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

export function ErpSidebar() {
  return (
    <aside className="sticky top-0 hidden h-screen w-[76px] shrink-0 flex-col border-r border-slate-200 bg-white px-3 py-5 md:flex xl:w-64 xl:px-4">
      <Link href="/dashboard" aria-label="TKS Enterprises dashboard" className="mb-8 flex min-h-11 items-center gap-3 rounded-xl px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2">
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-600 text-xs font-bold text-white">TKS</span>
        <span className="hidden text-sm font-semibold leading-5 tracking-tight text-slate-900 xl:inline">TKS Enterprises<span className="block text-xs font-normal text-slate-500">Workspace</span></span>
      </Link>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <NavigationLinks />
      </div>
      <div className="mt-5 hidden rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-500 xl:block">Business workspace<br /><span className="font-medium text-slate-700">TKS Enterprises</span></div>
    </aside>
  );
}

export { NavigationLinks };
