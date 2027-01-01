import React from 'react';
import Icon from './Icons.jsx';
import { BrandMark } from './ui.jsx';
import { normalizeExamConfig } from '../lib/examConfig.js';

const NAV_ITEMS = [
  { id: 'home', label: 'Home', icon: 'layers' },
  { id: 'upload', label: 'Import', icon: 'upload' },
  { id: 'bank', label: 'Question Bank', icon: 'book' },
  { id: 'test', label: 'Start Test', icon: 'play' },
  { id: 'history', label: 'History', icon: 'history' },
  { id: 'account', label: 'Account', icon: 'shield' },
];

export default function Navbar({
  activePage,
  onNavigate,
  questionCount,
  isExamActive,
  mongoStatus,
  examConfig,
  authUser,
  onLogout,
  workspaceId,
}) {
  if (isExamActive) return null;

  const cfg = normalizeExamConfig(examConfig);

  return (
    <header className="sticky top-0 z-30 no-print">
      <div className="bg-gradient-to-r from-[#071426] via-[#0b1f3a] to-[#102947] text-white shadow-[0_6px_24px_-12px_rgba(7,20,38,0.6)]">
        <div className="mx-auto flex max-w-[1220px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="flex items-center gap-3 text-left group"
          >
            <BrandMark brand={cfg.brand} />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] font-bold tracking-tight sm:text-base">
                  {cfg.title}
                </span>
              </div>
              <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-300/90">
                <Icon name="layers" size={12} className="text-amber-300/90" />
                {cfg.subtitle}
                <span className="text-slate-500">•</span>
                <span className="num font-medium text-slate-200">
                  {questionCount} question{questionCount === 1 ? '' : 's'} in bank
                </span>
              </p>
            </div>
          </button>
        </div>
        <div className="h-[2px] bg-gradient-to-r from-amber-400/80 via-blue-500/40 to-transparent" />
      </div>

      <div className="border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1220px] items-center justify-between gap-3 px-4 sm:px-6">
          <nav className="flex items-center gap-1 overflow-x-auto py-1.5" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => {
              const isActive =
                activePage === item.id ||
                (item.id === 'upload' && activePage === 'preview') ||
                (item.id === 'test' && activePage === 'result');

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`relative inline-flex shrink-0 items-center gap-2 rounded-[9px] px-3.5 py-2 text-[13px] font-semibold transition-all ${
                    isActive
                      ? 'bg-[#0b1f3a] text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-[#0b1f3a]'
                  }`}
                >
                  <Icon name={item.icon} size={15} className={isActive ? 'text-amber-400' : 'text-slate-400'} />
                  {item.label}
                  {item.id === 'bank' && questionCount > 0 && (
                    <span className={`num rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                    }`}>
                      {questionCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <div className="hidden items-center gap-1.5 text-[11px] font-medium text-slate-400 md:flex">
              <Icon name="shield" size={13} className="text-emerald-500" />
              {authUser?.email || cfg.name}{workspaceId && workspaceId !== 'default' ? ` · ${workspaceId}` : ''}
            </div>
            {authUser && (
              <button type="button" onClick={onLogout} className="inline-flex items-center gap-1.5 rounded-[9px] border border-slate-200 px-3 py-2 text-[12px] font-semibold text-slate-600 hover:bg-slate-50">
                <Icon name="arrowRight" size={14} />
                Logout
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
