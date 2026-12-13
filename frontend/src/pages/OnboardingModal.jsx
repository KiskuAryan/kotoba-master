import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../api';
import { Check, ArrowRight, ArrowLeft, GraduationCap, Library, X } from 'lucide-react';

const PACES = [
  { id: 'light', newWords: 5, goal: 15, label: 'Light', time: '~5 min a day', days: 200 },
  { id: 'steady', newWords: 10, goal: 25, label: 'Steady', time: '~12 min a day', days: 100, recommended: true },
  { id: 'intense', newWords: 20, goal: 50, label: 'Intense', time: '~25 min a day', days: 50 },
];

const STEP_TITLES = {
  1: <>Where are you <span className="text-nobunaga-red">starting</span>?</>,
  2: <>Pick your <span className="text-nobunaga-red">pace</span>.</>,
  3: <>How do you want to <span className="text-nobunaga-red">begin</span>?</>,
};

export default function OnboardingModal({ isOpen, onClose, onComplete }) {
  const [step, setStep] = useState(1);
  const [level, setLevel] = useState('N5');
  const [pace, setPace] = useState('steady');
  const [startMode, setStartMode] = useState('core'); // 'core' | 'deck'
  const [decks, setDecks] = useState([]);
  const [selectedDeckId, setSelectedDeckId] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  const { settings, updateSettings } = useAuth();
  const { showToast } = useToast();

  // Reset each time the guide opens, starting from the saved preferences
  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setStartMode('core');
    if (settings?.preferred_level) setLevel(settings.preferred_level);
    const match = PACES.find((p) => p.newWords === settings?.daily_new_words);
    if (match) setPace(match.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Themed starter decks for the chosen level (Core decks are handled by the Learn flow)
  useEffect(() => {
    if (!isOpen) return undefined;
    let cancelled = false;
    api.getDecks(level).then((res) => {
      if (cancelled) return;
      const themed = (res || []).filter((d) => !(d.slug || '').startsWith('core-'));
      setDecks(themed);
      setSelectedDeckId(themed.length > 0 ? themed[0].id : null);
    }).catch((err) => showToast('Could not load decks: ' + err.message, 'error'));
    return () => { cancelled = true; };
  }, [isOpen, level, showToast]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') handleSkipOrClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!isOpen) return null;

  const chosenPace = PACES.find((p) => p.id === pace) || PACES[1];

  const handleFinish = async () => {
    setIsLoading(true);
    try {
      await updateSettings({
        preferred_level: level,
        daily_goal: chosenPace.goal,
        daily_new_words: chosenPace.newWords,
        onboarding_completed: true
      });
      if (startMode === 'deck' && selectedDeckId) {
        await api.addDeckToQueue(selectedDeckId);
        showToast('All set! Your first deck is in the review queue.', 'success');
      } else {
        showToast(`All set! Here are your first ${chosenPace.newWords} words.`, 'success');
      }
      onComplete?.(startMode === 'core');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  function handleSkipOrClose() {
    updateSettings({ onboarding_completed: true }).catch(() => {});
    onClose();
  }

  const option = (active) =>
    `p-5 border-2 text-left transition-all ${active ? 'border-nobunaga-red bg-white shadow-md' : 'border-nobunaga-dark/15 bg-white/60 hover:border-nobunaga-dark/50'}`;

  return (
    <div className="modal-backdrop z-50">
      <div className="modal-panel max-w-2xl">
        <button type="button" onClick={handleSkipOrClose} className="modal-close" title="Skip setup" aria-label="Skip setup"><X size={18} /></button>

        {/* Header */}
        <div className="p-6 sm:p-8 pb-5 border-b-2 border-nobunaga-dark bg-white relative overflow-hidden">
          <div className="absolute right-10 -bottom-10 font-kanji text-[130px] font-black text-nobunaga-red/[0.07] leading-none select-none pointer-events-none">
            {step === 1 ? '始' : step === 2 ? '歩' : '道'}
          </div>
          <div className="relative flex items-center gap-3 mb-4">
            <div className="w-9 h-9 bg-nobunaga-red text-white flex items-center justify-center font-kanji text-xl font-bold">言</div>
            <div className="flex gap-1.5">
              {[1, 2, 3].map((s) => (
                <div key={s} className={`h-1.5 transition-all ${step === s ? 'w-10 bg-nobunaga-red' : step > s ? 'w-6 bg-nobunaga-dark' : 'w-6 bg-nobunaga-dark/15'}`} />
              ))}
            </div>
            <span className="label ml-auto mr-10">Step {step} / 3</span>
          </div>
          <h3 className="relative h-display text-3xl sm:text-4xl">{STEP_TITLES[step]}</h3>
        </div>

        <div className="p-6 sm:p-8 space-y-5">
          {step === 1 && (
            <>
              <p className="text-sm text-slate-600">Choose your current level. You can study both levels any time.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  { id: 'N5', title: 'Complete beginner', text: 'Greetings, numbers, food, family, everyday verbs.' },
                  { id: 'N4', title: 'Elementary', text: 'You know the basics. Ready for work, feelings and more verbs.' },
                ].map((l) => (
                  <button key={l.id} type="button" onClick={() => setLevel(l.id)} className={option(level === l.id)}>
                    <div className="flex justify-between items-center mb-2">
                      <span className="font-display text-3xl text-nobunaga-red">JLPT {l.id}</span>
                      {level === l.id && <Check size={20} className="text-nobunaga-red" />}
                    </div>
                    <div className="text-sm font-bold">{l.title}</div>
                    <div className="text-xs text-slate-500 mt-1">{l.text}</div>
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <p className="text-sm text-slate-600">
                Each day you learn a few new words from the <strong>Core 1000</strong> daily-life course, then review the ones that are due.
              </p>
              <div className="grid grid-cols-3 gap-3">
                {PACES.map((p) => (
                  <button key={p.id} type="button" onClick={() => setPace(p.id)} className={`${option(pace === p.id)} text-center relative`}>
                    {p.recommended && <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 chip-red bg-nobunaga-cream whitespace-nowrap">Recommended</span>}
                    <div className="font-display text-4xl">{p.newWords}</div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">new / day</div>
                    <div className="text-sm font-bold mt-2">{p.label}</div>
                    <div className="text-[11px] text-slate-500">{p.time}</div>
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-600 border-l-2 border-nobunaga-red pl-3">
                At this pace you'll meet all 1,000 words in about <strong>{chosenPace.days} days</strong>. You can change it any time in Settings.
              </p>
            </>
          )}

          {step === 3 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button type="button" onClick={() => setStartMode('core')} className={option(startMode === 'core')}>
                  <div className="flex justify-between items-center mb-2">
                    <div className="icon-box"><GraduationCap size={20} /></div>
                    {startMode === 'core' && <Check size={20} className="text-nobunaga-red" />}
                  </div>
                  <div className="font-display text-xl uppercase tracking-wide">Learn today's words</div>
                  <div className="text-xs text-slate-500 mt-1">Meet your first {chosenPace.newWords} Core 1000 words now, one by one, with audio and examples.</div>
                </button>
                <button type="button" onClick={() => setStartMode('deck')} className={option(startMode === 'deck')}>
                  <div className="flex justify-between items-center mb-2">
                    <div className="icon-box"><Library size={20} /></div>
                    {startMode === 'deck' && <Check size={20} className="text-nobunaga-red" />}
                  </div>
                  <div className="font-display text-xl uppercase tracking-wide">Add a themed deck</div>
                  <div className="text-xs text-slate-500 mt-1">Already know some words? Put a whole topic straight into your reviews.</div>
                </button>
              </div>

              {startMode === 'deck' && (
                <div className="max-h-52 overflow-y-auto border border-nobunaga-dark/15 bg-white divide-y divide-nobunaga-dark/10">
                  {decks.length === 0 && <div className="p-4 text-center text-xs text-slate-500">Loading decks…</div>}
                  {decks.map((deck) => (
                    <button
                      key={deck.id}
                      type="button"
                      onClick={() => setSelectedDeckId(deck.id)}
                      className={`w-full p-3 text-left flex items-center justify-between transition-colors ${
                        selectedDeckId === deck.id ? 'bg-nobunaga-red/10' : 'hover:bg-nobunaga-cream'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="text-xl">{deck.icon || '📖'}</span>
                        <div>
                          <div className="text-sm font-bold">{deck.title || deck.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {(deck.japanese_title || deck.name_ja) && <span className="font-kanji">{deck.japanese_title || deck.name_ja} • </span>}
                            {deck.word_count ?? deck.total_words ?? 0} words
                          </div>
                        </div>
                      </div>
                      {selectedDeckId === deck.id && <Check size={16} className="text-nobunaga-red" />}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          <div className="pt-2 flex justify-between items-center gap-3">
            {step > 1 ? (
              <button type="button" onClick={() => setStep(step - 1)} className="btn-ghost"><ArrowLeft size={14} /> Back</button>
            ) : (
              <button type="button" onClick={handleSkipOrClose} className="text-xs font-bold uppercase tracking-wider text-slate-500 hover:text-nobunaga-red">Skip setup</button>
            )}
            {step < 3 ? (
              <button type="button" onClick={() => setStep(step + 1)} className="btn-ink">
                <span>Next</span>
                <ArrowRight size={16} />
              </button>
            ) : (
              <button
                type="button"
                disabled={isLoading || (startMode === 'deck' && !selectedDeckId)}
                onClick={handleFinish}
                className="btn-red"
              >
                <span>{isLoading ? 'Setting up…' : startMode === 'core' ? 'Start Learning' : 'Add Deck & Start'}</span>
                <ArrowRight size={16} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
