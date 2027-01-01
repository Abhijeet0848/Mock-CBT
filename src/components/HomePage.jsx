import React from 'react';
import Icon from './Icons.jsx';
import { BrandMark } from './ui.jsx';
import { normalizeExamConfig } from '../lib/examConfig.js';

export default function HomePage({ examConfig, questionCount, mongoStatus, onNavigate, authUser }) {
  const cfg = normalizeExamConfig(examConfig);
  const actions = [
    { id: 'upload', icon: 'upload', title: 'Import Question Paper', desc: 'Upload a PDF, parse questions, and save to your bank.', tone: 'bg-blue-50 text-blue-700 border-blue-100' },
    { id: 'bank', icon: 'book', title: 'Question Bank', desc: 'Review, edit, and manage imported questions.', tone: 'bg-emerald-50 text-emerald-700 border-emerald-100' },
    { id: 'test', icon: 'play', title: 'Start Mock Test', desc: 'Take a timed test with strict exam mode.', tone: 'bg-amber-50 text-amber-700 border-amber-100' },
    { id: 'history', icon: 'history', title: 'History & Results', desc: 'Track previous attempts and performance.', tone: 'bg-violet-50 text-violet-700 border-violet-100' },
  ];

  return (
    <div className="mx-auto max-w-[1220px] px-4 py-8 sm:px-6">
      <section className="card overflow-hidden p-6 sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <div className="mb-4 flex items-center gap-3">
              <BrandMark brand={cfg.brand} />
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Welcome{authUser?.name ? `, ${authUser.name}` : ''}</p>
                <h1 className="text-2xl font-bold tracking-tight text-[#0b1f3a] sm:text-3xl">{cfg.name}</h1>
              </div>
            </div>
            <p className="text-sm leading-6 text-slate-600 sm:text-base">
              Upload exam papers, parse questions, build your own question bank, and run timed mock tests in one place.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <button type="button" className="btn-primary" onClick={() => onNavigate('upload')}>
                <Icon name="upload" size={16} /> Import PDF
              </button>
              <button type="button" className="btn-secondary" onClick={() => onNavigate('test')}>
                <Icon name="play" size={16} /> Start Test
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:min-w-[280px]">
            <div className="rounded-[14px] border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-medium text-slate-500">Questions in bank</p>
              <p className="mt-1 text-2xl font-bold text-[#0b1f3a] num">{questionCount}</p>
            </div>
            <div className="rounded-[14px] border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-medium text-slate-500">Storage</p>
              <p className={`mt-1 text-sm font-semibold ${mongoStatus?.connected ? 'text-emerald-700' : 'text-amber-700'}`}>
                {mongoStatus?.connected ? 'Database connected' : 'Database unavailable'}
              </p>
            </div>
            <div className="col-span-2 rounded-[14px] border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Current exam preset</p>
              <p className="mt-1 text-sm font-semibold text-slate-800">{cfg.name}</p>
              <p className="mt-0.5 text-xs text-slate-500">{cfg.subtitle}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {actions.map((a) => (
          <button key={a.id} type="button" onClick={() => onNavigate(a.id)} className="card card-hover p-5 text-left">
            <div className={`inline-flex h-10 w-10 items-center justify-center rounded-[10px] border ${a.tone}`}>
              <Icon name={a.icon} size={18} />
            </div>
            <h2 className="mt-4 text-base font-semibold text-[#0b1f3a]">{a.title}</h2>
            <p className="mt-1.5 text-sm leading-6 text-slate-500">{a.desc}</p>
          </button>
        ))}
      </section>
    </div>
  );
}
