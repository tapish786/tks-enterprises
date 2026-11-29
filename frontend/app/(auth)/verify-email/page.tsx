import type { Metadata } from 'next';
import VerifyEmailForm from './verify-email-form';

export const metadata: Metadata = {
  title: 'Verify your email | TKS Enterprises',
  description: 'Verify your email address to activate your customer account.',
};

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ email?: string | string[] }> }) {
  const value = (await searchParams).email;
  const email = typeof value === 'string' ? value : '';
  return (
    <main className="relative isolate flex flex-1 items-center overflow-hidden bg-[#F8FAFC] px-4 py-12 sm:px-6 sm:py-16">
      <section className="mx-auto w-full max-w-lg rounded-[2rem] border border-slate-200 bg-white p-6 shadow-xl shadow-slate-900/[0.06] sm:p-10" aria-labelledby="verify-heading">
        <span className="grid size-11 place-items-center rounded-xl bg-blue-600 text-xs font-bold text-white">TKS</span>
        <p className="mt-7 text-xs font-bold tracking-[.18em] text-blue-600">EMAIL VERIFICATION</p>
        <h1 id="verify-heading" className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">Check your inbox</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">Enter the six-digit code sent to your email. The code expires after 10 minutes.</p>
        <VerifyEmailForm initialEmail={email} />
      </section>
    </main>
  );
}
