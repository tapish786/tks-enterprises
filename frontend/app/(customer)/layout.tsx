import type { ReactNode } from 'react';
import { AuthProvider } from '@/components/auth/auth-provider';
import { CustomerAccountShell } from '@/components/customer/customer-account-shell';

export default function CustomerLayout({ children }: { children: ReactNode }) {
  return <AuthProvider><CustomerAccountShell>{children}</CustomerAccountShell></AuthProvider>;
}
