import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Search, Sparkles, BookOpen, CheckCircle, Clock, GraduationCap, Lock, ArrowRight, X, Library } from 'lucide-react';
import { api } from '../api';
import { useToast } from '../context/ToastContext';
import DeckDetailModal from './DeckDetailModal';
import WordDetailModal from './WordDetailModal';

// Locked Lesson Dialog rendered at root level via createPortal
function LockedLessonModal({ lesson, allLessons, isOpen, onClose, onStudyPrerequisite }) {
  useEffect(() => {
    if (!isOpen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen || !lesson) return null;

  const prevLessonNum = lesson.prerequisite_lesson ?? lesson.lesson_number - 1;
  const prevLesson = allLessons?.find((c) => c.lesson_number === prevLessonNum);
  const prevMastery = lesson.prev_lesson_mastery ?? prevLesson?.mastery_percentage ?? 0;
  const reqMastery = lesson.required_mastery || 50;
  const progressRatio = Math.min(100, Math.round((prevMastery / reqMastery) * 100));

  const modalJSX = (
    <div
      className="modal-backdrop z-[9999]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel max-w-md p-6 sm:p-8 overflow-hidden">
        <button type="button" onClick={onClose} className="modal-close" aria-label="Close"><X size={18} /></button>
        <div className="absolute -left-4 -bottom-10 font-kanji text-[150px] font-black text-nobunaga-red/[0.07] leading-none select-none pointer-events-none">錠</div>

        <div className="relative">
          <div className="icon-box w-14 h-14 mb-4"><Lock size={26} /></div>
          <div className="label !text-nobunaga-red mb-1">Progression locked</div>
          <h3 className="h-display text-3xl mb-2">Lesson {lesson.lesson_number} is locked</h3>
          <p className="text-sm text-slate-600 mb-6 leading-relaxed">
            Lessons unlock in order. Review Lesson {prevLessonNum}'s words until its mastery reaches {reqMastery}% (about 3★ on average) and this lesson opens automatically.
          </p>

          <div className="panel p-4 space-y-2 mb-6">
            <div className="flex justify-between items-center text-xs">
              <span className="font-bold">Prerequisite: Lesson {prevLessonNum}</span>
              <span className="font-mono font-bold text-nobunaga-red">{prevMastery}% / {reqMastery}%</span>
            </div>
            <div className="bar"><div className="bar-fill" style={{ width: `${progressRatio}%` }} /></div>
            <div className="text-[11px] text-slate-500 text-right">
              Needs {Math.max(0, Math.round(reqMastery - prevMastery))}% more to unlock
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            {prevLesson && prevLesson.is_unlocked && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onStudyPrerequisite?.(prevLesson);
                }}
                className="btn-red flex-1"
              >
                <span>Study Lesson {prevLessonNum}</span>
                <ArrowRight size={14} />
              </button>
            )}
            <button type="button" onClick={onClose} className="btn-outline">Got it</button>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modalJSX, document.body);
}

export default function DeckLibrary({ onQueueChanged }) {
  const [activeTab, setActiveTab] = useState('core'); // 'core' | 'themed' | 'minna'
  const [decks, setDecks] = useState([]);
  const [chapters, setChapters] = useState([]);
  const [selectedLevel, setSelectedLevel] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [activeDeckId, setActiveDeckId] = useState(null);
  const [activeLesson, setActiveLesson] = useState(null);
  const [activeWordId, setActiveWordId] = useState(null);
  const [lockedLessonTarget, setLockedLessonTarget] = useState(null);
  const [deckReloadKey, setDeckReloadKey] = useState(0);
  const [corePlan, setCorePlan] = useState(null);

  const { showToast } = useToast();

  const loadData = async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    try {
      const [decksData, chaptersData, planData] = await Promise.all([
        api.getDecks(selectedLevel === 'ALL' ? undefined : selectedLevel),
        api.getChapters(),
        api.getStudyToday().catch(() => null)
      ]);
      setDecks(decksData || []);
      setChapters(chaptersData || []);
      setCorePlan(planData);
    } catch (err) {
      showToast('Failed to load decks: ' + err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [selectedLevel]);

  const isCore = (deck) => (deck.slug || '').startsWith('core-');
  const coreDecks = decks.filter(isCore);
  const themedDecks = decks.filter((d) => !isCore(d));
  const tabDecks = activeTab === 'core' ? coreDecks : themedDecks;

  const filteredDecks = tabDecks.filter((deck) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    const title = (deck.title || deck.name || '').toLowerCase();
    const jaTitle = (deck.japanese_title || deck.name_ja || '').toLowerCase();
    const desc = (deck.description || '').toLowerCase();
    return title.includes(q) || jaTitle.includes(q) || desc.includes(q);
  });

  // Course-wide totals (some Core words live in the older themed decks, so deck sums undercount)
  const coreWords = corePlan?.core_total ?? coreDecks.reduce((n, d) => n + (d.word_count ?? d.total_words ?? 0), 0);
  const coreActive = corePlan?.core_introduced ?? coreDecks.reduce((n, d) => n + (d.words_in_review || 0), 0);

  const filteredChapters = chapters.filter((chap) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    const title = (chap.title || '').toLowerCase();
    const desc = (chap.description || '').toLowerCase();
    const num = String(chap.lesson_number);
    return title.includes(q) || desc.includes(q) || num === q;
  });

  const TABS = [
    { id: 'core', label: 'Core 1000', jp: '千語', count: coreDecks.length, icon: Library },
    { id: 'themed', label: 'Themed Decks', jp: 'テーマ', count: themedDecks.length, icon: Sparkles },
    { id: 'minna', label: 'Minna Lessons', jp: 'みんな', count: chapters.length, icon: GraduationCap },
  ];

  const deckGrid = (
    filteredDecks.length === 0 ? (
      <div className="py-16 text-center text-slate-500 text-sm panel-paper">No decks match your filter.</div>
    ) : (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredDecks.map((deck, idx) => {
          const mastery = deck.mastery_percentage || 0;
          const title = deck.title || deck.name || 'Untitled Deck';
          const jaTitle = deck.japanese_title || deck.name_ja || '';
          const level = deck.level || deck.jlpt_level || 'N5';
          const wordsCount = deck.word_count ?? deck.total_words ?? 0;
          const inReview = deck.words_in_review || 0;

          return (
            <button
              type="button"
              key={deck.id}
              onClick={() => setActiveDeckId(deck.id)}
              className="panel panel-hover p-6 text-left flex flex-col justify-between group relative overflow-hidden"
            >
              <div className="absolute -right-2 -top-5 font-display text-[90px] leading-none text-nobunaga-dark/[0.04] select-none pointer-events-none">
                {String(idx + 1).padStart(2, '0')}
              </div>
              <div className="relative w-full">
                <div className="flex items-center justify-between mb-5">
                  <div className="w-12 h-12 border border-nobunaga-dark/15 bg-nobunaga-cream flex items-center justify-center text-2xl">
                    {deck.icon || '🌸'}
                  </div>
                  <span className="chip-ink">JLPT {level}</span>
                </div>
                <h3 className="font-display text-xl uppercase tracking-wide group-hover:text-nobunaga-red transition-colors leading-tight">
                  {title}
                </h3>
                {jaTitle && <p className="text-xs font-kanji text-nobunaga-red mt-0.5 mb-2">{jaTitle}</p>}
                <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">{deck.description}</p>
              </div>

              <div className="relative w-full pt-4 mt-5 border-t border-nobunaga-dark/10 space-y-2">
                <div className="flex justify-between items-center text-xs text-slate-600">
                  <span className="font-semibold">{wordsCount} words{inReview > 0 ? ` • ${inReview} in reviews` : ''}</span>
                  {deck.due_count > 0 ? (
                    <span className="text-nobunaga-red font-bold flex items-center gap-1"><Clock size={12} />{deck.due_count} due</span>
                  ) : inReview === 0 ? (
                    <span className="text-slate-400">Not started</span>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <div className="bar flex-1"><div className="bar-fill" style={{ width: `${mastery}%` }} /></div>
                  <span className="text-[11px] font-bold w-10 text-right">{mastery}%</span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    )
  );

  return (
    <div className="page-wrap space-y-8 animate-fade-in">
      {/* Header */}
      <section className="flex flex-col lg:flex-row justify-between items-start lg:items-end gap-6 border-b border-nobunaga-dark/15 pb-8">
        <div className="space-y-4">
          <div className="kicker"><Library size={13} /> Vocabulary library</div>
          <h1 className="h-display text-5xl sm:text-7xl">The <span className="text-nobunaga-red">Decks</span>.</h1>
          <p className="text-slate-700 font-medium max-w-xl">
            The Core 1000 course feeds your daily Learn session automatically. Open any deck to browse its words, or add a whole deck to your reviews at once.
          </p>
        </div>
        {activeTab === 'core' && !loading && (
          <div className="panel-ink px-6 py-4 shrink-0">
            <div className="label !text-slate-400">Core 1000 in your reviews</div>
            <div className="font-display text-4xl text-white mt-1">{coreActive}<span className="text-lg text-slate-400"> / {coreWords}</span></div>
          </div>
        )}
      </section>

      {/* Tabs */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b-2 border-nobunaga-dark/10">
        <div className="flex overflow-x-auto -mb-0.5">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => { setActiveTab(t.id); setSearchQuery(''); }}
              className={`tab flex items-center gap-2 whitespace-nowrap ${activeTab === t.id ? 'tab-active' : ''}`}
            >
              <span className="font-kanji text-[11px] opacity-70 normal-case">{t.jp}</span>
              <span>{t.label}</span>
              <span className={`px-1.5 text-[10px] ${activeTab === t.id ? 'bg-nobunaga-red text-white' : 'bg-nobunaga-dark/10'}`}>{t.count}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 pb-2">
          {activeTab !== 'minna' && (
            <div className="flex border border-nobunaga-dark/20 bg-white">
              {['ALL', 'N5', 'N4'].map((lvl) => (
                <button
                  key={lvl}
                  onClick={() => setSelectedLevel(lvl)}
                  className={`px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider transition-colors ${
                    selectedLevel === lvl ? 'bg-nobunaga-dark text-white' : 'text-slate-600 hover:text-nobunaga-red'
                  }`}
                >
                  {lvl === 'ALL' ? 'All' : lvl}
                </button>
              ))}
            </div>
          )}
          <div className="relative flex-1 md:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={activeTab === 'minna' ? 'Lesson number or topic…' : 'Search decks…'}
              className="field !py-1.5 !pl-9 text-xs"
            />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center">
          <div className="w-10 h-10 border-4 border-nobunaga-red border-t-transparent animate-spin mb-3" />
          <p className="label">Loading catalog…</p>
        </div>
      ) : activeTab !== 'minna' ? (
        deckGrid
      ) : filteredChapters.length === 0 ? (
        <div className="py-16 text-center text-slate-500 text-sm panel-paper">No Minna no Nihongo lessons match your search.</div>
      ) : (
        <>
          <div className="flex items-center gap-2 text-xs font-bold text-slate-600">
            <BookOpen size={14} className="text-nobunaga-red" />
            <span className="font-kanji">みんなの日本語 初級 I</span>
            <span>• Lessons unlock in order once the previous one reaches 50% mastery</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredChapters.map((chap) => {
              const isUnlocked = chap.is_unlocked;
              const mastery = chap.mastery_percentage || 0;
              const reqMastery = chap.required_mastery || 50;
              const isMastered = chap.total_words > 0 && mastery >= reqMastery;
              const isEmpty = chap.total_words === 0;
              const prevMastery = chap.prev_lesson_mastery ?? 0;
              const prereqLesson = chap.prerequisite_lesson ?? chap.lesson_number - 1;

              return (
                <button
                  type="button"
                  key={chap.lesson_number}
                  onClick={() => (isUnlocked ? setActiveLesson(chap) : setLockedLessonTarget(chap))}
                  className={`p-6 text-left flex flex-col justify-between group border transition-all ${
                    isUnlocked
                      ? 'panel panel-hover'
                      : 'bg-nobunaga-parchment/40 border-dashed border-nobunaga-dark/25 hover:border-nobunaga-dark/50'
                  }`}
                >
                  <div className="w-full">
                    <div className="flex items-center justify-between mb-3">
                      <span className={`font-kanji text-lg font-black ${isUnlocked ? 'text-nobunaga-red' : 'text-slate-400'}`}>
                        {!isUnlocked && <Lock size={13} className="inline mr-1 -mt-1" />}
                        第{chap.lesson_number}課
                      </span>
                      {!isUnlocked ? (
                        <span className="chip-ink"><Lock size={10} /> Locked</span>
                      ) : isEmpty ? (
                        <span className="chip-ink !text-slate-400">Coming soon</span>
                      ) : isMastered ? (
                        <span className="chip-green"><CheckCircle size={11} /> Next open</span>
                      ) : null}
                    </div>
                    <h3 className={`font-display text-lg uppercase tracking-wide line-clamp-1 transition-colors ${
                      isUnlocked ? 'group-hover:text-nobunaga-red' : 'text-slate-500'
                    }`}>
                      {chap.title}
                    </h3>
                    <p className="text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed">{chap.description}</p>
                  </div>

                  {isUnlocked ? (
                    <div className="w-full pt-4 mt-4 border-t border-nobunaga-dark/10 space-y-2">
                      <div className="flex justify-between items-center text-xs text-slate-600">
                        <span className="font-semibold">{isEmpty ? 'No vocabulary yet' : `${chap.total_words} words`}</span>
                        {!isEmpty && <span>{chap.words_in_review || 0} in reviews</span>}
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="bar flex-1"><div className="bar-fill" style={{ width: `${mastery}%` }} /></div>
                        <span className="text-[11px] font-bold w-10 text-right">{mastery}%</span>
                      </div>
                    </div>
                  ) : (
                    <div className="w-full pt-4 mt-4 border-t border-nobunaga-dark/10 space-y-1.5">
                      <div className="flex justify-between items-center text-[11px]">
                        <span className="font-bold text-slate-600">Unlock at {reqMastery}% in Lesson {prereqLesson}</span>
                        <span className="font-mono text-slate-500">{prevMastery}%</span>
                      </div>
                      <div className="bar"><div className="h-full bg-nobunaga-dark/40" style={{ width: `${Math.min(100, (prevMastery / reqMastery) * 100)}%` }} /></div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* Locked Lesson Info Dialog */}
      <LockedLessonModal
        lesson={lockedLessonTarget}
        allLessons={chapters}
        isOpen={!!lockedLessonTarget}
        onClose={() => setLockedLessonTarget(null)}
        onStudyPrerequisite={(prereq) => {
          setActiveLesson(prereq);
        }}
      />

      {/* Deck Detail Modal (Supports both Themed Deck and Minna no Nihongo Lesson) */}
      <DeckDetailModal
        deckId={activeDeckId}
        lessonData={activeLesson}
        isOpen={!!activeDeckId || !!activeLesson}
        onClose={() => {
          setActiveDeckId(null);
          setActiveLesson(null);
        }}
        onWordClick={(wordId) => setActiveWordId(wordId)}
        onDeckQueued={() => {
          loadData(false);
          onQueueChanged?.();
        }}
        escapeDisabled={!!activeWordId}
        reloadKey={deckReloadKey}
      />

      {/* Word Detail Modal */}
      <WordDetailModal
        wordId={activeWordId}
        isOpen={!!activeWordId}
        onClose={() => setActiveWordId(null)}
        onWordUpdated={() => {
          loadData(false);
          setDeckReloadKey((k) => k + 1);
          onQueueChanged?.();
        }}
      />
    </div>
  );
}
