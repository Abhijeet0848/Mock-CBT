import React, { useState } from 'react';
import Icon from './Icons.jsx';
import { AlertBanner } from './ui.jsx';
import { changePassword } from '../lib/storage.js';

export default function AccountPage({ authUser, onLogout }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  async function handleChangePassword(e) {
    e.preventDefault();
    setBusy(true); setError(''); setOk('');
    try {
      await changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setOk('Password updated successfully.');
    } catch (err) {
      setError(err?.message || 'Could not change password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-[900px] px-4 py-8 sm:px-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-[#0b1f3a]">Account</h1>
        <p className="mt-1 text-sm text-slate-500">Manage your account and security.</p>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <div className="card p-5">
          <h2 className="text-sm font-bold text-slate-900">Profile</h2>
          <div className="mt-4 space-y-3 text-sm">
            <div><div className="text-xs font-medium text-slate-500">Name</div><div className="font-semibold text-slate-800">{authUser?.name || '-'}</div></div>
            <div><div className="text-xs font-medium text-slate-500">Email</div><div className="font-semibold text-slate-800">{authUser?.email || '-'}</div></div>
            <div><div className="text-xs font-medium text-slate-500">Mode</div><div className="font-semibold text-slate-800">{authUser?.demo ? 'Demo (local only)' : 'Signed in (database)'}</div></div>
          </div>
          <button type="button" onClick={onLogout} className="btn-secondary mt-5">
            <Icon name="arrowRight" size={14} /> Logout
          </button>
        </div>

        <div className="card p-5">
          <h2 className="text-sm font-bold text-slate-900">Change password</h2>
          <p className="mt-1 text-xs text-slate-500">Available for signed-in accounts.</p>
          {authUser?.demo ? (
            <div className="mt-4"><AlertBanner tone="blue" title="Demo account">Sign up/sign in to use password-protected account settings.</AlertBanner></div>
          ) : (
            <form onSubmit={handleChangePassword} className="mt-4 space-y-3">
              {error ? <AlertBanner tone="red" title="Error">{error}</AlertBanner> : null}
              {ok ? <AlertBanner tone="green" title="Success">{ok}</AlertBanner> : null}
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">Current password</span>
                <input className="input w-full" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">New password</span>
                <input className="input w-full" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={8} required />
              </label>
              <button type="submit" disabled={busy} className="btn-primary">
                {busy ? 'Updating...' : 'Update password'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
