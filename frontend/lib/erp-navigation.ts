export type ErpIconName = 'dashboard' | 'projects' | 'users' | 'teams' | 'roles' | 'invoices';

export interface ErpNavigationItem {
  label: string;
  href: string;
  permission?: string;
  icon: ErpIconName;
}

export interface ErpNavigationGroup {
  label: string;
  items: ErpNavigationItem[];
}

export const ERP_NAVIGATION_GROUPS: ErpNavigationGroup[] = [
  { label: 'Overview', items: [{ label: 'Dashboard', href: '/dashboard', icon: 'dashboard' }] },
  { label: 'Work', items: [{ label: 'Projects', href: '/projects', permission: 'projects.read', icon: 'projects' }] },
  {
    label: 'Organization',
    items: [
      { label: 'Users', href: '/users', permission: 'users.read', icon: 'users' },
      { label: 'Teams', href: '/teams', permission: 'teams.read', icon: 'teams' },
      { label: 'Roles', href: '/roles', permission: 'roles.read', icon: 'roles' },
    ],
  },
  { label: 'Finance', items: [{ label: 'Invoices', href: '/invoices', permission: 'finance.invoices.read', icon: 'invoices' }] },
];

export function getVisibleNavigationGroups(permissions: readonly string[]): ErpNavigationGroup[] {
  const permissionSet = new Set(permissions);
  return ERP_NAVIGATION_GROUPS
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !item.permission || permissionSet.has(item.permission)),
    }))
    .filter((group) => group.items.length > 0);
}
