import React, { useState } from 'react';
import Icon from './Icons.jsx';

const TONE_CLASSES = {
  navy: { bg: 'bg-[#0b1f3a]', text: 'text-white', soft: 'bg-[#edf2f8]', icon: 'text-white', bar: 'bg-[#0b1f3a]' },
  blue: { bg: 'bg-blue-600', text: 'text-blue-700', soft: 'bg-blue-50', icon: 'text-blue-600', bar: 'bg-blue-600' },
  emerald: { bg: 'bg-emerald-600', text: 'text-emerald-700', soft: 'bg-emerald-50', icon: 'text-emerald-600', bar: 'bg-emerald-500' },
  amber: { bg: 'bg-amber-500', text: 'text-amber-700', soft: 'bg-amber-50', icon: 'text-amber-600', bar: 'bg-amber-500' },
  rose: { bg: 'bg-rose-500', text: 'text-rose-700', soft: 'bg-rose-50', icon: 'text-rose-600', bar: 'bg-rose-500' },
  purple: { bg: 'bg-purple-600', text: 'text-purple-700', soft: 'bg-purple-50', icon: 'text-purple-600', bar: 'bg-purple-600' },
  slate: { bg: 'bg-slate-600', text: 'text-slate-700', soft: 'bg-slate-100', icon: 'text-slate-600', bar: 'bg-slate-500' },
};

export function toneClasses(tone = 'blue') {
  return TONE_CLASSES[tone] || TONE_CLASSES.blue;
}

export function formatFileSize(bytes) {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function BrandMark({ size = 'md', brand = 'EXAM' }) {
  const dims = size === 'sm' ? 'h-9 w-9' : 'h-10 w-10';
  const label = String(brand || 'MockSetu').trim() || 'MockSetu';
  return (
    <span
      title={`${label} CBT`}
      className={`${dims} inline-flex shrink-0 items-center justify-center rounded-[12px] shadow-[0_3px_12px_rgba(0,0,0,0.28)] transition-transform duration-150 group-hover:scale-105`}
    >
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="brand-bg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#173866" />
            <stop offset="100%" stopColor="#071426" />
          </linearGradient>
          <linearGradient id="brand-accent" x1="30" y1="18" x2="52" y2="46" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fde68a" />
            <stop offset="50%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#d97706" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#brand-bg)" />
        <rect
          x="2.75"
          y="2.75"
          width="58.5"
          height="58.5"
          rx="15.25"
          stroke="#ffffff"
          strokeOpacity="0.18"
          strokeWidth="1.5"
        />
        <path
          d="M16 45 V21 L27.5 34.5 L34.5 26.5"
          stroke="#ffffff"
          strokeWidth="5.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M34.5 26.5 L48 19 V45"
          stroke="url(#brand-accent)"
          strokeWidth="5.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="48" cy="19" r="3.2" fill="#34d399" />
      </svg>
    </span>
  );
}

export function SyncBadge({ mongoStatus }) {
  const connected = !!mongoStatus?.connected;
  return (
    <span
      title={connected ? `Connected to database (${mongoStatus.dbName})` : mongoStatus?.error || 'Using local storage fallback'}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold backdrop-blur-sm ${
        connected
          ? 'border-emerald-400/35 bg-emerald-400/12 text-emerald-200'
          : 'border-amber-400/35 bg-amber-400/12 text-amber-200'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-emerald-400 animate-pulse-dot' : 'bg-amber-400'}`}
      />
      <span className="hidden sm:inline">{connected ? 'Database Connected' : 'Local Fallback'}</span>
      <Icon name={connected ? 'database' : 'wifiOff'} size={12} className="sm:hidden" />
    </span>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions, icon }) {
  return (
    <div className="page-header animate-fade-up">
      <div className="min-w-0">
        {eyebrow && (
          <div className="mb-2 flex items-center gap-2 text-blue-700">
            {icon && <Icon name={icon} size={14} />}
            <span className="eyebrow">{eyebrow}</span>
          </div>
        )}
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({ label, value, sub, icon, tone = 'blue', dark = false, className = '' }) {
  const t = toneClasses(tone);
  return (
    <div
      className={`relative overflow-hidden rounded-[14px] border p-4 card-hover ${
        dark
          ? 'border-[#163356] bg-gradient-to-br from-[#0f2b4d] to-[#0b1f3a] text-white shadow-md'
          : 'border-[#e2e9f2] bg-white shadow-xs'
      } ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={`eyebrow ${dark ? 'text-amber-300/90' : 'text-slate-500'}`}>{label}</p>
          <p className={`num mt-1.5 text-2xl font-bold tracking-tight ${dark ? 'text-white' : 'text-slate-900'}`}>
            {value}
          </p>
          {sub && (
            <p className={`mt-1 text-[11px] leading-snug ${dark ? 'text-slate-300' : 'text-slate-500'}`}>
              {sub}
            </p>
          )}
        </div>
        {icon && (
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${dark ? 'bg-white/10 text-amber-300' : t.soft + ' ' + t.icon}`}>
            <Icon name={icon} size={18} />
          </span>
        )}
      </div>
      {!dark && <div className={`absolute inset-x-0 bottom-0 h-[3px] ${t.bar} opacity-70`} />}
    </div>
  );
}

export function EmptyState({ icon = 'file', title, description, action }) {
  return (
    <div className="empty-state animate-pop-in">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-50 to-slate-100 text-[#1e436f] ring-1 ring-slate-200/80">
        <Icon name={icon} size={26} strokeWidth={1.6} />
      </div>
      <h3 className="mt-4 text-base font-bold text-slate-900">{title}</h3>
      {description && <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-slate-500">{description}</p>}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function StatusPill({ status }) {
  if (status === 'ok') return <span className="badge badge-ok"><Icon name="checkCircle" size={12} /> OK</span>;
  if (status === 'answer_missing') return <span className="badge badge-pending"><Icon name="clock" size={12} /> Key Pending</span>;
  return <span className="badge badge-review"><Icon name="alertTriangle" size={12} /> Needs Review</span>;
}

export function ProgressBar({ value, tone = 'blue', shimmer = false, className = 'h-2' }) {
  const t = toneClasses(tone);
  return (
    <div className={`w-full overflow-hidden rounded-full bg-slate-100 ${className}`}>
      <div
        className={`h-full rounded-full transition-[width] duration-300 ${t.bar} ${shimmer ? 'progress-shimmer' : ''}`}
        style={{ width: `${Math.max(0, Math.min(100, value || 0))}%` }}
      />
    </div>
  );
}

export function AlertBanner({ tone = 'rose', title, children, icon }) {
  const styles = {
    rose: 'border-rose-200 bg-rose-50/80 text-rose-900',
    amber: 'border-amber-200 bg-amber-50/80 text-amber-900',
    blue: 'border-blue-200 bg-blue-50/80 text-blue-900',
    emerald: 'border-emerald-200 bg-emerald-50/80 text-emerald-900',
  };
  const defaultIcon = { rose: 'alertCircle', amber: 'alertTriangle', blue: 'info', emerald: 'checkCircle' };
  return (
    <div className={`flex items-start gap-3 rounded-[12px] border px-4 py-3 text-sm animate-pop-in ${styles[tone] || styles.blue}`}>
      <Icon name={icon || defaultIcon[tone] || 'info'} size={18} className="mt-0.5" />
      <div className="min-w-0">
        {title && <p className="font-bold">{title}</p>}
        {children && <div className={title ? 'mt-0.5 text-[13px] opacity-90' : ''}>{children}</div>}
      </div>
    </div>
  );
}

export function ToggleCard({ checked, onChange, disabled, title, description, icon = 'sparkles' }) {
  return (
    <label className={`flex cursor-pointer items-start gap-3.5 rounded-[12px] border p-4 transition-all ${
      checked ? 'border-blue-200 bg-blue-50/50' : 'border-slate-200 bg-slate-50/60'
    } ${disabled ? 'cursor-not-allowed opacity-60' : 'hover:border-blue-300'}`}>
      <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${
        checked ? 'bg-blue-600 text-white' : 'bg-white text-slate-500 ring-1 ring-slate-200'
      }`}>
        <Icon name={icon} size={18} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-slate-900">{title}</span>
        {description && <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">{description}</span>}
      </span>
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="peer sr-only"
        />
        <span className="h-5 w-9 rounded-full bg-slate-300 transition-colors peer-checked:bg-blue-600 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-400 peer-focus-visible:ring-offset-2" />
        <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-xs transition-transform peer-checked:translate-x-4" />
      </span>
    </label>
  );
}

export function Dropzone({ id, label, badge, hint, file, accept, disabled, onChange, icon = 'file' }) {
  const [dragging, setDragging] = useState(false);

  function handleDrop(e) {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    const dropped = e.dataTransfer?.files?.[0];
    if (dropped) onChange(dropped);
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-semibold text-slate-800">{label}</label>
        {badge && <span className="badge badge-info text-[10px]">{badge}</span>}
      </div>
      {hint && <p className="mb-2 text-xs text-slate-500">{hint}</p>}

      <div
        onDragOver={(e) => { e.preventDefault(); if (!disabled) setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`relative rounded-[12px] border-2 border-dashed transition-all ${
          dragging
            ? 'border-blue-500 bg-blue-50/80 scale-[1.01]'
            : file
            ? 'border-emerald-300 bg-emerald-50/40'
            : 'border-slate-300 bg-slate-50/60 hover:border-blue-400 hover:bg-blue-50/30'
        }`}
      >
        <input
          id={id}
          type="file"
          accept={accept}
          disabled={disabled}
          onChange={(e) => onChange(e.target.files?.[0] || null)}
          className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          aria-label={label}
        />
        <div className="pointer-events-none flex flex-col items-center justify-center px-4 py-6 text-center">
          <span className={`flex h-11 w-11 items-center justify-center rounded-[12px] ring-1 ${
            file
              ? 'bg-emerald-100 text-emerald-700 ring-emerald-200'
              : 'bg-white text-[#1e436f] ring-slate-200 shadow-xs'
          }`}>
            <Icon name={file ? 'checkCircle' : icon} size={22} />
          </span>
          {file ? (
            <>
              <p className="mt-2.5 max-w-full truncate text-sm font-bold text-slate-900">{file.name}</p>
              <p className="mt-0.5 text-xs font-medium text-emerald-700">
                {formatFileSize(file.size)} • Click or drop to replace
              </p>
            </>
          ) : (
            <>
              <p className="mt-2.5 text-sm font-semibold text-slate-700">
                Drop PDF here or <span className="text-blue-600 underline decoration-blue-300 underline-offset-2">browse</span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">PDF only • Processed locally in your browser</p>
            </>
          )}
        </div>
      </div>
      {file && !disabled && (
        <button
          type="button"
          onClick={() => {
            const input = document.getElementById(id);
            if (input) input.value = '';
            onChange(null);
          }}
          className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-rose-600"
        >
          <Icon name="x" size={12} /> Remove file
        </button>
      )}
    </div>
  );
}

export function SearchField({ value, onChange, placeholder = 'Search…', className = '' }) {
  return (
    <div className={`relative ${className}`}>
      <Icon name="search" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="input pl-9 pr-3 py-1.5 text-xs"
      />
    </div>
  );
}

export function SegmentedTabs({ tabs, active, onChange, className = '' }) {
  return (
    <div className={`inline-flex flex-wrap items-center gap-1 rounded-[10px] border border-slate-200 bg-slate-100/80 p-1 ${className}`}>
      {tabs.map((tab) => {
        const isActive = active === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={`inline-flex items-center gap-1.5 rounded-[7px] px-3 py-1.5 text-xs font-semibold transition-all ${
              isActive
                ? 'bg-white text-[#0b1f3a] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.icon && <Icon name={tab.icon} size={13} />}
            {tab.label}
            {tab.count !== undefined && (
              <span className={`num rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                isActive ? 'bg-[#0b1f3a] text-white' : 'bg-slate-200/80 text-slate-600'
              }`}>
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
