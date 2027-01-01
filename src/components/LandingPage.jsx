import React from 'react';
import Icon from './Icons.jsx';
import { BrandMark } from './ui.jsx';
import { normalizeExamConfig } from '../lib/examConfig.js';

export default function LandingPage({ examConfig, onSignIn, onSignUp, onDemo }) {
  const cfg = normalizeExamConfig(examConfig);
  return (
    <div className="min-h-screen bg-[#f3f6fa]">
      <div className="mx-auto max-w-[1220px] px-4 py-6 sm:px-6 sm:py-10">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandMark brand={cfg.brand} />
            <div>
              <div className="text-base font-bold tracking-tight text-[#0b1f3a]">{cfg.name}</div>
              <div className="text-xs text-slate-500">Mock test & question bank platform</div>
            </div>
          </div>
          <div className="hidden items-center gap-2 sm:flex">
            <button type="button" className="btn-secondary" onClick={onSignIn}>Sign in</button>
            <button type="button" className="btn-primary" onClick={onSignUp}>Sign up</button>
          </div>
        </div>

        <div className="mt-10 grid gap-8 lg:grid-cols-2 lg:items-center">
          <div>
            <p className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
              Practice smarter
            </p>
            <h1 className="mt-4 text-4xl font-bold tracking-tight text-[#0b1f3a] sm:text-5xl">
              Turn exam papers into real mock tests.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-7 text-slate-600">
              Import PDF question papers, review parsed questions, build your question bank, and take timed tests with results and history.
            </p>

            <div className="mt-7 flex flex-wrap gap-3">
              <button type="button" className="btn-primary" onClick={onSignUp}>
                <Icon name="arrowRight" size={16} /> Get started
              </button>
              <button type="button" className="btn-secondary" onClick={onSignIn}>
                Sign in
              </button>
              <button type="button" className="btn-secondary" onClick={onDemo}>
                <Icon name="play" size={16} /> Check demo
              </button>
            </div>

            <p className="mt-4 text-xs text-slate-500">Demo runs locally in your browser. Sign up to save your data to the database.</p>
          </div>

          <div className="card p-6 sm:p-7">
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                { icon: 'upload', title: 'Import PDFs', desc: 'Parse question papers with OCR support for scanned PDFs.' },
                { icon: 'book', title: 'Question Bank', desc: 'Store and manage questions for repeated practice.' },
                { icon: 'play', title: 'Mock Tests', desc: 'Timed test mode with strict exam controls.' },
                { icon: 'history', title: 'Track Progress', desc: 'See scores, history, and review answers.' },
              ].map((f) => (
                <div key={f.title} className="rounded-[14px] border border-slate-200 bg-slate-50/70 p-4">
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] bg-white border border-slate-200 text-[#0b1f3a]">
                    <Icon name={f.icon} size={18} />
                  </div>
                  <h3 className="mt-3 text-sm font-semibold text-[#0b1f3a]">{f.title}</h3>
                  <p className="mt-1 text-sm leading-6 text-slate-500">{f.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
