import React, { useState, useEffect } from 'react';
import { BarChart2 } from 'lucide-react';
import { api } from '../api';
import { useToast } from '../context/ToastContext';

export default function StatsPage() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const { showToast } = useToast();

  useEffect(() => {
    setLoading(true);
    api.getStats()
      .then((data) => setStats(data))
      .catch((err) => showToast('Failed to load stats: ' + err.message, 'error'))
      .finally(() => setLoading(false));
  }, [showToast]);

  if (loading) {
    return (
      <div className="py-24 flex flex-col items-center justify-center">
        <div className="w-10 h-10 border-4 border-nobunaga-red border-t-transparent animate-spin mb-3" />
        <p className="label">Gathering your stats…</p>
      </div>
    );
  }

  const heatmap = stats?.heatmap || [];
  const accuracyTrend = stats?.accuracy_trend || [];
  const dueForecast = stats?.due_forecast || [];
  const starDist = stats?.star_distribution || { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  const maxForecast = Math.max(0, ...dueForecast.slice(0, 7).map((d) => d.due_count || 0));
  const formatDay = (iso) =>
    new Date(`${iso}T00:00:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });

  // Heatmap color intensity helper (ink-on-paper reds)
  const getHeatmapColor = (count) => {
    if (count === 0) return 'bg-nobunaga-dark/[0.07]';
    if (count <= 5) return 'bg-nobunaga-red/25';
    if (count <= 15) return 'bg-nobunaga-red/50';
    if (count <= 30) return 'bg-nobunaga-red/75';
    return 'bg-nobunaga-red';
  };

  const total = stats?.total_reviews_done || 0;
  const KPIS = [
    { label: 'Total reviews', value: total, note: `${stats?.reviewed_today || 0} today` },
    { label: 'Best streak', value: `${stats?.longest_streak || 0}d`, note: `Current: ${stats?.current_streak || 0} day${stats?.current_streak === 1 ? '' : 's'}` },
    { label: 'Accuracy', value: total ? `${stats.overall_accuracy}%` : '—', note: 'Answers recalled correctly', red: true },
    { label: 'Mastered 5★', value: starDist['5'] || 0, note: 'Interval over 30 days' },
  ];

  const barRow = (label, pct, value, muted) => (
    <div className="flex items-center gap-3 text-xs">
      <span className="w-24 text-slate-600 font-mono text-[11px] shrink-0">{label}</span>
      <div className="flex-1 bar h-3"><div className="bar-fill" style={{ width: `${pct}%` }} /></div>
      <span className={`w-20 text-right font-bold shrink-0 ${muted ? 'text-slate-400 font-normal' : ''}`}>{value}</span>
    </div>
  );

  return (
    <div className="page-wrap space-y-10 animate-fade-in">
      <section className="border-b border-nobunaga-dark/15 pb-8 space-y-4">
        <div className="kicker"><BarChart2 size={13} /> Your record</div>
        <h1 className="h-display text-5xl sm:text-7xl">The <span className="text-nobunaga-red">Record</span>.</h1>
        <p className="text-slate-700 font-medium max-w-xl">Proof of the habit: how much you review, how well you recall, and what's coming up.</p>
      </section>

      {/* KPI strip */}
      <section className="grid grid-cols-2 md:grid-cols-4 border-2 border-nobunaga-dark bg-white">
        {KPIS.map((k, i) => (
          <div key={k.label} className={`p-5 sm:p-6 ${i % 2 === 1 ? 'border-l-2' : ''} ${i >= 2 ? 'border-t-2 md:border-t-0' : ''} ${i === 2 ? 'md:border-l-2' : ''} border-nobunaga-dark/10`}>
            <div className="label">{k.label}</div>
            <div className={`font-display text-5xl mt-2 leading-none ${k.red ? 'text-nobunaga-red' : ''}`}>{k.value}</div>
            <div className="text-[11px] text-slate-500 mt-2">{k.note}</div>
          </div>
        ))}
      </section>

      {/* Heatmap */}
      <section className="panel p-6">
        <div className="flex flex-wrap justify-between items-end gap-3 mb-5">
          <div>
            <h2 className="h-section">Activity, last 26 weeks</h2>
            <p className="text-xs text-slate-500 mt-1">Every square is a day. Consistency beats intensity.</p>
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-bold uppercase tracking-wider">
            <span>Less</span>
            {[0, 3, 10, 20, 40].map((c) => <div key={c} className={`w-3 h-3 ${getHeatmapColor(c)}`} />)}
            <span>More</span>
          </div>
        </div>
        <div className="overflow-x-auto pb-2">
          <div className="flex gap-1 min-w-[560px]">
            {Array.from({ length: 26 }).map((_, colIdx) => (
              <div key={colIdx} className="flex flex-col gap-1 flex-1">
                {Array.from({ length: 7 }).map((_, rowIdx) => {
                  const daysAgo = (25 - colIdx) * 7 + (6 - rowIdx);
                  const item = heatmap[heatmap.length - 1 - daysAgo];
                  const count = item ? item.count : 0;
                  return (
                    <div
                      key={rowIdx}
                      title={`${item ? item.date : ''}: ${count} review${count === 1 ? '' : 's'}`}
                      className={`aspect-square w-full transition-transform hover:scale-125 ${getHeatmapColor(count)} ${daysAgo === 0 ? 'ring-2 ring-nobunaga-dark' : ''}`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="panel p-6">
          <h2 className="h-section">Due forecast</h2>
          <p className="text-xs text-slate-500 mt-1 mb-6">Words scheduled over the next week (overdue words count toward today)</p>
          <div className="space-y-2.5">
            {dueForecast.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">No upcoming reviews yet.</div>
            ) : (
              dueForecast.slice(0, 7).map((item, idx) => (
                <React.Fragment key={item.date}>
                  {barRow(idx === 0 ? 'Today' : formatDay(item.date), maxForecast > 0 ? (item.due_count / maxForecast) * 100 : 0, `${item.due_count} word${item.due_count === 1 ? '' : 's'}`)}
                </React.Fragment>
              ))
            )}
          </div>
        </div>

        <div className="panel p-6">
          <h2 className="h-section">Accuracy trend</h2>
          <p className="text-xs text-slate-500 mt-1 mb-6">Share of correct answers on each of the last 7 days</p>
          <div className="space-y-2.5">
            {!total ? (
              <div className="p-8 text-center text-xs text-slate-500">Review some cards to start this chart.</div>
            ) : (
              accuracyTrend.slice(-7).map((item, idx, arr) => (
                <React.Fragment key={item.date}>
                  {barRow(idx === arr.length - 1 ? 'Today' : formatDay(item.date), item.accuracy ?? 0, item.accuracy == null ? 'no reviews' : `${item.accuracy}%`, item.accuracy == null)}
                </React.Fragment>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
