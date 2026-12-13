import React, { useState, useEffect, useCallback } from 'react';
import confetti from 'canvas-confetti';
import { ArrowLeft, ArrowRight, Volume2, BookOpen, CheckCircle, GraduationCap, Settings as SettingsIcon } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { speakJapanese } from '../utils/audio';

const POS_LABEL = {
  'noun': 'Noun', 'verb': 'Verb', 'i-adjective': 'い-Adjective', 'na-adjective': 'な-Adjective',
  'adverb': 'Adverb', 'expression': 'Expression', 'pronoun': 'Pronoun', 'counter': 'Counter',
  'conjunction': 'Conjunction', 'particle': 'Particle', 'suffix': 'Suffix'
};

export default function LearnSession({ onBackToDashboard, onStartReview, onOpenSettings, onProgressChanged }) {
  const { settings } = useAuth();
  const { showToast } = useToast();

  const [plan, setPlan] = useState(null);
  const [words, setWords] = useState([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [phase, setPhase] = useState('learn'); // learn | recap | done
  const [addedCount, setAddedCount] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getStudyToday();
      setPlan(data);
      setWords(data.next_words || []);
      setIndex(0);
      setPhase('learn');
    } catch (err) {
      showToast('Could not load new words: ' + err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => { load(); }, [load]);

  const word = words[index];

  useEffect(() => {
    if (phase === 'learn' && word && settings?.audio_autoplay) speakJapanese(word.kana);
  }, [phase, word, settings?.audio_autoplay]);

  const next = () => {
    if (index + 1 < words.length) setIndex(index + 1);
    else setPhase('recap');
  };
  const prev = () => setIndex((i) => Math.max(0, i - 1));

  const finish = async () => {
    setSaving(true);
    try {
      const res = await api.addNewStudyWords(words.map((w) => w.id));
      setAddedCount(res.added_count);
      setPhase('done');
      onProgressChanged?.();
      try { confetti({ particleCount: 70, spread: 70, origin: { y: 0.6 }, colors: ['#D8003A', '#111827', '#F3EBDD'] }); } catch (e) {}
    } catch (err) {
      showToast('Could not save your new words: ' + err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (phase !== 'learn') return undefined;
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft') prev();
      else if (e.code === 'Space' && word) { e.preventDefault(); speakJapanese(word.kana); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (loading) {
    return (
      <div className="min-h-[80vh] flex flex-col items-center justify-center">
        <div className="w-12 h-12 border-4 border-nobunaga-red border-t-transparent animate-spin mb-4" />
        <p className="label">Picking today's words…</p>
      </div>
    );
  }

  // Course finished or learning paused
  if (words.length === 0) {
    const paused = plan && plan.new_limit === 0;
    return (
      <div className="page-wrap min-h-[75vh] flex items-center justify-center">
        <div className="max-w-xl w-full panel !border-2 !border-nobunaga-dark p-8 sm:p-10 relative overflow-hidden">
          <div className="absolute -right-6 -top-10 font-kanji text-[180px] font-black text-nobunaga-red/[0.07] leading-none select-none pointer-events-none">{paused ? '休' : '完'}</div>
          <div className="relative">
            <div className="kicker mb-4">Core 1000</div>
            <h2 className="h-display text-4xl sm:text-5xl mb-3">
              {paused ? <>New words <span className="text-nobunaga-red">paused</span></> : <>Course <span className="text-nobunaga-red">complete</span></>}
            </h2>
            <p className="text-sm text-slate-600 mb-8">
              {paused
                ? 'Your daily new-word amount is set to 0. Change it in Settings to keep going through the Core 1000.'
                : `You have met all ${plan?.core_total ?? 1000} words in the Core 1000 course. Keep reviewing to lock them in, and explore the themed decks for more.`}
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              {paused && onOpenSettings && (
                <button onClick={onOpenSettings} className="btn-red flex-1"><SettingsIcon size={16} /> Open Settings</button>
              )}
              <button onClick={onStartReview} className={paused ? 'btn-outline flex-1' : 'btn-red flex-1'}><BookOpen size={16} /> Go to Reviews</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Done: words added to the queue
  if (phase === 'done') {
    return (
      <div className="page-wrap max-w-3xl animate-fade-in">
        <div className="flex items-center gap-4 mb-6">
          <div className="w-16 h-16 bg-nobunaga-red text-white flex items-center justify-center text-4xl font-kanji font-black shadow-lg -rotate-3">覚</div>
          <div>
            <div className="kicker mb-1">Words learned</div>
            <h2 className="h-display text-4xl sm:text-6xl">{words.length} new <span className="text-nobunaga-red">words.</span></h2>
          </div>
        </div>
        <p className="text-slate-700 font-medium mb-8 max-w-xl">
          {addedCount > 0
            ? `${addedCount} word${addedCount === 1 ? ' is' : 's are'} now in your review queue and due today. Answer them once now to lock them in. After that, spaced repetition brings each one back right before you'd forget it.`
            : 'These words were already in your review queue.'}
        </p>
        <div className="panel-paper p-5 mb-8">
          <div className="flex justify-between text-sm mb-2">
            <span className="label">Core 1000 progress</span>
            <span className="font-bold">{(plan?.core_introduced ?? 0) + addedCount} / {plan?.core_total ?? 1000}</span>
          </div>
          <div className="bar h-3"><div className="bar-fill" style={{ width: `${Math.max(1, Math.round((((plan?.core_introduced ?? 0) + addedCount) / (plan?.core_total || 1000)) * 100))}%` }} /></div>
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <button onClick={onStartReview} className="btn-red btn-lg flex-1">
            <BookOpen size={20} /> Practice Them Now <ArrowRight size={18} />
          </button>
          <button onClick={onBackToDashboard} className="btn-outline btn-lg">Back to Today</button>
        </div>
      </div>
    );
  }

  // Recap: all words at a glance before adding them
  if (phase === 'recap') {
    return (
      <div className="page-wrap max-w-4xl animate-fade-in">
        <div className="flex items-center justify-between mb-6 gap-3">
          <button onClick={() => { setPhase('learn'); setIndex(words.length - 1); }} className="btn-ghost">
            <ArrowLeft size={14} /> Back
          </button>
          <span className="label">Step 2 of 2 • Recap</span>
        </div>
        <h2 className="h-display text-4xl sm:text-6xl mb-2">Today's <span className="text-nobunaga-red">words</span></h2>
        <p className="text-slate-600 mb-8">One last look. Say each word out loud, then add them to your reviews.</p>
        <div className="grid sm:grid-cols-2 gap-3 mb-8">
          {words.map((w, i) => (
            <button
              key={w.id}
              onClick={() => speakJapanese(w.kana)}
              className="panel panel-hover p-4 text-left flex items-center gap-4 group"
            >
              <span className="font-display text-sm text-slate-400 w-6">{String(i + 1).padStart(2, '0')}</span>
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="font-kanji text-2xl font-bold">{w.kanji || w.kana}</span>
                  {w.kanji && <span className="font-kanji text-sm text-nobunaga-red">{w.kana}</span>}
                </div>
                <div className="text-sm text-slate-600 truncate">{w.meaning}</div>
              </div>
              <Volume2 size={16} className="text-slate-400 group-hover:text-nobunaga-red shrink-0" />
            </button>
          ))}
        </div>
        <button onClick={finish} disabled={saving} className="btn-red btn-lg w-full">
          <CheckCircle size={20} />
          <span>{saving ? 'Saving…' : `Add ${words.length} Words to My Reviews`}</span>
        </button>
      </div>
    );
  }

  // Learn: one word at a time
  const progress = Math.round((index / words.length) * 100);
  const headword = word.kanji || word.kana;
  const headSize = headword.length <= 3 ? 'text-7xl sm:text-8xl' : headword.length <= 5 ? 'text-6xl sm:text-7xl' : headword.length <= 8 ? 'text-5xl sm:text-6xl' : 'text-4xl sm:text-5xl';
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-6 pb-28 md:pb-10 relative z-10">
      <div className="flex items-center justify-between gap-3 mb-3">
        <button onClick={onBackToDashboard} className="btn-ghost !px-2.5"><ArrowLeft size={14} /> Today</button>
        <span className="label hidden sm:block">Step 1 of 2 • Meet the words</span>
        <div className="font-display text-xl tracking-wider">
          <span className="text-nobunaga-red">{String(index + 1).padStart(2, '0')}</span>
          <span className="text-slate-400"> / {String(words.length).padStart(2, '0')}</span>
        </div>
      </div>
      <div className="bar mb-6"><div className="bar-fill" style={{ width: `${progress}%` }} /></div>

      <div key={word.id} className="grid md:grid-cols-[1.1fr_1fr] border-2 border-nobunaga-dark shadow-xl animate-fade-in">
        {/* Word */}
        <div className="bg-nobunaga-dark text-white p-8 sm:p-10 flex flex-col justify-between gap-8 relative overflow-hidden border-b-2 md:border-b-0 md:border-r-2 border-nobunaga-red">
          <div className="absolute inset-0 bg-paper-texture opacity-60 pointer-events-none" />
          <div className="relative flex items-center justify-between gap-2">
            <span className="px-2 py-0.5 bg-nobunaga-red/30 border border-nobunaga-red/50 text-red-100 text-[11px] font-mono truncate">
              {word.deck_icon} {word.deck_name || 'Core 1000'}
            </span>
            <span className="text-[11px] font-mono text-slate-400 shrink-0">#{word.core_rank} • {word.jlpt_level}</span>
          </div>
          <div className="relative text-center">
            <div className={`font-kanji ${headSize} font-bold leading-tight break-words`}>{headword}</div>
            {word.kanji && <div className="font-kanji text-2xl text-amber-300 mt-3">{word.kana}</div>}
            <div className="font-mono text-sm text-slate-400 mt-2 tracking-wide">{word.romaji}</div>
          </div>
          <button
            onClick={() => speakJapanese(word.kana)}
            className="relative self-center w-12 h-12 flex items-center justify-center border border-white/20 hover:bg-nobunaga-red hover:border-nobunaga-red transition-colors"
            title="Hear it (Space)"
          >
            <Volume2 size={22} />
          </button>
        </div>

        {/* Meaning & example */}
        <div className="bg-white p-8 sm:p-10 flex flex-col gap-6">
          <div>
            <div className="label mb-2">{POS_LABEL[word.part_of_speech] || word.part_of_speech}</div>
            <div className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight">{word.meaning}</div>
          </div>
          {word.example_ja && (
            <div className="border-t-2 border-nobunaga-dark/10 pt-5">
              <div className="flex items-center justify-between mb-2">
                <span className="label">In a sentence</span>
                <button onClick={() => speakJapanese(word.example_ja)} className="text-nobunaga-red hover:underline flex items-center gap-1 text-xs font-bold">
                  <Volume2 size={12} /> Listen
                </button>
              </div>
              <p className="font-kanji text-xl leading-relaxed">{word.example_ja}</p>
              <p className="text-sm text-slate-600 italic mt-1">{word.example_en}</p>
            </div>
          )}
          <div className="mt-auto text-xs text-slate-500 border-l-2 border-nobunaga-red pl-3">
            Say it out loud twice, then make up your own sentence with it.
          </div>
        </div>
      </div>

      <div className="flex gap-3 mt-6">
        <button onClick={prev} disabled={index === 0} className="btn-outline">
          <ArrowLeft size={18} />
          <span className="hidden sm:inline">Previous</span>
        </button>
        <button onClick={next} className="btn-red btn-lg flex-1">
          <span>{index + 1 < words.length ? 'Next Word' : 'Recap'}</span>
          <ArrowRight size={18} />
        </button>
      </div>
      <p className="text-center text-[11px] text-slate-500 mt-3 hidden sm:block">
        <GraduationCap size={12} className="inline mr-1" />
        Keys: → next · ← back · Space to hear it
      </p>
    </div>
  );
}
