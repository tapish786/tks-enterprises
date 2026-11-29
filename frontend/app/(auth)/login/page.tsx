import type { Metadata } from 'next';
import Link from 'next/link';
import LoginForm from './login-form';

export const metadata: Metadata = {
  title: 'Sign in | TKS Enterprises',
  description: 'Sign in to the TKS Enterprises workspace.',
};

export default function LoginPage() {
  return (
    <main className="relative isolate flex flex-1 items-center overflow-hidden bg-[#F8FAFC] px-4 py-12 sm:px-6 sm:py-16">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="absolute -left-32 top-12 size-80 rounded-full bg-blue-200/40 blur-3xl" />
        <div className="absolute -right-24 bottom-0 size-96 rounded-full bg-indigo-100/60 blur-3xl" />
      </div>

      <div className="mx-auto grid w-full max-w-5xl overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-xl shadow-slate-900/[0.06] lg:min-h-[570px] lg:grid-cols-[1.05fr_.95fr]">
        <section className="relative hidden flex-col justify-between overflow-hidden bg-[#0F172A] p-10 text-white sm:p-12 lg:flex">
          <div aria-hidden="true" className="absolute -right-28 -top-32 size-96 rounded-full border border-white/10" />
          <div aria-hidden="true" className="absolute -right-8 -top-12 size-56 rounded-full border border-white/10" />
          <div aria-hidden="true" className="absolute -bottom-28 -left-24 size-80 rounded-full bg-blue-600/30 blur-3xl" />

          <div className="relative">
            <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-blue-600 text-sm font-bold tracking-tight shadow-lg shadow-blue-950/30">TKS</span>
            <p className="mt-10 text-xs font-bold tracking-[.2em] text-blue-300">TKS ENTERPRISES</p>
            <h1 className="mt-4 max-w-md text-4xl font-semibold leading-tight tracking-tight xl:text-5xl">Your work, moving forward.</h1>
            <p className="mt-5 max-w-sm text-base leading-7 text-slate-300">Sign in to continue to your secure workspace.</p>
          </div>

          <div className="relative flex items-center gap-3 text-sm text-slate-300">
            <span className="flex size-9 items-center justify-center rounded-xl border border-white/10 bg-white/5" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" className="size-4 text-blue-300"><path d="M12 3 5 6v5c0 4.4 2.9 8.2 7 9.5 4.1-1.3 7-5.1 7-9.5V6l-7-3Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/><path d="m9 12 2 2 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </span>
            Protected access for invited team members
          </div>
        </section>

        <section className="flex items-center px-6 py-9 sm:px-10 sm:py-12 lg:px-12" aria-labelledby="login-heading">
          <div className="mx-auto w-full max-w-md">
            <div className="mb-8 flex items-center gap-3 lg:hidden">
              <span className="flex size-10 items-center justify-center rounded-xl bg-blue-600 text-xs font-bold text-white">TKS</span>
              <span className="text-sm font-semibold tracking-tight text-slate-900">TKS Enterprises</span>
            </div>
            <p className="text-xs font-bold tracking-[.18em] text-blue-600">WORKSPACE ACCESS</p>
            <h2 id="login-heading" className="mt-3 text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">Welcome back</h2>
            <p className="mt-3 text-sm leading-6 text-slate-600">Enter your account details to sign in.</p>
            <LoginForm />
            <p className="mt-7 text-center text-sm leading-6 text-slate-600">Need a customer account? <Link href="/register" className="font-semibold text-blue-700 underline-offset-4 hover:underline">Create one</Link></p>
          </div>
        </section>
      </div>
    </main>
  );
}
