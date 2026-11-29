import type { Metadata } from 'next';
import AcceptInvitationForm from './accept-invitation-form';

export const metadata: Metadata = {
  title: 'Accept invitation | TKS Enterprises',
  description: 'Set a password to activate your invited TKS Enterprises account.',
};

export default async function AcceptInvitationPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const params = await searchParams;
  const token = typeof params.token === 'string' ? params.token : '';
  return (
    <main className="flex flex-1 items-center bg-slate-50 px-4 py-12 sm:px-6">
      <section className="mx-auto w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-7 shadow-xl shadow-slate-900/[0.05] sm:p-10" aria-labelledby="invitation-heading">
        <p className="text-xs font-bold tracking-[.18em] text-blue-600">TKS ENTERPRISES</p>
        <h1 id="invitation-heading" className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">Accept your invitation</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">Choose a password to activate your workspace account.</p>
        <AcceptInvitationForm token={token} />
      </section>
    </main>
  );
}
