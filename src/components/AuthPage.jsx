import React, { useState } from 'react';
import Icon from './Icons.jsx';
import { BrandMark, AlertBanner } from './ui.jsx';
import { normalizeExamConfig } from '../lib/examConfig.js';

export default function AuthPage({ mode: initialMode = 'login', onLogin, onSignup, examConfig, busy, error, onBack }) {
  const [mode, setMode] = useState(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const cfg = normalizeExamConfig(examConfig);

  async function handleSubmit(e) {
    e.preventDefault();
    if (mode === 'signup') {
      await onSignup({ name: name.trim(), email: email.trim(), password });
    } else {
      await onLogin({ email: email.trim(), password });
    }
  }

  return (
    <div className="min-h-screen bg-[#f3f6fa] px-4 py-10">
      <div className="mx-auto max-w-md">
        <div className="mb-6 text-center">
          {onBack && <button type="button" onClick={onBack} className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-700"><Icon name="arrowRight" size={14} className="rotate-180" /> Back</button>}
          <div className="mx-auto mb-4 flex justify-center"><BrandMark brand={cfg.brand} /></div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0b1f3a]">{cfg.name}</h1>
          <p className="mt-1 text-sm text-slate-500">Sign in to save your question bank and test history.</p>
        </div>

        <div className="card p-6">
          <div className="mb-5 flex rounded-[10px] bg-slate-100 p-1">
            {['login', 'signup'].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`flex-1 rounded-[8px] px-3 py-2 text-sm font-semibold transition ${mode === m ? 'bg-white text-[#0b1f3a] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
              >
                {m === 'login' ? 'Log in' : 'Sign up'}
              </button>
            ))}
          </div>

          {error ? <div className="mb-4"><AlertBanner tone="red" title="Authentication error">{error}</AlertBanner></div> : null}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700">Name</span>
                <input className="input w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" autoComplete="name" required />
              </label>
            )}
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Email</span>
              <input className="input w-full" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" required />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">Password</span>
              <input className="input w-full" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required minLength={8} />
            </label>
            <button type="submit" disabled={busy} className="btn-primary w-full justify-center">
              <Icon name={mode === 'signup' ? 'checkCircle' : 'arrowRight'} size={16} />
              {busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Log in'}
            </button>
          </form>

          <p className="mt-4 text-center text-xs text-slate-500">
            {mode === 'signup' ? 'Already have an account?' : "Don't have an account?"}{' '}
            <button type="button" className="font-semibold text-[#0b1f3a] underline" onClick={() => setMode(mode === 'signup' ? 'login' : 'signup')}>
              {mode === 'signup' ? 'Log in' : 'Sign up'}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
