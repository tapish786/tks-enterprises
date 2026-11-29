import type { Metadata } from 'next';
import RegisterForm from './register-form';

export const metadata: Metadata = {
  title: 'Create an account | TKS Enterprises',
  description: 'Create a TKS Enterprises customer account.',
};

export default function RegisterPage() {
  return (
    <main className="relative isolate flex flex-1 items-center overflow-hidden bg-[#F8FAFC] px-4 py-12 sm:px-6 sm:py-16">
      <section className="mx-auto w-full max-w-lg rounded-[2rem] border border-slate-200 bg-white p-6 shadow-xl shadow-slate-900/[0.06] sm:p-10" aria-labelledby="register-heading">
        <span className="grid size-11 place-items-center rounded-xl bg-blue-600 text-xs font-bold text-white">TKS</span>
        <p className="mt-7 text-xs font-bold tracking-[.18em] text-blue-600">CUSTOMER ACCOUNT</p>
        <h1 id="register-heading" className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">Create your account</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">We’ll verify your email before enabling your customer account.</p>
        <RegisterForm />
      </section>
    </main>
  );
}
