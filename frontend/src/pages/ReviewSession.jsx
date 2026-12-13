import React, { useState, useEffect, useCallback, useMemo } from 'react';
import confetti from 'canvas-confetti';
import { Volume2, ChevronRight, RotateCcw, CheckCircle, XCircle, ArrowLeft, BookOpen, Check, X, ArrowRight, Clock, Eye, GraduationCap } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { speakJapanese } from '../utils/audio';

const MAX_RETRIES_PER_CARD = 2;

export default function ReviewSession({ onBackToDashboard, onBrowseDecks, onStartLearn, onProgressChanged }) {
  const { settings } = useAuth();
  const { showToast } = useToast();

  const [queue, setQueue] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // MCQ state for current card
  const [selectedOption, setSelectedOption] = useState(null);
  const [answered, setAnswered] = useState(false);
  const [isCorrect, setIsCorrect] = useState(false);
  const [lastResult, setLastResult] = useState(null);

  const [sessionLogs, setSessionLogs] = useState([]);
  const [startTime, setStartTime] = useState(Date.now());
  const [sessionCompleted, setSessionCompleted] = useState(false);
  const [nextReviewDue, setNextReviewDue] = useState(null);
  const [nextDueMins, setNextDueMins] = useState(null);
  const [isPracticeAhead, setIsPracticeAhead] = useState(false);
  const [queueSize, setQueueSize] = useState(0);
  const [readingRevealed, setReadingRevealed] = useState(false);

  const furiganaMode = settings?.furigana_mode || 'always';

  // Helper to format friendly review time
  const formatTimeRemaining = (mins, iso) => {
    if (mins != null) {
      if (mins < 60) return `in ${mins} minute${mins === 1 ? '' : 's'}`;
      const hours = Math.round(mins / 60);
      if (hours < 24) return `in ~${hours} hour${hours === 1 ? '' : 's'}`;
      const days = Math.round(hours / 24);
      return `in ~${days} day${days === 1 ? '' : 's'}`;
    }
    if (iso) {
      return new Date(iso).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    }
    return 'tomorrow';
  };

  // Load due reviews
  const loadDueReviews = useCallback(async (practiceAhead = false) => {
    setLoading(true);
    try {
      const data = await api.getDueReviews({
        limit: settings?.daily_goal || 25,
        practice_ahead: practiceAhead
      });
      const cards = Array.isArray(data) ? data : (data?.cards || []);
      setQueue(cards);
      setNextReviewDue(data?.next_review_due || null);
      setNextDueMins(data?.next_due_in_minutes ?? null);
      setQueueSize(data?.queue_size ?? cards.length);
      setIsPracticeAhead(practiceAhead && cards.length > 0);
      setReadingRevealed(false);
      setCurrentIndex(0);
      setSelectedOption(null);
      setAnswered(false);
      setIsCorrect(false);
      setLastResult(null);
      setSessionLogs([]);
      setSessionCompleted(false);
      setStartTime(Date.now());
    } catch (err) {
      showToast('Failed to load reviews: ' + err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [settings?.daily_goal, showToast]);

  useEffect(() => {
    loadDueReviews();
  }, [loadDueReviews]);

  const currentCard = queue[currentIndex];

  // Auto-play audio on new card if audio_autoplay is enabled
  useEffect(() => {
    if (!currentCard || answered || !settings?.audio_autoplay) return;
    speakJapanese(currentCard.kana || currentCard.kanji);
  }, [currentIndex, currentCard, settings?.audio_autoplay]);

  // Ensure current card always has 4 options
  const options = useMemo(() => {
    if (!currentCard) return [];
    if (Array.isArray(currentCard.options) && currentCard.options.length >= 2) {
      return currentCard.options;
    }
    // Fallback: collect meanings from other cards in the queue
    const correctMeaning = currentCard.meaning;
    const others = queue
      .filter((c) => c.meaning !== correctMeaning)
      .map((c) => c.meaning);
    const shuffledOthers = [...new Set(others)].sort(() => 0.5 - Math.random()).slice(0, 3);
    const combined = [...shuffledOthers, correctMeaning].sort(() => 0.5 - Math.random());
    return combined;
  }, [currentCard, queue]);

  // Handle MCQ Option Selection
  const handleSelectOption = async (option) => {
    if (answered || submitting || !currentCard) return;

    const responseTime = Date.now() - startTime;
    const correct = option.trim().toLowerCase() === currentCard.meaning.trim().toLowerCase();

    setSelectedOption(option);
    setAnswered(true);
    setIsCorrect(correct);

    // Speak pronunciation on answer
    speakJapanese(currentCard.kana || currentCard.kanji);

    const logEntry = {
      word: currentCard,
      selectedOption: option,
      isCorrect: correct,
      isRetry: !!currentCard.isRetry,
      oldStars: currentCard.stars ?? currentCard.star_rating ?? 1,
      newStars: currentCard.stars ?? currentCard.star_rating ?? 1
    };

    // A missed card comes back at the end of the session for reinforcement (limited repeats)
    const retries = currentCard.retryCount || 0;
    if (!correct && retries < MAX_RETRIES_PER_CARD) {
      setQueue((prevQueue) => [
        ...prevQueue,
        { ...currentCard, isRetry: true, retryCount: retries + 1, options: [...(currentCard.options || [])].sort(() => 0.5 - Math.random()) }
      ]);
    }

    // Reinforcement repeats are practice only: the SM-2 schedule was already set by the first answer
    if (currentCard.isRetry) {
      setLastResult(null);
      setSessionLogs((prev) => [...prev, logEntry]);
      return;
    }

    setSubmitting(true);
    try {
      const cardId = currentCard.word_id || currentCard.id;
      const result = await api.submitReview(cardId, {
        selected_option: option,
        is_correct: correct,
        response_time_ms: responseTime
      });

      setLastResult(result);
      logEntry.newStars = result.stars ?? result.newStars ?? result.star_rating_after ?? logEntry.oldStars;
      logEntry.intervalDays = result.interval_days;
      onProgressChanged?.();
    } catch (err) {
      showToast('Error recording review: ' + err.message, 'error');
    } finally {
      setSessionLogs((prev) => [...prev, logEntry]);
      setSubmitting(false);
    }
  };

  // Refresh "next review due" info once the session finishes
  const refreshNextDue = async () => {
    try {
      const data = await api.getDueReviews({ limit: 1 });
      setNextReviewDue(data?.next_review_due || null);
      setNextDueMins(data?.next_due_in_minutes ?? null);
      setQueueSize(data?.queue_size ?? queueSize);
    } catch (e) {
      // keep previous values
    }
  };

  // Advance to next card
  const handleNext = () => {
    if (submitting) return;
    if (currentIndex + 1 < queue.length) {
      setCurrentIndex((prev) => prev + 1);
      setSelectedOption(null);
      setAnswered(false);
      setIsCorrect(false);
      setLastResult(null);
      setReadingRevealed(false);
      setStartTime(Date.now());
    } else {
      // Session Completed!
      setSessionCompleted(true);
      refreshNextDue();
      onProgressChanged?.();
      try {
        confetti({
          particleCount: 80,
          spread: 70,
          origin: { y: 0.6 }
        });
      } catch (e) {}
    }
  };

  // Keyboard shortcut listener (Keys 1-4 for options, Space/Enter for Next)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (sessionCompleted || !currentCard) return;

      if (!answered && !submitting) {
        if (e.key === '1' && options[0]) handleSelectOption(options[0]);
        else if (e.key === '2' && options[1]) handleSelectOption(options[1]);
        else if (e.key === '3' && options[2]) handleSelectOption(options[2]);
        else if (e.key === '4' && options[3]) handleSelectOption(options[3]);
      } else if (answered && !submitting) {
        if (e.key === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          handleNext();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  const stars = (card) => card?.stars ?? card?.star_rating ?? 1;

  // Shared layout for the non-card screens
  const CenterPanel = ({ watermark, children }) => (
    <div className="page-wrap min-h-[80vh] flex items-center justify-center">
      <div className="max-w-xl w-full panel !border-2 !border-nobunaga-dark p-8 sm:p-10 relative overflow-hidden animate-scale-in">
        <div className="absolute -right-6 -top-10 font-kanji text-[180px] font-black text-nobunaga-red/[0.07] leading-none select-none pointer-events-none">
          {watermark}
        </div>
        <div className="relative">{children}</div>
      </div>
    </div>
  );

  // 1. LOADING STATE
  if (loading) {
    return (
      <div className="min-h-[80vh] flex flex-col items-center justify-center p-4">
        <div className="w-12 h-12 border-4 border-nobunaga-red border-t-transparent animate-spin mb-4" />
        <p className="label">Preparing your review deck…</p>
      </div>
    );
  }

  // 2a. EMPTY STATE: NOTHING IN THE REVIEW QUEUE AT ALL
  if (queue.length === 0 && !sessionCompleted && queueSize === 0) {
    return (
      <CenterPanel watermark="空">
        <div className="kicker mb-4">Review queue</div>
        <h2 className="h-display text-4xl sm:text-5xl mb-3">Nothing to <span className="text-nobunaga-red">review</span> yet</h2>
        <p className="text-sm text-slate-600 mb-8">
          Learn today's new words, or add a themed deck or a Minna no Nihongo lesson. Their words will show up here for spaced-repetition review.
        </p>
        <div className="flex flex-col sm:flex-row gap-3">
          {onStartLearn && (
            <button onClick={onStartLearn} className="btn-red flex-1">
              <GraduationCap size={16} /> Learn New Words
            </button>
          )}
          <button onClick={onBrowseDecks} className="btn-outline flex-1">
            <BookOpen size={16} /> Browse Decks
          </button>
        </div>
      </CenterPanel>
    );
  }

  // 2b. EMPTY STATE: NO REVIEWS DUE
  if (queue.length === 0 && !sessionCompleted) {
    return (
      <CenterPanel watermark="済">
        <div className="chip-green mb-4"><CheckCircle size={11} /> All caught up</div>
        <h2 className="h-display text-4xl sm:text-5xl mb-3">No cards <span className="text-nobunaga-red">due</span> right now</h2>
        <div className="panel-paper p-4 mb-8 space-y-1.5">
          <div className="flex items-center gap-2 label !text-nobunaga-red">
            <Clock size={13} /> Next review batch
          </div>
          <p className="text-sm font-semibold">
            {nextReviewDue || nextDueMins != null
              ? <>Your next cards come back <span className="text-nobunaga-red">{formatTimeRemaining(nextDueMins, nextReviewDue)}</span>.</>
              : 'No other cards are scheduled in your queue.'}
          </p>
          <p className="text-xs text-slate-600 leading-relaxed">
            Words you know are tested at growing intervals (1 day → 6 days → 15+ days) so they settle into long-term memory.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <button onClick={() => loadDueReviews(true)} className="btn-red flex-1">
            <RotateCcw size={16} /> Practice Ahead
          </button>
          {onStartLearn && (
            <button onClick={onStartLearn} className="btn-outline flex-1">
              <GraduationCap size={16} /> Learn New Words
            </button>
          )}
        </div>
      </CenterPanel>
    );
  }

  // 3. SESSION SUMMARY SCREEN
  if (sessionCompleted) {
    const firstAttempts = sessionLogs.filter((l) => !l.isRetry);
    const total = firstAttempts.length;
    const correctCount = firstAttempts.filter((l) => l.isCorrect).length;
    const missedCount = total - correctCount;
    const accuracy = total > 0 ? Math.round((correctCount / total) * 100) : 0;
    const reinforcementCount = sessionLogs.length - total;
    const missedWords = firstAttempts.filter((l) => !l.isCorrect).map((l) => l.word);

    return (
      <div className="page-wrap max-w-3xl animate-fade-in">
        <div className="flex items-center gap-4 mb-6">
          <div className="w-16 h-16 bg-nobunaga-red text-white flex items-center justify-center text-4xl font-kanji font-black shadow-lg -rotate-3">勝</div>
          <div>
            <div className="kicker mb-1">Session complete</div>
            <h2 className="h-display text-4xl sm:text-6xl">Review <span className="text-nobunaga-red">done.</span></h2>
          </div>
        </div>

        <p className="text-slate-700 font-medium mb-8">
          You reviewed <strong className="text-nobunaga-red">{total} word{total === 1 ? '' : 's'}</strong>
          {reinforcementCount > 0 && <> plus {reinforcementCount} reinforcement repeat{reinforcementCount === 1 ? '' : 's'}</>}.
          {isPracticeAhead ? ' Practice-ahead answers also update your schedule.' : ' Each word\'s next review date and star level have been updated.'}
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-4 border-2 border-nobunaga-dark bg-white mb-6 divide-x-2 divide-nobunaga-dark/10">
          <div className="p-4 text-center">
            <div className="label">Answered</div>
            <div className="font-display text-4xl mt-1">{total}</div>
          </div>
          <div className="p-4 text-center">
            <div className="label">Accuracy</div>
            <div className="font-display text-4xl mt-1 text-nobunaga-red">{accuracy}%</div>
          </div>
          <div className="p-4 text-center border-t-2 sm:border-t-0 border-nobunaga-dark/10">
            <div className="label">Correct</div>
            <div className="font-display text-4xl mt-1 text-emerald-700 flex items-center justify-center gap-1"><Check size={22} />{correctCount}</div>
          </div>
          <div className="p-4 text-center border-t-2 sm:border-t-0 border-nobunaga-dark/10">
            <div className="label">Missed</div>
            <div className="font-display text-4xl mt-1 flex items-center justify-center gap-1"><X size={22} />{missedCount}</div>
          </div>
        </div>

        {missedWords.length > 0 && (
          <div className="panel p-5 mb-6">
            <div className="label !text-nobunaga-red mb-3">Words to watch</div>
            <div className="flex flex-wrap gap-2">
              {missedWords.map((w) => (
                <button
                  key={w.word_id || w.id}
                  onClick={() => speakJapanese(w.kana || w.kanji)}
                  className="px-3 py-1.5 border border-nobunaga-dark/20 bg-nobunaga-cream/50 hover:border-nobunaga-red text-sm transition-colors"
                >
                  <span className="font-kanji font-bold">{w.kanji || w.kana}</span>
                  <span className="text-slate-500"> · {w.meaning}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="panel-paper p-4 mb-8 flex items-center gap-3">
          <div className="icon-box"><Clock size={18} /></div>
          <div className="text-sm">
            <div className="label">Next review</div>
            <div className="font-semibold">
              {nextReviewDue || nextDueMins != null
                ? <>Due <span className="text-nobunaga-red">{formatTimeRemaining(nextDueMins, nextReviewDue)}</span></>
                : 'More cards are due now. Start another round any time.'}
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <button onClick={onBackToDashboard} className="btn-red btn-lg flex-1">
            <span>Back to Today</span>
            <ChevronRight size={20} />
          </button>
          <button onClick={() => loadDueReviews(true)} className="btn-outline btn-lg">
            <RotateCcw size={18} />
            <span>Practice Ahead</span>
          </button>
        </div>
      </div>
    );
  }

  // 4. ACTIVE MCQ REVIEW CARD
  const progressPercent = Math.round((currentIndex / queue.length) * 100);
  const cardStars = stars(currentCard);
  const showReading = furiganaMode === 'always' || answered || readingRevealed;
  const headword = currentCard.kanji || currentCard.kana || '';
  const headSize = headword.length <= 4 ? 'text-6xl sm:text-8xl' : headword.length <= 7 ? 'text-5xl sm:text-6xl' : 'text-4xl sm:text-5xl';

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-6 pb-28 md:pb-10 relative z-10">
      {/* Top bar & progress */}
      <div className="flex items-center justify-between gap-3 mb-3">
        <button onClick={onBackToDashboard} className="btn-ghost !px-2.5">
          <ArrowLeft size={14} />
          <span>Today</span>
        </button>
        <div className="flex items-center gap-2">
          {isPracticeAhead && <span className="chip-ink">Practice ahead</span>}
          {currentCard.isRetry && <span className="chip-red">Reinforcement</span>}
          <span className="chip-ink">{currentCard.level || currentCard.jlpt_level || 'JLPT'}</span>
        </div>
        <div className="font-display text-xl tracking-wider">
          <span className="text-nobunaga-red">{String(currentIndex + 1).padStart(2, '0')}</span>
          <span className="text-slate-400"> / {String(queue.length).padStart(2, '0')}</span>
        </div>
      </div>
      <div className="bar mb-6"><div className="bar-fill" style={{ width: `${progressPercent}%` }} /></div>

      {/* Question card (ink) */}
      <div className="panel-ink relative overflow-hidden">
        <div className="absolute inset-0 bg-paper-texture opacity-60 pointer-events-none" />
        <div className="relative px-6 sm:px-10 pt-5 pb-8">
          <div className="flex items-center justify-between text-xs text-slate-400 border-b border-white/10 pb-3">
            <span className="font-mono truncate pr-3">
              {currentCard.deck_name ? currentCard.deck_name : `Lesson ${currentCard.lesson_number || 1}`}
            </span>
            <span className="text-amber-400 tracking-tight shrink-0" title={`${cardStars}★ mastery`}>
              {'★'.repeat(cardStars)}<span className="text-slate-700">{'★'.repeat(5 - cardStars)}</span>
            </span>
          </div>

          <div className="text-center pt-8 pb-2 flex flex-col items-center gap-4">
            <div className={`font-kanji ${headSize} font-bold tracking-tight text-white leading-none break-words max-w-full`}>
              {headword}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 min-h-[36px]">
              {showReading ? (
                <>
                  {currentCard.kanji && currentCard.kanji !== currentCard.kana && (
                    <span className="font-kanji text-2xl text-amber-300">{currentCard.kana}</span>
                  )}
                  {currentCard.romaji && (
                    <span className="px-2 py-0.5 border border-white/15 font-mono text-sm text-slate-300 tracking-wide">{currentCard.romaji}</span>
                  )}
                </>
              ) : furiganaMode === 'hover' ? (
                <button
                  type="button"
                  onClick={() => setReadingRevealed(true)}
                  className="px-3 py-1 border border-dashed border-white/25 text-xs text-slate-400 hover:text-white hover:border-white/50 flex items-center gap-1.5"
                >
                  <Eye size={14} /> Show reading
                </button>
              ) : null}
              <button
                onClick={() => speakJapanese(currentCard.kana || currentCard.kanji)}
                className="w-9 h-9 flex items-center justify-center border border-white/15 text-slate-300 hover:text-white hover:bg-nobunaga-red hover:border-nobunaga-red transition-colors"
                title="Hear pronunciation"
              >
                <Volume2 size={17} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Prompt */}
      <p className="label text-center my-5">
        {!answered ? 'Choose the English meaning (keys 1–4)' : isCorrect ? 'Correct' : 'Not quite'}
      </p>

      {/* Options */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {options.map((opt, idx) => {
          const isTarget = opt.trim().toLowerCase() === currentCard.meaning.trim().toLowerCase();
          const isUserPick = selectedOption === opt;
          let style = 'bg-white border-nobunaga-dark/20 hover:border-nobunaga-dark hover:-translate-y-0.5 hover:shadow-md';
          let numStyle = 'bg-nobunaga-dark/5 text-nobunaga-dark border-nobunaga-dark/20';
          if (answered) {
            if (isTarget) {
              style = 'bg-emerald-50 border-emerald-600 text-emerald-900';
              numStyle = 'bg-emerald-600 text-white border-emerald-600';
            } else if (isUserPick) {
              style = 'bg-nobunaga-red/10 border-nobunaga-red text-nobunaga-dark';
              numStyle = 'bg-nobunaga-red text-white border-nobunaga-red';
            } else {
              style = 'bg-white/50 border-nobunaga-dark/10 text-slate-400';
            }
          }
          return (
            <button
              key={idx}
              type="button"
              disabled={answered || submitting}
              onClick={() => handleSelectOption(opt)}
              className={`p-4 border-2 text-left transition-all duration-150 flex items-center justify-between gap-3 ${style}`}
            >
              <div className="flex items-center gap-3">
                <span className={`w-7 h-7 border flex items-center justify-center text-xs font-mono font-bold shrink-0 ${numStyle}`}>{idx + 1}</span>
                <span className="text-sm font-semibold leading-snug">{opt}</span>
              </div>
              {answered && isTarget && <CheckCircle size={18} className="text-emerald-600 shrink-0" />}
              {answered && isUserPick && !isTarget && <XCircle size={18} className="text-nobunaga-red shrink-0" />}
            </button>
          );
        })}
      </div>

      {/* Feedback after answering */}
      {answered && (
        <div className="mt-6 space-y-4 animate-fade-in">
          <div className={`p-4 border-l-4 bg-white border border-nobunaga-dark/15 text-sm flex flex-wrap items-center justify-between gap-2 ${
            isCorrect ? '!border-l-emerald-600' : '!border-l-nobunaga-red'
          }`}>
            <div className="flex items-center gap-2 font-bold">
              {isCorrect ? <CheckCircle size={16} className="text-emerald-600" /> : <XCircle size={16} className="text-nobunaga-red" />}
              <span>
                {isCorrect
                  ? (currentCard.isRetry ? 'Correct. Nice recovery.' : 'Correct. The interval grows.')
                  : (currentCard.retryCount >= MAX_RETRIES_PER_CARD ? 'Missed. It will come back tomorrow.' : 'Missed. This word comes back at the end of the session.')}
              </span>
            </div>
            {submitting && <span className="font-mono text-xs text-slate-500">Saving…</span>}
            {lastResult && (
              <span className="font-mono text-xs font-semibold text-slate-600">
                {lastResult.star_rating_before !== lastResult.star_rating_after && (
                  <span className="mr-2">{lastResult.star_rating_before}★ → {lastResult.star_rating_after}★</span>
                )}
                Next: {lastResult.interval_days || 1}d
              </span>
            )}
            {currentCard.isRetry && !submitting && <span className="font-mono text-xs text-slate-500">Practice repeat (schedule unchanged)</span>}
          </div>

          {(currentCard.example_sentence || currentCard.example_ja || currentCard.mnemonic) && (
            <div className="panel-paper p-4 space-y-2">
              {(currentCard.example_sentence || currentCard.example_ja) && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="label">Example</span>
                    <button
                      onClick={() => speakJapanese(currentCard.example_sentence || currentCard.example_ja)}
                      className="text-nobunaga-red hover:underline flex items-center gap-1 text-xs font-bold"
                    >
                      <Volume2 size={12} /> Listen
                    </button>
                  </div>
                  <p className="font-kanji text-base text-nobunaga-dark">{currentCard.example_sentence || currentCard.example_ja}</p>
                  <p className="text-sm text-slate-600 italic">{currentCard.example_translation || currentCard.example_en}</p>
                </div>
              )}
              {currentCard.mnemonic && (
                <div className="pt-2 border-t border-nobunaga-dark/10 text-sm text-slate-700">
                  <span className="font-bold text-nobunaga-red">Mnemonic: </span>{currentCard.mnemonic}
                </div>
              )}
            </div>
          )}

          <button onClick={handleNext} disabled={submitting} className="btn-red btn-lg w-full">
            <span>Next Word</span>
            <span className="text-xs opacity-70 font-sans normal-case tracking-normal">(Enter)</span>
            <ArrowRight size={18} />
          </button>
        </div>
      )}
    </div>
  );
}
