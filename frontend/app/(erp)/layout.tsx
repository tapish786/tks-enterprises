import type { ReactNode } from 'react';
import { AuthProvider } from '@/components/auth/auth-provider';
import { ErpShell } from '@/components/erp/erp-shell';

export default function ErpLayout({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <ErpShell>{children}</ErpShell>
    </AuthProvider>
  );
}
