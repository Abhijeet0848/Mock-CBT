import React, { useMemo } from 'react';
import Icon from './Icons.jsx';
import { EmptyState, PageHeader, ProgressBar, StatCard } from './ui.jsx';

function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function TrendChart({ attempts }) {
  const ordered = [...attempts].reverse();
  const width = 640;
  const height = 120;
  const pad = 18;
  const points = ordered.map((a, i) => {
    const x = ordered.length === 1 ? width / 2 : pad + (i / (ordered.length - 1)) * (width - pad * 2);
    const y = height - pad - (Math.max(0, Math.min(100, a.percentage || 0)) / 100) * (height - pad * 2);
    return { x, y, attempt: a };
  });

  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const area = points.length > 1
    ? `${line} L ${points[points.length - 1].x} ${height - pad} L ${points[0].x} ${height - pad} Z`
    : '';

  return (
    <div className="card p-4">
      <div className="mb-2 flex items-center justify-between">
        <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600">
          <Icon name="chart" size={14} className="text-blue-600" /> Score Trend (%)
        </p>
        <span className="text-[11px] text-slate-400">Oldest → Recent</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-32 w-full" role="img" aria-label="Score trend chart">
        <defs>
          <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#2563eb" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[25, 50, 75].map((pct) => {
          const y = height - pad - (pct / 100) * (height - pad * 2);
          return <line key={pct} x1={pad} y1={y} x2={width - pad} y2={y} stroke="#e2e9f2" strokeDasharray="4 4" />;
        })}
        {area && <path d={area} fill="url(#trendFill)" />}
        {points.length > 1 && <path d={line} fill="none" stroke="#2563eb" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
        {points.map((p, i) => (
          <g key={p.attempt.id || i}>
            <circle cx={p.x} cy={p.y} r="5" fill="#fff" stroke="#2563eb" strokeWidth="2.5" />
            <text x={p.x} y={p.y - 11} textAnchor="middle" fontSize="10" fontWeight="700" fill="#1e436f">
              {Math.round(p.attempt.percentage || 0)}%
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export default function HistoryPage({ history, onDeleteAttempt, onClearHistory }) {
  const summary = useMemo(() => {
    if (!history.length) return { best: 0, avg: 0, totalTime: 0, bestMarks: 0, recentAvg: 0, delta: 0 };
    const percentages = history.map((a) => a.percentage || 0);
    const bestIdx = percentages.indexOf(Math.max(...percentages));
    const recent = history.slice(0, 5).map((a) => a.percentage || 0);
    const recentAvg = Math.round((recent.reduce((s, n) => s + n, 0) / recent.length) * 10) / 10;
    const oldest = history[history.length - 1]?.percentage || 0;
    const latest = history[0]?.percentage || 0;
    return {
      best: percentages[bestIdx],
      bestMarks: history[bestIdx]?.marks || 0,
      avg: Math.round((percentages.reduce((s, n) => s + n, 0) / percentages.length) * 10) / 10,
      totalTime: history.reduce((s, a) => s + (a.timeTakenSeconds || 0), 0),
      recentAvg,
      delta: Math.round((latest - oldest) * 10) / 10,
    };
  }, [history]);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Progress Log"
        icon="history"
        title="Attempt History"
        subtitle="Track your mock test performance over time, including scores, accuracy trends, and time spent."
        actions={history.length > 0 ? (
          <button type="button" className="btn-secondary btn-sm" onClick={() => { if (window.confirm('Clear all attempt history?')) onClearHistory?.(); }}>
            <Icon name="trash" size={14} /> Clear History
          </button>
        ) : null}
      />

      {history.length === 0 ? (
        <EmptyState
          icon="history"
          title="No past attempts yet"
          description="Complete a timed mock test and your results will appear here so you can track your progress."
        />
      ) : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4 animate-fade-up stagger-1">
            <StatCard label="Total Attempts" value={history.length} sub="Mock tests taken" icon="history" tone="navy" />
            <StatCard label="Best Percentage" value={`${summary.best}%`} sub={`${summary.bestMarks} marks`} icon="trophy" tone="amber" />
            <StatCard label="Average %" value={`${summary.avg}%`} sub={`Recent 5: ${summary.recentAvg}%`} icon="chart" tone="blue" />
            <StatCard label="Total Time" value={formatDuration(summary.totalTime)} sub={`Progress: ${summary.delta >= 0 ? '+' : ''}${summary.delta}%`} icon="clock" tone="emerald" />
          </div>

          {history.length > 1 && (
            <div className="mb-5 animate-fade-up stagger-2">
              <TrendChart attempts={history} />
            </div>
          )}

          <div className="card overflow-hidden animate-fade-up stagger-3">
            <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">All Attempts</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th className="min-w-[180px]">Date</th>
                    <th className="min-w-[160px]">Exam</th>
                    <th className="whitespace-nowrap">Score</th>
                    <th className="min-w-[160px]">Percentage</th>
                    <th className="whitespace-nowrap">Correct / Total</th>
                    <th className="whitespace-nowrap">Time Taken</th>
                    <th className="whitespace-nowrap text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.map((item) => (
                    <tr key={item.id}>
                      <td className="font-medium text-slate-800 whitespace-nowrap">
                        {new Date(item.date).toLocaleString()}
                      </td>
                      <td className="text-slate-700">{item.examName || 'Mock Test'}</td>
                      <td className="whitespace-nowrap">
                        <span className="num font-bold text-slate-900">
                          {item.marks ?? item.score}
                          <span className="font-medium text-slate-400"> / {item.maxMarks ?? item.total}</span>
                        </span>
                      </td>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <ProgressBar
                            value={item.percentage || 0}
                            tone={(item.percentage || 0) >= 70 ? 'emerald' : (item.percentage || 0) >= 40 ? 'amber' : 'rose'}
                            className="h-1.5 flex-1"
                          />
                          <span className="num w-10 text-right text-xs font-bold text-blue-700">{item.percentage}%</span>
                        </div>
                      </td>
                      <td className="num text-slate-700 whitespace-nowrap">
                        {item.score}/{item.total}
                      </td>
                      <td className="text-slate-600 whitespace-nowrap">
                        <Icon name="clock" size={12} className="mr-1 inline text-slate-400" />
                        {formatDuration(item.timeTakenSeconds)}
                      </td>
                      <td className="text-right">
                        <button type="button" onClick={() => onDeleteAttempt?.(item.id)} className="text-xs font-semibold text-rose-600 hover:underline">Delete</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
