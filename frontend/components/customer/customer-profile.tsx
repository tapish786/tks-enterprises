'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-provider';
import {
  AuthClientError,
  changeCustomerPassword,
  loadCustomerProfile,
  saveCustomerProfile,
  submitAccountDeletionRequest,
  type CustomerProfile as CustomerProfileData,
} from '@/lib/auth-client';
import { getCustomerAvatarInitials } from '@/lib/customer-profile';

type Section = 'overview' | 'security' | 'account';
const fieldClass = 'mt-2 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-4 text-sm text-slate-900 outline-none transition-[border-color,box-shadow] duration-200 placeholder:text-slate-400 focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10 disabled:bg-slate-50';
const buttonClass = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-700 px-5 text-sm font-semibold text-white shadow-sm transition-[background-color,transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:bg-blue-800 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60 disabled:hover:translate-y-0';

export function CustomerProfile() {
  const { state } = useAuth();
  const router = useRouter();
  const [profile, setProfile] = useState<CustomerProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [section, setSection] = useState<Section>('overview');
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [deletionPassword, setDeletionPassword] = useState('');
  const [confirmDeletion, setConfirmDeletion] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void loadCustomerProfile().then((result) => {
      if (!active) return;
      setProfile(result);
      setForm(result);
    }).catch((caught: unknown) => {
      if (active) setError(caught instanceof AuthClientError ? caught.message : 'Unable to load your profile.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  function setForm(data: CustomerProfileData) {
    setDisplayName(data.displayName);
    setPhone(data.phone ?? '');
    setCompanyName(data.companyName ?? '');
  }

  function switchSection(next: Section) {
    setSection(next);
    setError(null);
    setNotice(null);
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile || saving) return;
    setSaving(true); setError(null); setNotice(null);
    try {
      const updated = await saveCustomerProfile({ displayName: displayName.trim(), phone: phone.trim() || null, companyName: companyName.trim() || null });
      setProfile(updated); setForm(updated); setEditing(false); setNotice('Your profile has been updated.');
    } catch (caught) {
      setError(caught instanceof AuthClientError ? caught.message : 'Unable to save your profile.');
    } finally { setSaving(false); }
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (newPassword !== confirmPassword) { setError('The new passwords do not match.'); return; }
    if (newPassword.length < 12) { setError('Use at least 12 characters for your new password.'); return; }
    setSaving(true); setError(null); setNotice(null);
    try {
      await changeCustomerPassword(currentPassword, newPassword);
      setNotice('Password changed. Sign in again with your new password.');
      window.setTimeout(() => router.replace('/login'), 900);
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
    } catch (caught) {
      setError(caught instanceof AuthClientError ? caught.message : 'Unable to change your password.');
    } finally { setSaving(false); }
  }

  async function requestDeletion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setError(null); setNotice(null);
    try {
      await submitAccountDeletionRequest(deletionPassword);
      const refreshed = await loadCustomerProfile();
      setProfile(refreshed); setDeletionPassword(''); setConfirmDeletion(false);
      setNotice('Your deletion request was submitted for review. Your account has not been deleted.');
    } catch (caught) {
      setError(caught instanceof AuthClientError ? caught.message : 'Unable to submit your request.');
    } finally { setSaving(false); }
  }

  const name = profile?.displayName ?? (state.status === 'authenticated' ? state.user.displayName : 'Customer');
  const navItems: { id: Section; label: string; short: string }[] = [
    { id: 'overview', label: 'Profile overview', short: 'Overview' },
    { id: 'security', label: 'Account security', short: 'Security' },
    { id: 'account', label: 'Account management', short: 'Account' },
  ];

  return (
    <main className="customer-motion mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mb-8 animate-rise-in">
        <p className="text-xs font-bold tracking-[.18em] text-blue-800">CUSTOMER ACCOUNT</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">Welcome, {name}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">Your profile, security and account preferences.</p>
      </div>

      {loading ? <section aria-busy="true" className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"><div className="h-20 w-20 rounded-full bg-slate-200 motion-safe:animate-pulse motion-reduce:animate-none"/><div className="mt-6 h-5 w-48 rounded bg-slate-200 motion-safe:animate-pulse motion-reduce:animate-none"/><div className="mt-3 h-4 w-full max-w-md rounded bg-slate-100 motion-safe:animate-pulse motion-reduce:animate-none"/><span className="sr-only">Loading your profile</span></section>
      : error && !profile ? <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">{error}</p>
      : profile ? <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="animate-rise-in rounded-3xl border border-slate-200 bg-white p-5 shadow-sm [animation-delay:80ms] lg:h-fit">
          <div className="flex items-center gap-3 border-b border-slate-100 px-1 pb-5">
            <div role="img" aria-label={`Avatar for ${profile.displayName}`} className="grid size-12 shrink-0 animate-avatar-in place-items-center rounded-2xl bg-blue-100 text-sm font-bold text-blue-800 ring-4 ring-blue-50">{getCustomerAvatarInitials(profile.displayName)}</div>
            <div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-950">{profile.displayName}</p><p className="truncate text-xs text-slate-500">{profile.email}</p></div>
          </div>
          <nav aria-label="Account sections" className="mt-4 grid gap-1">
            {navItems.map((item) => <button key={item.id} type="button" aria-current={section === item.id ? 'page' : undefined} onClick={() => switchSection(item.id)} className={`flex min-h-11 items-center justify-between rounded-xl px-3 text-left text-sm transition-[background-color,color,transform] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${section === item.id ? 'bg-blue-50 font-semibold text-blue-800' : 'text-slate-600 hover:translate-x-0.5 hover:bg-slate-50 hover:text-slate-950'}`}><span>{item.label}</span>{section === item.id && <span aria-hidden="true" className="size-1.5 rounded-full bg-blue-700"/>}</button>)}
          </nav>
          <p className="mt-6 border-t border-slate-100 px-1 pt-4 text-xs leading-5 text-slate-500">Need help? <a className="font-semibold text-blue-800 underline-offset-4 hover:underline" href="/contact">Contact support</a></p>
        </aside>

        <section key={section} className="animate-rise-in rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8 [animation-delay:120ms]" aria-live="polite">
          {notice && <p role="status" className="mb-5 animate-message-in rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
          {error && <p role="alert" className="mb-5 animate-message-in rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

          {section === 'overview' && <div>
            <div className="flex flex-col gap-5 border-b border-slate-100 pb-6 sm:flex-row sm:items-center">
              <div className="grid size-20 shrink-0 animate-avatar-in place-items-center rounded-3xl bg-gradient-to-br from-blue-100 to-indigo-100 text-2xl font-semibold text-blue-900 ring-4 ring-blue-50">{getCustomerAvatarInitials(profile.displayName)}</div>
              <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className="text-xl font-semibold text-slate-950">{profile.displayName}</h2>{profile.emailVerifiedAt ? <span className="animate-badge-in inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800"><span aria-hidden="true" className="grid size-4 place-items-center rounded-full bg-emerald-600 text-[10px] text-white">✓</span>Verified</span> : <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">Email not verified</span>}</div><p className="mt-1 break-all text-sm text-slate-600">{profile.email}</p><p className="mt-2 text-sm text-slate-500">Customer account</p></div>
              {!editing && <button type="button" onClick={() => { setEditing(true); setError(null); setNotice(null); }} className={buttonClass}>Edit profile</button>}
            </div>
            {editing ? <form onSubmit={saveProfile} className="mt-6 grid max-w-2xl gap-5 sm:grid-cols-2">
              <label htmlFor="profile-name" className="block text-sm font-medium text-slate-800">Full name<input id="profile-name" name="displayName" autoComplete="name" minLength={2} maxLength={120} required value={displayName} onChange={(event) => setDisplayName(event.target.value)} className={fieldClass}/></label>
              <label htmlFor="profile-phone" className="block text-sm font-medium text-slate-800">Phone number <span className="font-normal text-slate-500">(optional)</span><input id="profile-phone" name="phone" type="tel" autoComplete="tel" maxLength={40} value={phone} onChange={(event) => setPhone(event.target.value)} className={fieldClass}/></label>
              <label htmlFor="profile-company" className="block text-sm font-medium text-slate-800 sm:col-span-2">Company name <span className="font-normal text-slate-500">(optional)</span><input id="profile-company" name="companyName" autoComplete="organization" maxLength={120} value={companyName} onChange={(event) => setCompanyName(event.target.value)} className={fieldClass}/></label>
              <div className="flex flex-col gap-3 sm:col-span-2 sm:flex-row"><button type="submit" disabled={saving} className={buttonClass}>{saving ? <><span className="mr-2 size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true"/>Saving…</> : 'Save changes'}</button><button type="button" disabled={saving} onClick={() => { setForm(profile); setEditing(false); setError(null); }} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 px-5 text-sm font-semibold text-slate-700 transition-colors duration-200 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-60">Cancel</button></div>
            </form> : <><dl className="mt-6 grid gap-x-8 gap-y-6 sm:grid-cols-2">
              <Detail label="Full name" value={profile.displayName}/><Detail label="Email address" value={profile.email}/><Detail label="Phone number" value={profile.phone || 'Not added'}/><Detail label="Company" value={profile.companyName || 'Not added'}/><Detail label="Email status" value={profile.emailVerifiedAt ? 'Verified' : 'Not verified'}/><Detail label="Member since" value={dateLabel(profile.createdAt)}/>
            </dl><div className="mt-8 grid gap-4 border-t border-slate-100 pt-6 sm:grid-cols-2"><InfoCard title="Account status" value="Active" detail="Your customer account is in good standing."/><InfoCard title="Last sign in" value={profile.lastLoginAt ? dateLabel(profile.lastLoginAt) : 'No sign-in recorded'} detail="Shown from your account’s recorded sign-in data."/></div></>}
          </div>}

          {section === 'security' && <div className="max-w-2xl"><Heading eyebrow="SECURITY" title="Protect your account" description="Change your password. You’ll be signed out on all devices after the update."/><form onSubmit={savePassword} className="mt-7 space-y-5">
            <PasswordField id="current-password" label="Current password" value={currentPassword} onChange={setCurrentPassword} autoComplete="current-password" required/>
            <PasswordField id="new-password" label="New password" value={newPassword} onChange={setNewPassword} autoComplete="new-password" minLength={12} required/><p className="-mt-3 text-xs text-slate-500">Use at least 12 characters.</p>
            <PasswordField id="confirm-password" label="Confirm new password" value={confirmPassword} onChange={setConfirmPassword} autoComplete="new-password" minLength={12} required/>
            <button type="submit" disabled={saving} className={buttonClass}>{saving ? 'Updating…' : 'Update password'}</button>
          </form><div className="mt-8 rounded-2xl bg-slate-50 p-4"><p className="text-sm font-semibold text-slate-900">Email address</p><p className="mt-1 text-sm text-slate-600">{profile.email} <span className={profile.emailVerifiedAt ? 'text-emerald-700' : 'text-amber-700'}>· {profile.emailVerifiedAt ? 'Verified' : 'Not verified'}</span></p><p className="mt-2 text-xs leading-5 text-slate-500">Email changes require a separate verification process and aren’t available here.</p></div></div>}

          {section === 'account' && <div className="max-w-2xl"><Heading eyebrow="ACCOUNT MANAGEMENT" title="Your account and data" description="Review trusted account activity or submit a deletion request."/><div className="mt-7 rounded-2xl border border-slate-200 p-5"><h3 className="font-semibold text-slate-950">Account activity</h3><dl className="mt-4 grid gap-4 sm:grid-cols-2"><Detail label="Account created" value={dateLabel(profile.createdAt)}/><Detail label="Last sign in" value={profile.lastLoginAt ? dateLabel(profile.lastLoginAt) : 'No sign-in recorded'}/></dl><p className="mt-4 text-xs leading-5 text-slate-500">Only dates recorded by your account are shown. This page does not keep a detailed login history.</p></div>
            <div className="mt-6 rounded-2xl border border-rose-200 bg-rose-50/50 p-5"><h3 className="font-semibold text-rose-950">Request account deletion</h3>{profile.deletionRequest?.status === 'PENDING' ? <p role="status" className="mt-2 text-sm leading-6 text-rose-900">Your request is recorded (submitted {dateLabel(profile.deletionRequest.requestedAt)}). Your account remains active; contact <a href="/contact" className="font-semibold underline underline-offset-2">TKS support</a> for follow-up.</p> : <><p className="mt-2 text-sm leading-6 text-slate-700">This records a request for TKS support. It does not delete your account or remove account data.</p><form onSubmit={requestDeletion} className="mt-5 space-y-4"><PasswordField id="deletion-password" label="Confirm with your current password" value={deletionPassword} onChange={setDeletionPassword} autoComplete="current-password" required/><label className="flex cursor-pointer items-start gap-3 text-sm text-slate-700"><input type="checkbox" checked={confirmDeletion} onChange={(event) => setConfirmDeletion(event.target.checked)} required className="mt-0.5 size-4 rounded border-slate-300 text-rose-700 focus:ring-rose-600"/><span>I understand this records a request; it does not delete my account now.</span></label><button type="submit" disabled={saving || !confirmDeletion} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-rose-700 px-5 text-sm font-semibold text-white transition-colors duration-200 hover:bg-rose-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">{saving ? 'Submitting…' : 'Submit deletion request'}</button></form></>}</div>
          </div>}
        </section>
      </div> : null}
    </main>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt><dd className="mt-1 break-words text-sm font-medium text-slate-900">{value}</dd></div>;
}

function InfoCard({ title, value, detail }: { title: string; value: string; detail: string }) {
  return <div className="rounded-2xl border border-slate-200 p-4 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-md"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p><p className="mt-2 text-base font-semibold text-slate-950">{value}</p><p className="mt-1 text-xs leading-5 text-slate-500">{detail}</p></div>;
}

function Heading({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return <header><p className="text-xs font-bold tracking-[.16em] text-blue-800">{eyebrow}</p><h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">{title}</h2><p className="mt-2 text-sm leading-6 text-slate-600">{description}</p></header>;
}

function PasswordField(props: { id: string; label: string; value: string; onChange(value: string): void; autoComplete: string; required?: boolean; minLength?: number }) {
  return <label htmlFor={props.id} className="block text-sm font-medium text-slate-800">{props.label}<input id={props.id} type="password" autoComplete={props.autoComplete} required={props.required} minLength={props.minLength} maxLength={1024} value={props.value} onChange={(event) => props.onChange(event.target.value)} className={fieldClass}/></label>;
}

function dateLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unavailable' : date.toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
}
