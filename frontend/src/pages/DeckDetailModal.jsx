import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { X, Plus, Volume2, Lock, Check } from 'lucide-react';
import { api } from '../api';
import { useToast } from '../context/ToastContext';
import { speakJapanese } from '../utils/audio';

export default function DeckDetailModal({ deckId, lessonData, isOpen, onClose, onWordClick, onDeckQueued, escapeDisabled = false, reloadKey = 0 }) {
  const [deck, setDeck] = useState(null);
  const [loading, setLoading] = useState(true);
  const [addingQueue, setAddingQueue] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const { showToast } = useToast();

  // Lock body scroll and handle ESC key when modal is open
  useEffect(() => {
    if (!isOpen) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e) => {
      // When a word card is open on top, Escape should only close that card
      if (e.key === 'Escape' && !escapeDisabled) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, escapeDisabled]);

  const loadDeck = useCallback(async (showSpinner = true) => {
    setErrorMsg(null);
    if (showSpinner) setLoading(true);
    try {
      if (lessonData) {
        const words = await api.getChapterWords(lessonData.lesson_number);
        setDeck({
          id: `lesson-${lessonData.lesson_number}`,
          title: lessonData.title,
          japanese_title: lessonData.description || `第${lessonData.lesson_number}課`,
          description: `Minna no Nihongo I • Lesson ${lessonData.lesson_number}`,
          level: 'N5',
          icon: '📖',
          words: words || []
        });
      } else if (deckId) {
        setDeck(await api.getDeckDetail(deckId));
      }
    } catch (err) {
      setErrorMsg(err.message || 'Failed to load deck.');
    } finally {
      setLoading(false);
    }
  }, [deckId, lessonData]);

  useEffect(() => {
    if (!isOpen) {
      setDeck(null);
      setErrorMsg(null);
      return;
    }
    loadDeck(true);
  }, [isOpen, loadDeck]);

  // Refresh quietly when a word inside this deck was changed (e.g. added to the queue)
  useEffect(() => {
    if (isOpen && reloadKey > 0) loadDeck(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  if (!isOpen) return null;

  const handleAddToQueue = async () => {
    setAddingQueue(true);
    try {
      if (lessonData) {
        const res = await api.addChapterToQueue(lessonData.lesson_number);
        showToast(res.message || `Lesson ${lessonData.lesson_number} added to review queue!`, 'success');
      } else if (deckId) {
        const res = await api.addDeckToQueue(deckId);
        showToast(res.message || 'Deck added to review queue!', 'success');
      }
      await loadDeck(false);
      onDeckQueued?.();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setAddingQueue(false);
    }
  };

  const modalJSX = (
    <div
      className="modal-backdrop z-[9999]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel max-w-3xl flex flex-col !overflow-hidden max-h-[88vh]">
        <button type="button" onClick={onClose} className="modal-close" aria-label="Close"><X size={18} /></button>

        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center">
            <div className="w-10 h-10 border-4 border-nobunaga-red border-t-transparent animate-spin mb-3" />
            <p className="label">Loading deck…</p>
          </div>
        ) : errorMsg ? (
          <div className="py-16 px-6 text-center flex flex-col items-center justify-center space-y-4">
            <div className="icon-box w-14 h-14"><Lock size={26} /></div>
            <div>
              <h3 className="h-display text-3xl mb-2">
                {errorMsg.toLowerCase().includes('locked') ? 'Lesson locked' : 'Could not load'}
              </h3>
              <p className="text-sm text-slate-600 max-w-md mx-auto">{errorMsg}</p>
            </div>
            <button onClick={onClose} className="btn-outline">Back to Library</button>
          </div>
        ) : !deck ? (
          <div className="py-16 text-center text-slate-500">Deck not found.</div>
        ) : (
          <>
            {/* Header */}
            <div className="shrink-0 p-6 sm:p-8 pb-5 border-b-2 border-nobunaga-dark bg-white pr-16 relative overflow-hidden">
              <div className="absolute right-12 -bottom-8 font-kanji text-[110px] font-black text-nobunaga-red/[0.07] leading-none select-none pointer-events-none">
                {(deck.japanese_title || deck.name_ja || '語').slice(0, 2)}
              </div>
              <div className="relative flex items-start gap-4">
                <div className="w-14 h-14 text-3xl border border-nobunaga-dark/15 bg-nobunaga-cream flex items-center justify-center shrink-0">
                  {deck.icon || '🎌'}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className="chip-red">JLPT {deck.level || deck.jlpt_level || 'N5'}</span>
                    <span className="text-xs text-slate-500 font-mono">
                      {deck.word_count ?? deck.total_words ?? deck.words?.length ?? 0} words
                    </span>
                  </div>
                  <h2 className="h-display text-3xl sm:text-4xl">{deck.title || deck.name}</h2>
                  <p className="text-xs text-slate-600 mt-1">
                    {(deck.japanese_title || deck.name_ja) && <span className="font-kanji text-nobunaga-red">{deck.japanese_title || deck.name_ja} • </span>}
                    {deck.description}
                  </p>
                </div>
              </div>
            </div>

            {/* Action bar */}
            {(() => {
              const total = deck.words?.length || 0;
              const queued = (deck.words || []).filter((w) => w.is_in_review).length;
              const allQueued = total > 0 && queued === total;
              return (
                <div className="shrink-0 px-6 sm:px-8 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-nobunaga-dark/10">
                  <div className="flex items-center gap-3 flex-1 min-w-[180px]">
                    <span className="label whitespace-nowrap">{queued} / {total} in reviews</span>
                    <div className="bar flex-1 max-w-[160px]"><div className="bar-fill" style={{ width: `${total ? (queued / total) * 100 : 0}%` }} /></div>
                  </div>
                  <button
                    disabled={addingQueue || allQueued || total === 0}
                    onClick={handleAddToQueue}
                    className={allQueued ? 'btn-ghost !text-emerald-700 !border-emerald-600/40' : 'btn-red !py-2 !text-xs'}
                  >
                    {allQueued ? <Check size={14} /> : <Plus size={14} />}
                    <span>
                      {addingQueue ? 'Adding…' : allQueued ? 'All in reviews' : queued > 0 ? 'Add remaining' : 'Add all to reviews'}
                    </span>
                  </button>
                </div>
              );
            })()}

            {/* Word list */}
            <div className="flex-1 overflow-y-auto px-6 sm:px-8 py-4">
              {(deck.words?.length || 0) === 0 && (
                <div className="p-6 text-center text-sm text-slate-500 panel-paper">No vocabulary has been added to this lesson yet.</div>
              )}
              <div className="divide-y divide-nobunaga-dark/10 border-y border-nobunaga-dark/10">
                {deck.words?.map((word, i) => {
                  const st = word.stars ?? word.progress?.star_rating ?? 1;
                  return (
                    <div
                      key={word.id}
                      onClick={() => onWordClick?.(word.id)}
                      className="py-2.5 px-2 flex items-center justify-between gap-3 cursor-pointer hover:bg-white transition-colors group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono text-[10px] text-slate-400 w-6 shrink-0">{String(i + 1).padStart(2, '0')}</span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            speakJapanese(word.kana || word.kanji);
                          }}
                          className="w-8 h-8 flex items-center justify-center border border-nobunaga-dark/15 text-slate-500 hover:bg-nobunaga-red hover:text-white hover:border-nobunaga-red transition-colors shrink-0"
                          title="Hear it"
                        >
                          <Volume2 size={14} />
                        </button>
                        <div className="min-w-0">
                          <div className="flex items-baseline gap-2 flex-wrap">
                            <span className="font-kanji text-lg font-bold group-hover:text-nobunaga-red transition-colors">{word.kanji || word.kana}</span>
                            {word.kanji && word.kanji !== word.kana && <span className="font-kanji text-xs text-nobunaga-red">{word.kana}</span>}
                          </div>
                          <div className="text-xs text-slate-600 truncate">{word.meaning}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {word.is_in_review && <span className="chip-green">In reviews</span>}
                        <span className="text-xs text-nobunaga-red font-mono tracking-tighter hidden sm:inline">
                          {'★'.repeat(st)}<span className="text-nobunaga-dark/15">{'★'.repeat(5 - st)}</span>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );

  return createPortal(modalJSX, document.body);
}
