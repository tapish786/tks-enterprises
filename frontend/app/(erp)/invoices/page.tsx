import { ModulePlaceholder } from '@/components/erp/module-placeholder';

export default function InvoicesPage() {
  return <ModulePlaceholder title="Invoices" description="Review finance invoices and their current status." permission="finance.invoices.read" />;
}
