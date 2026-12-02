'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '@/components/auth/auth-provider';
import { AuthClientError, loadCustomerProfile, updateCustomerProfile, type CustomerProfile as CustomerProfileData } from '@/lib/auth-client';
import { getCustomerAvatarInitials } from '@/lib/customer-profile';

export function CustomerProfile() {
  const { state } = useAuth();
  const [profile, setProfile] = useState<CustomerProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void loadCustomerProfile().then((result) => {
      if (!active) return;
      setProfile(result);
      setDisplayName(result.displayName);
    }).catch((caught: unknown) => {
      if (active) setError(caught instanceof AuthClientError ? caught.message : 'Unable to load your profile.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateCustomerProfile(displayName.trim());
      setProfile(updated);
      setDisplayName(updated.displayName);
      setEditing(false);
      setNotice('Your profile has been updated.');
    } catch (caught) {
      setError(caught instanceof AuthClientError ? caught.message : 'Unable to save your profile.');
    } finally {
      setSaving(false);
    }
  }

  const name = profile?.displayName ?? (state.status === 'authenticated' ? state.user.displayName : 'Customer');

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mb-8">
        <p className="text-xs font-bold tracking-[.18em] text-blue-700">CUSTOMER ACCOUNT</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">Welcome, {name}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">Manage your TKS Enterprises account information.</p>
      </div>

      {loading ? (
        <section aria-busy="true" className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"><div className="h-20 w-20 rounded-full bg-slate-200 motion-safe:animate-pulse motion-reduce:animate-none" /><div className="mt-6 h-5 w-48 rounded bg-slate-200 motion-safe:animate-pulse motion-reduce:animate-none" /><div className="mt-3 h-4 w-full max-w-md rounded bg-slate-100 motion-safe:animate-pulse motion-reduce:animate-none" /><span className="sr-only">Loading your profile</span></section>
      ) : error && !profile ? (
        <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">{error}</p>
      ) : profile ? (
        <section aria-labelledby="profile-heading" className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex flex-col gap-5 border-b border-slate-100 pb-6 sm:flex-row sm:items-center">
            <div aria-label={`Avatar for ${profile.displayName}`} role="img" className="grid size-20 shrink-0 place-items-center rounded-full bg-blue-100 text-2xl font-semibold text-blue-800 ring-4 ring-blue-50">{getCustomerAvatarInitials(profile.displayName)}</div>
            <div className="min-w-0 flex-1">
              <h2 id="profile-heading" className="text-xl font-semibold text-slate-950">Profile information</h2>
              <p className="mt-1 text-sm text-slate-600">Your account profile is visible only to you.</p>
            </div>
            {!editing && <button type="button" onClick={() => { setEditing(true); setError(null); setNotice(null); }} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2">Edit profile</button>}
          </div>

          {notice && <p role="status" className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
          {error && <p role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

          {editing ? (
            <form onSubmit={saveProfile} className="mt-6 max-w-xl space-y-5">
              <label htmlFor="profile-display-name" className="block text-sm font-medium text-slate-800">Full name
                <input id="profile-display-name" name="displayName" autoComplete="name" minLength={2} maxLength={120} required value={displayName} onChange={(event) => setDisplayName(event.target.value)} className="mt-2 min-h-12 w-full rounded-xl border border-slate-300 px-4 text-sm outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10" />
              </label>
              <div className="flex flex-col gap-3 sm:flex-row">
                <button type="submit" disabled={saving} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-wait disabled:opacity-60">{saving ? 'Saving…' : 'Save changes'}</button>
                <button type="button" disabled={saving} onClick={() => { setDisplayName(profile.displayName); setEditing(false); setError(null); }} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">Cancel</button>
              </div>
            </form>
          ) : (
            <dl className="mt-6 grid gap-5 sm:grid-cols-2">
              <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Full name</dt><dd className="mt-1 break-words text-sm font-medium text-slate-900">{profile.displayName}</dd></div>
              <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Email address</dt><dd className="mt-1 break-all text-sm font-medium text-slate-900">{profile.email}</dd></div>
              <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Email status</dt><dd className="mt-1 text-sm font-medium text-slate-900">{profile.emailVerifiedAt ? 'Verified' : 'Not verified'}</dd></div>
              <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Member since</dt><dd className="mt-1 text-sm font-medium text-slate-900">{new Date(profile.createdAt).toLocaleDateString()}</dd></div>
            </dl>
          )}
          <p className="mt-8 border-t border-slate-100 pt-5 text-xs leading-5 text-slate-500">Password changes are not available in account settings yet. Contact TKS support if you need help changing your password.</p>
        </section>
      ) : null}
    </main>
  );
}
