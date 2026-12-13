import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Volume2, Sparkles, BookOpen, Save, CheckCircle2, Bookmark } from 'lucide-react';
import { api } from '../api';
import { useToast } from '../context/ToastContext';
import { speakJapanese } from '../utils/audio';

export default function WordDetailModal({ wordId, isOpen, onClose, onWordUpdated }) {
  const [word, setWord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [inReview, setInReview] = useState(false);
  const [aiResult, setAiResult] = useState(null);

  const { showToast } = useToast();

  // Lock body scroll and handle ESC key
  useEffect(() => {
    if (!isOpen) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen && wordId) {
      setLoading(true);
      setAiResult(null);
      api.getWordDetail(wordId)
        .then((data) => {
          setWord(data);
          setNotes(data.user_notes || '');
          setInReview(data.is_in_review || false);
        })
        .catch((err) => showToast('Failed to load word: ' + err.message, 'error'))
        .finally(() => setLoading(false));
    }
  }, [isOpen, wordId, showToast]);

  if (!isOpen) return null;

  const handleSaveNotes = async () => {
    if (!wordId) return;
    setSavingNotes(true);
    try {
      await api.updateWordNotes(wordId, notes);
      showToast('Notes saved successfully!', 'success');
      onWordUpdated?.();
    } catch (err) {
      showToast('Failed to save notes: ' + err.message, 'error');
    } finally {
      setSavingNotes(false);
    }
  };

  const handleToggleReview = async () => {
    if (!wordId) return;
    try {
      const nextState = !inReview;
      await api.toggleWordReview(wordId, nextState);
      setInReview(nextState);
      setWord((prev) => (prev ? { ...prev, is_in_review: nextState } : prev));
      showToast(nextState ? 'Added to review queue' : 'Removed from review queue', 'info');
      onWordUpdated?.();
    } catch (err) {
      showToast('Error updating queue status: ' + err.message, 'error');
    }
  };

  const handleGenerateAi = async () => {
    if (!word) return;
    setGeneratingAi(true);
    try {
      const res = await api.getAiExplanation(word.kanji || word.kana, word.kana, word.meaning, word.level || 'N5');
      setAiResult(res);
      showToast(
        res.source === 'gemini-api' ? 'Generated a fresh sentence & mnemonic with Gemini!' : 'Loaded a study sentence & mnemonic.',
        'success'
      );
    } catch (err) {
      showToast('AI generation notice: ' + err.message, 'warning');
    } finally {
      setGeneratingAi(false);
    }
  };

  const modalJSX = (
    <div
      className="modal-backdrop z-[10000]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel max-w-2xl">
        <button type="button" onClick={onClose} className="modal-close !text-slate-300 !border-white/20 hover:!text-white" aria-label="Close"><X size={18} /></button>

        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center">
            <div className="w-10 h-10 border-4 border-nobunaga-red border-t-transparent animate-spin mb-3" />
            <p className="label">Loading word…</p>
          </div>
        ) : !word ? (
          <div className="py-16 text-center text-slate-500">Word not found.</div>
        ) : (() => {
          const st = word.stars ?? word.progress?.star_rating ?? 1;
          return (
            <div>
              {/* Ink header */}
              <div className="bg-nobunaga-dark text-white p-6 sm:p-8 border-b-2 border-nobunaga-red relative overflow-hidden">
                <div className="absolute inset-0 bg-paper-texture opacity-60 pointer-events-none" />
                <div className="relative flex flex-wrap items-end justify-between gap-4 pr-10">
                  <div>
                    <div className="flex items-center gap-2 mb-3 text-[11px] font-mono text-slate-400">
                      <span className="px-2 py-0.5 bg-nobunaga-red/30 border border-nobunaga-red/50 text-red-100">JLPT {word.level || word.jlpt_level || 'N5'}</span>
                      <span className="text-amber-400 tracking-tight">{'★'.repeat(st)}<span className="text-slate-700">{'★'.repeat(5 - st)}</span></span>
                    </div>
                    <div className="font-kanji text-5xl sm:text-6xl font-bold leading-tight">{word.kanji || word.kana}</div>
                    <div className="flex items-baseline gap-3 mt-2">
                      {word.kanji && word.kanji !== word.kana && <span className="font-kanji text-xl text-amber-300">{word.kana}</span>}
                      <span className="font-mono text-sm text-slate-400">{word.romaji}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => speakJapanese(word.kana || word.kanji)}
                      className="w-11 h-11 flex items-center justify-center border border-white/20 hover:bg-nobunaga-red hover:border-nobunaga-red transition-colors"
                      title="Pronounce"
                    >
                      <Volume2 size={20} />
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleReview}
                      className={`h-11 px-4 text-[11px] font-bold uppercase tracking-wider border flex items-center gap-1.5 transition-all ${
                        inReview
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'border-white/30 text-white hover:bg-white hover:text-nobunaga-dark'
                      }`}
                    >
                      <Bookmark size={13} />
                      <span>{inReview ? 'In reviews' : 'Add to reviews'}</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="p-6 sm:p-8 space-y-6">
                <div>
                  <div className="label mb-1">Meaning</div>
                  <p className="text-3xl font-extrabold tracking-tight leading-tight">{word.meaning}</p>
                </div>

                <div className="panel p-4 space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="label">Example sentence</span>
                    {(word.example_sentence || word.example_ja) && (
                      <button
                        type="button"
                        onClick={() => speakJapanese(word.example_sentence || word.example_ja)}
                        className="text-nobunaga-red hover:underline flex items-center gap-1 text-xs font-bold"
                      >
                        <Volume2 size={13} /> Listen
                      </button>
                    )}
                  </div>
                  <p className="font-kanji text-lg">{word.example_sentence || word.example_ja || 'No example sentence added yet.'}</p>
                  <p className="text-sm text-slate-600 italic">{word.example_translation || word.example_en || ''}</p>
                </div>

                <div className="panel-paper p-4 space-y-2 border-l-4 !border-l-nobunaga-red">
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <span className="label !text-nobunaga-red">Memory aid</span>
                    <button type="button" disabled={generatingAi} onClick={handleGenerateAi} className="btn-ghost !py-1 bg-white">
                      <Sparkles size={12} />
                      <span>{generatingAi ? 'Generating…' : 'AI sentence & mnemonic'}</span>
                    </button>
                  </div>
                  <p className="text-sm text-slate-700 leading-relaxed">
                    {word.mnemonic || 'No mnemonic yet. Generate one with the button.'}
                  </p>
                  {aiResult && (
                    <div className="mt-2 pt-3 border-t border-nobunaga-dark/10 space-y-1.5 text-sm">
                      <div className="label">{aiResult.source === 'gemini-api' ? 'AI suggestion (Gemini)' : 'Study suggestion'}</div>
                      {aiResult.example_sentence && <p className="font-kanji text-base">{aiResult.example_sentence}</p>}
                      {aiResult.example_romaji && <p className="font-mono text-xs text-slate-500">{aiResult.example_romaji}</p>}
                      {aiResult.example_translation && <p className="italic text-slate-600">{aiResult.example_translation}</p>}
                      {aiResult.grammar && <p className="text-slate-600 text-xs">{aiResult.grammar}</p>}
                      {aiResult.mnemonic && <p className="text-slate-700"><span className="font-bold text-nobunaga-red">Mnemonic: </span>{aiResult.mnemonic}</p>}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <label className="field-label !mb-0">My notes</label>
                    <button type="button" disabled={savingNotes} onClick={handleSaveNotes} className="btn-ghost !py-1 bg-white">
                      <Save size={12} />
                      <span>{savingNotes ? 'Saving…' : 'Save notes'}</span>
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Your own reminders, associations or grammar patterns…"
                    className="field"
                  />
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );

  return createPortal(modalJSX, document.body);
}
