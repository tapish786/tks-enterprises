'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { registerCustomer } from '@/lib/auth-client';

export default function RegisterForm() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await registerCustomer({ displayName: displayName.trim(), email: email.trim(), password });
      setPassword('');
      router.push(`/verify-email?email=${encodeURIComponent(email.trim().toLowerCase())}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to begin registration. Please try again.');
    } finally {
      setPending(false);
    }
  }

  const inputClass = 'mt-2 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-sm text-slate-950 outline-none placeholder:text-slate-400 focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10';

  return (
    <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
      <div>
        <label htmlFor="displayName" className="text-sm font-medium text-slate-800">Full name</label>
        <input id="displayName" name="displayName" autoComplete="name" required minLength={2} maxLength={120} value={displayName} onChange={(event) => setDisplayName(event.target.value)} className={inputClass} />
      </div>
      <div>
        <label htmlFor="register-email" className="text-sm font-medium text-slate-800">Email address</label>
        <input id="register-email" name="email" type="email" autoComplete="email" autoCapitalize="none" required maxLength={320} value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} />
      </div>
      <div>
        <label htmlFor="register-password" className="text-sm font-medium text-slate-800">Password</label>
        <div className="relative">
          <input id="register-password" name="password" type={visible ? 'text' : 'password'} autoComplete="new-password" required minLength={12} maxLength={1024} value={password} onChange={(event) => setPassword(event.target.value)} className={`${inputClass} pr-20`} />
          <button type="button" onClick={() => setVisible((value) => !value)} aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible} className="absolute inset-y-0 right-2 my-auto min-h-9 rounded-lg px-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">{visible ? 'Hide' : 'Show'}</button>
        </div>
        <p className="mt-1.5 text-xs text-slate-500">Use at least 12 characters.</p>
      </div>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      <button type="submit" disabled={pending} className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70">{pending ? 'Creating account…' : 'Continue with email verification'}</button>
      <p className="text-center text-sm text-slate-600">Already registered? <Link href="/login" className="font-semibold text-blue-700 underline-offset-4 hover:underline">Sign in</Link></p>
    </form>
  );
}
