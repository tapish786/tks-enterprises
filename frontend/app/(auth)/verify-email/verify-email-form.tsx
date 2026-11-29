'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { resendVerification, verifyEmail } from '@/lib/auth-client';

export default function VerifyEmailForm({ initialEmail }: { initialEmail: string }) {
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [resending, setResending] = useState(false);
  const [verified, setVerified] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      setMessage(await verifyEmail({ email: email.trim(), code }));
      setVerified(true);
      setCode('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The code could not be verified. Please try again.');
    } finally {
      setPending(false);
    }
  }

  async function handleResend() {
    if (resending) return;
    setResending(true);
    setError(null);
    setMessage(null);
    try {
      setMessage(await resendVerification(email.trim()));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to resend the code. Please try again later.');
    } finally {
      setResending(false);
    }
  }

  if (verified) {
    return <div className="mt-8 space-y-5">
      <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-900">Email verified. Your customer account is active. Sign in to continue.</p>
      <Link href="/login" className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2">Go to sign in</Link>
    </div>;
  }

  return <div className="mt-8 space-y-5">
    <label htmlFor="verify-email-address" className="block text-sm font-medium text-slate-800">Email address
      <input id="verify-email-address" type="email" autoComplete="email" required maxLength={320} value={email} onChange={(event) => setEmail(event.target.value)} className="mt-2 min-h-12 w-full rounded-xl border border-slate-300 px-4 text-sm outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10" />
    </label>
    <form className="space-y-5" onSubmit={handleVerify}>
      <label htmlFor="verification-code" className="block text-sm font-medium text-slate-800">Six-digit code
        <input id="verification-code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} minLength={6} required value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} className="mt-2 min-h-14 w-full rounded-xl border border-slate-300 px-4 text-center font-mono text-2xl tracking-[.45em] outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10" aria-describedby="verification-code-help" />
      </label>
      <p id="verification-code-help" className="-mt-3 text-xs text-slate-500">Codes expire after 10 minutes. Five incorrect attempts will invalidate the code.</p>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      {message && <p role="status" className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">{message}</p>}
      <button type="submit" disabled={pending} className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70">{pending ? 'Verifying…' : 'Verify email'}</button>
    </form>
    <button type="button" onClick={() => void handleResend()} disabled={resending || !email} className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-slate-300 px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-60">{resending ? 'Requesting…' : 'Resend code'}</button>
    <p className="text-center text-sm text-slate-600"><Link href="/login" className="font-semibold text-blue-700 underline-offset-4 hover:underline">Back to sign in</Link></p>
  </div>;
}
