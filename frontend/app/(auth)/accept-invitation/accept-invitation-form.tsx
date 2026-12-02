'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { acceptInvitation } from '@/lib/auth-client';
import { getAuthenticatedDestination } from '@/lib/auth-routing';

export default function AcceptInvitationForm({ token }: { token: string }) {
  const router = useRouter();
  const validToken = /^[A-Za-z0-9_-]{43}$/.test(token);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (password !== confirmation) {
      setError('The passwords do not match.');
      return;
    }
    setPending(true);
    try {
      const user = await acceptInvitation(token, password);
      setPassword('');
      setConfirmation('');
      setDone(true);
      router.replace(getAuthenticatedDestination(user));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to accept this invitation.');
    } finally {
      setPending(false);
    }
  }

  if (done) return <div className="mt-8 rounded-xl border border-emerald-200 bg-emerald-50 p-4" role="status">Your account is active. <Link className="font-semibold underline" href="/dashboard">Continue to the workspace</Link>.</div>;

  return (
    <form className="mt-8 space-y-5" onSubmit={submit}>
      <div>
        <label htmlFor="new-password" className="mb-2 block text-sm font-medium text-slate-800">Password</label>
        <input id="new-password" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required value={password} onChange={(event) => setPassword(event.target.value)} className="min-h-12 w-full rounded-xl border border-slate-300 px-4 text-sm outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10" />
        <p className="mt-2 text-xs text-slate-500">Use at least 12 characters.</p>
      </div>
      <div>
        <label htmlFor="confirm-password" className="mb-2 block text-sm font-medium text-slate-800">Confirm password</label>
        <input id="confirm-password" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="min-h-12 w-full rounded-xl border border-slate-300 px-4 text-sm outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10" />
      </div>
      {(!validToken || error) && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{!validToken ? 'This invitation link is invalid or missing its token.' : error}</p>}
      <button type="submit" disabled={pending || !validToken} className="min-h-12 w-full rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">{pending ? 'Activating…' : 'Activate account'}</button>
    </form>
  );
}
