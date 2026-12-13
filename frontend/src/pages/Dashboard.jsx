import React, { useState, useEffect } from 'react';
import { Flame, BookOpen, ArrowRight, CheckCircle2, GraduationCap, Target, TrendingUp, Library, Volume2 } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { speakJapanese } from '../utils/audio';

const STAR_META = {
  '1': { label: 'New', bg: 'bg-slate-400' },
  '2': { label: 'Early recall', bg: 'bg-amber-400' },
  '3': { label: 'Solidifying', bg: 'bg-sky-500' },
  '4': { label: 'Strong', bg: 'bg-indigo-500' },
  '5': { label: 'Mastered', bg: 'bg-nobunaga-red' }
};

export default function Dashboard({ summary, onStartLearn, onStartReview, onBrowseDecks, onViewStats }) {
  const { user, settings } = useAuth();
  const { showToast } = useToast();

  const [stats, setStats] = useState(null);
  const [plan, setPlan] = useState(null);
  const [nextDue, setNextDue] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const [statsData, planData, dueData] = await Promise.all([
          api.getStats(),
          api.getStudyToday(),
          api.getDueReviews({ limit: 1 })
        ]);
        setStats(statsData);
        setPlan(planData);
        setNextDue(dueData);
      } catch (err) {
        showToast('Could not load today\'s plan: ' + err.message, 'error');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [showToast]);

  const dueCount = summary?.due_count ?? plan?.due_count ?? 0;
  const queueSize = summary?.queue_size ?? 0;
  const dailyGoal = settings?.daily_goal || 20;
  const reviewedToday = summary?.reviewed_today ?? plan?.reviewed_today ?? 0;
  const streak = summary?.current_streak ?? stats?.current_streak ?? 0;
  const hasReviews = (stats?.total_reviews_done || 0) > 0;

  const newLimit = plan?.new_limit ?? settings?.daily_new_words ?? 10;
  const newToday = plan?.new_today ?? 0;
  const newRemaining = plan?.new_remaining_today ?? 0;
  const learnDone = !loading && newLimit > 0 && newRemaining === 0;
  const reviewDone = !loading && dueCount === 0 && queueSize > 0;
  const coreTotal = plan?.core_total || 1000;
  const coreIntroduced = plan?.core_introduced ?? 0;
  const coreMastered = plan?.core_mastered ?? 0;
  const corePct = Math.round((coreIntroduced / coreTotal) * 100);
  const daysToFinish = newLimit > 0 ? Math.ceil((coreTotal - coreIntroduced) / newLimit) : null;

  const nextReviewText = () => {
    const mins = nextDue?.next_due_in_minutes;
    if (mins == null) return null;
    if (mins < 60) return `in ${mins} min`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `in ~${hours} h`;
    const days = Math.round(hours / 24);
    return `in ~${days} day${days === 1 ? '' : 's'}`;
  };

  const dateLabel = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  const name = user?.is_guest ? 'Guest' : (user?.username || 'Learner');

  const starDist = stats?.star_distribution || { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  const totalInQueue = Object.values(starDist).reduce((a, b) => a + b, 0);

  return (
    <div className="page-wrap space-y-10 animate-fade-in">
      {/* Hero */}
      <section className="grid lg:grid-cols-[1fr_auto] gap-8 items-end border-b border-nobunaga-dark/15 pb-8">
        <div className="space-y-4">
          <div className="kicker">
            <span className="font-kanji">今日</span>
            <span>{dateLabel}</span>
          </div>
          <h1 className="h-display text-5xl sm:text-7xl break-words">
            Today's <span className="text-nobunaga-red">Plan</span>,<br />
            {name}.
          </h1>
          <p className="text-slate-700 text-base max-w-xl font-medium">
            {newLimit > 0
              ? <>Learn {newLimit} new everyday word{newLimit === 1 ? '' : 's'}, then clear your reviews. About fifteen focused minutes a day builds a real conversational vocabulary.</>
              : <>Clear your reviews to keep every word you have learned fresh.</>}
          </p>
        </div>
        <div className="flex lg:flex-col gap-3 lg:items-end">
          <div className="panel px-5 py-3 flex items-center gap-3">
            <Flame size={22} className={streak > 0 ? 'text-nobunaga-red fill-nobunaga-red' : 'text-slate-400'} />
            <div>
              <div className="font-display text-3xl leading-none">{streak}<span className="text-base text-slate-500 ml-1">day{streak === 1 ? '' : 's'}</span></div>
              <div className="label mt-1">Study streak</div>
            </div>
          </div>
          <div className="panel px-5 py-3 flex items-center gap-3">
            <Target size={22} className="text-nobunaga-red" />
            <div>
              <div className="font-display text-3xl leading-none">{reviewedToday}<span className="text-base text-slate-500 ml-1">/ {dailyGoal}</span></div>
              <div className="label mt-1">Reviews today</div>
            </div>
          </div>
        </div>
      </section>

      {/* Two steps */}
      <section className="grid md:grid-cols-2 gap-6">
        {/* Step 1: Learn */}
        <div className={`panel p-6 sm:p-8 flex flex-col justify-between gap-6 relative overflow-hidden ${learnDone ? '' : '!border-2 !border-nobunaga-dark'}`}>
          <div className="absolute -right-4 -top-6 font-kanji text-[140px] font-black text-nobunaga-red/[0.06] leading-none select-none pointer-events-none">学</div>
          <div className="space-y-3 relative">
            <div className="flex items-center justify-between">
              <span className="label">Step 01 • Learn</span>
              {learnDone && <span className="chip-green"><CheckCircle2 size={11} /> Done</span>}
            </div>
            <h2 className="h-display text-4xl sm:text-5xl">
              {newLimit === 0
                ? <>New words<br />paused</>
                : learnDone
                  ? <>{newToday} learned<br /><span className="text-nobunaga-red">today</span></>
                  : <>{newRemaining} new<br /><span className="text-nobunaga-red">words</span></>}
            </h2>
            <p className="text-sm text-slate-600">
              {newLimit === 0
                ? 'Set a daily amount of new words in Settings to continue the Core 1000 course.'
                : learnDone
                  ? 'Today\'s new words are done. Want to get ahead? Learn another batch.'
                  : 'From the Core 1000 daily-life course. Meet each word, hear it and see it in a sentence; then it joins your reviews.'}
            </p>
            {!loading && plan?.next_words?.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {plan.next_words.slice(0, 6).map((w) => (
                  <button
                    key={w.id}
                    onClick={() => speakJapanese(w.kana)}
                    className="group px-2.5 py-1 border border-nobunaga-dark/20 bg-nobunaga-cream/60 hover:border-nobunaga-red text-left transition-colors"
                    title={`${w.meaning}: tap to hear it`}
                  >
                    <span className="font-kanji font-bold text-nobunaga-dark">{w.kanji || w.kana}</span>
                    <Volume2 size={11} className="inline ml-1 text-slate-400 group-hover:text-nobunaga-red" />
                  </button>
                ))}
                {plan.next_words.length > 6 && <span className="text-xs text-slate-500 self-center">+{plan.next_words.length - 6} more</span>}
              </div>
            )}
          </div>
          <button
            onClick={onStartLearn}
            disabled={loading || !plan?.next_words?.length}
            className={learnDone ? 'btn-outline w-full' : 'btn-red btn-lg w-full'}
          >
            <GraduationCap size={20} />
            <span>{learnDone ? 'Learn More' : 'Start Learning'}</span>
            <ArrowRight size={18} />
          </button>
        </div>

        {/* Step 2: Review */}
        <div className={`p-6 sm:p-8 flex flex-col justify-between gap-6 relative overflow-hidden ${dueCount > 0 ? 'panel-ink' : 'panel'}`}>
          <div className={`absolute -right-4 -top-6 font-kanji text-[140px] font-black leading-none select-none pointer-events-none ${
            dueCount > 0 ? 'text-white/[0.06]' : 'text-nobunaga-red/[0.06]'
          }`}>習</div>
          <div className="space-y-3 relative">
            <div className="flex items-center justify-between">
              <span className={`label ${dueCount > 0 ? '!text-slate-400' : ''}`}>Step 02 • Review</span>
              {reviewDone && <span className="chip-green"><CheckCircle2 size={11} /> Done</span>}
            </div>
            <h2 className={`h-display text-4xl sm:text-5xl ${dueCount > 0 ? '!text-white' : ''}`}>
              {dueCount > 0
                ? <>{dueCount} card{dueCount === 1 ? '' : 's'}<br /><span className="text-nobunaga-red">due now</span></>
                : queueSize === 0 ? <>Queue<br />empty</> : <>All<br />caught up</>}
            </h2>
            <p className={`text-sm ${dueCount > 0 ? 'text-slate-300' : 'text-slate-600'}`}>
              {dueCount > 0
                ? 'Spaced repetition brings each word back right before you would forget it. Pick the meaning, and the SM-2 engine schedules its next visit.'
                : queueSize === 0
                  ? 'Learn your first words in Step 01, or add a themed deck from the library.'
                  : nextReviewText()
                    ? `Nothing due. Your next card comes back ${nextReviewText()}.`
                    : 'Nothing due right now.'}
            </p>
          </div>
          <button
            onClick={queueSize === 0 ? onBrowseDecks : onStartReview}
            disabled={loading}
            className={dueCount > 0 ? 'btn-red btn-lg w-full' : 'btn-outline w-full'}
          >
            {queueSize === 0 ? <Library size={20} /> : <BookOpen size={20} />}
            <span>{queueSize === 0 ? 'Browse Decks' : dueCount > 0 ? 'Start Review' : 'Practice Ahead'}</span>
            <ArrowRight size={18} />
          </button>
        </div>
      </section>

      {/* Core 1000 progress */}
      <section className="panel-paper p-6 sm:p-8 grid lg:grid-cols-[auto_1fr] gap-8 items-center">
        <div className="flex items-center gap-5">
          <div className="writing-vertical-rl text-xs font-bold tracking-[0.3em] text-nobunaga-red hidden sm:block">千語の道</div>
          <div>
            <div className="label mb-1">Kotoba Core 1000</div>
            <div className="font-display text-6xl sm:text-7xl leading-none">
              {coreIntroduced}
              <span className="text-2xl text-slate-500"> / {coreTotal}</span>
            </div>
            <div className="text-xs text-slate-600 mt-2 font-semibold">daily-life words learned</div>
          </div>
        </div>
        <div className="space-y-4">
          <div className="bar h-3"><div className="bar-fill" style={{ width: `${coreIntroduced > 0 ? Math.max(corePct, 1) : 0}%` }} /></div>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <div className="font-display text-2xl">{corePct}%</div>
              <div className="label">Course covered</div>
            </div>
            <div>
              <div className="font-display text-2xl">{coreMastered}</div>
              <div className="label">Strong (4★+)</div>
            </div>
            <div>
              <div className="font-display text-2xl">{daysToFinish ?? '—'}</div>
              <div className="label">{newLimit > 0 ? `Days left at ${newLimit}/day` : 'Days left'}</div>
            </div>
          </div>
        </div>
      </section>

      {/* Stats row */}
      <section className="grid lg:grid-cols-3 gap-6">
        <div className="panel p-6 lg:col-span-2">
          <div className="flex justify-between items-start gap-4 mb-5">
            <div>
              <h3 className="h-section">5-Star Mastery</h3>
              <p className="text-xs text-slate-500 mt-1">{totalInQueue} word{totalInQueue === 1 ? '' : 's'} in your review queue, by recall strength</p>
            </div>
            <button onClick={onViewStats} className="btn-ghost shrink-0">
              <TrendingUp size={14} /> Full stats
            </button>
          </div>
          <div className="w-full h-4 bg-nobunaga-dark/10 flex mb-5">
            {Object.entries(starDist).map(([star, count]) => {
              const width = totalInQueue > 0 ? (count / totalInQueue) * 100 : 0;
              return <div key={star} style={{ width: `${width}%` }} className={`${STAR_META[star].bg} h-full transition-all duration-500`} title={`${star}★: ${count}`} />;
            })}
          </div>
          <div className="grid grid-cols-5 gap-2">
            {Object.entries(starDist).map(([star, count]) => (
              <div key={star} className="text-center border-t-2 border-nobunaga-dark/10 pt-2">
                <div className="text-[11px] font-bold text-nobunaga-red tracking-tighter">{'★'.repeat(Number(star))}</div>
                <div className="font-display text-2xl">{count}</div>
                <div className="text-[10px] text-slate-500 font-semibold">{STAR_META[star].label}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="panel p-6 flex flex-col justify-between gap-4">
          <div>
            <div className="label mb-2">Accuracy</div>
            <div className="font-display text-6xl leading-none">{hasReviews ? `${stats.overall_accuracy}%` : '—'}</div>
            <p className="text-xs text-slate-500 mt-2">
              {hasReviews ? `Across ${stats.total_reviews_done} answer${stats.total_reviews_done === 1 ? "" : "s"}` : 'Answer some cards to see this.'}
            </p>
          </div>
          <div className="border-t border-nobunaga-dark/10 pt-4 text-xs text-slate-600 leading-relaxed">
            <span className="font-bold text-nobunaga-red uppercase tracking-wider text-[10px] block mb-1">Tip</span>
            A miss is useful: the word comes back later in the session and its interval resets, so practice lands where your memory is weakest.
          </div>
        </div>
      </section>
    </div>
  );
}
