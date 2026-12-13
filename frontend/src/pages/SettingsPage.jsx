import React, { useState, useEffect, useRef } from 'react';
import { Download, Upload, Save, Target, RotateCcw, Settings as SettingsIcon, UserCheck, LogOut, GraduationCap } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function SettingsPage({ openAuthModal, onDataImported, openOnboarding }) {
  const { user, isGuest, settings, updateSettings, logout } = useAuth();
  const { showToast } = useToast();

  const [dailyGoal, setDailyGoal] = useState(settings?.daily_goal || 20);
  const [dailyNew, setDailyNew] = useState(settings?.daily_new_words ?? 10);
  const [preferredLevel, setPreferredLevel] = useState(settings?.preferred_level || 'N5');
  const [furiganaMode, setFuriganaMode] = useState(settings?.furigana_mode || 'always');
  const [audioAutoplay, setAudioAutoplay] = useState(settings?.audio_autoplay ?? true);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef(null);

  // Keep the form in sync when settings arrive or change elsewhere
  useEffect(() => {
    if (!settings) return;
    setDailyGoal(settings.daily_goal || 20);
    setDailyNew(settings.daily_new_words ?? 10);
    setPreferredLevel(settings.preferred_level || 'N5');
    setFuriganaMode(settings.furigana_mode === 'never' ? 'off' : (settings.furigana_mode || 'always'));
    setAudioAutoplay(settings.audio_autoplay ?? true);
  }, [settings]);

  const handleSavePreferences = async () => {
    setSaving(true);
    try {
      await updateSettings({
        daily_goal: Number(dailyGoal),
        daily_new_words: Number(dailyNew),
        preferred_level: preferredLevel,
        furigana_mode: furiganaMode,
        audio_autoplay: audioAutoplay
      });
      showToast('Settings saved successfully!', 'success');
    } catch (err) {
      showToast('Failed to save settings: ' + err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExportBackup = async () => {
    try {
      const data = await api.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kotoba_master_backup_${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Backup downloaded successfully!', 'success');
    } catch (err) {
      showToast('Export failed: ' + err.message, 'error');
    }
  };

  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImporting(true);
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        let payload;
        try {
          payload = JSON.parse(event.target.result);
        } catch {
          throw new Error('That file is not valid JSON.');
        }
        const res = await api.importData(payload);
        showToast(res.message || 'Backup imported successfully!', 'success');
        onDataImported?.();
      } catch (err) {
        showToast('Import error: ' + err.message, 'error');
      } finally {
        setImporting(false);
        if (fileInputRef.current) fileInputRef.current.value = ''; // allow re-importing the same file
      }
    };
    reader.onerror = () => {
      showToast('Could not read that file.', 'error');
      setImporting(false);
    };
    reader.readAsText(file);
  };

  const NEW_PRESETS = [
    { n: 0, label: 'Pause' },
    { n: 5, label: 'Light' },
    { n: 10, label: 'Steady' },
    { n: 15, label: 'Keen' },
    { n: 20, label: 'Intense' },
  ];
  const daysFor = (n) => (n > 0 ? Math.ceil(1000 / n) : null);

  return (
    <div className="page-wrap max-w-5xl space-y-10 animate-fade-in">
      <section className="border-b border-nobunaga-dark/15 pb-8 space-y-4">
        <div className="kicker"><SettingsIcon size={13} /> Preferences</div>
        <h1 className="h-display text-5xl sm:text-7xl">Your <span className="text-nobunaga-red">Settings</span>.</h1>
        <p className="text-slate-700 font-medium max-w-xl">Set your daily pace, how readings are shown, and keep a backup of your progress.</p>
      </section>

      {isGuest && (
        <div className="panel-ink p-5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <div className="font-display text-xl uppercase tracking-wide">You're studying as a guest</div>
            <p className="text-sm text-slate-300 mt-1">Progress lives in this browser only. Create an account to keep it. Everything you've studied carries over.</p>
          </div>
          <button onClick={() => openAuthModal('register')} className="btn-red shrink-0">
            <UserCheck size={16} /> Create Account
          </button>
        </div>
      )}

      {/* Daily pace */}
      <section className="panel p-6 sm:p-8 space-y-8">
        <div className="flex items-center gap-3">
          <div className="icon-box"><GraduationCap size={20} /></div>
          <div>
            <h2 className="h-section">Daily pace</h2>
            <p className="text-xs text-slate-500">How many new Core 1000 words to learn, and how many reviews to aim for each day.</p>
          </div>
        </div>

        <div>
          <div className="field-label">New words per day</div>
          <div className="grid grid-cols-5 border-2 border-nobunaga-dark">
            {NEW_PRESETS.map((p, i) => (
              <button
                key={p.n}
                type="button"
                onClick={() => setDailyNew(p.n)}
                className={`py-3 text-center transition-colors ${i > 0 ? 'border-l-2 border-nobunaga-dark/15' : ''} ${
                  Number(dailyNew) === p.n ? 'bg-nobunaga-red text-white' : 'bg-white hover:bg-nobunaga-cream'
                }`}
              >
                <div className="font-display text-2xl leading-none">{p.n}</div>
                <div className={`text-[10px] font-bold uppercase tracking-wider mt-1 ${Number(dailyNew) === p.n ? 'text-white/80' : 'text-slate-500'}`}>{p.label}</div>
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-600 mt-2">
            {Number(dailyNew) > 0
              ? <>At {dailyNew} a day you'll meet all 1,000 words in about <strong className="text-nobunaga-red">{daysFor(Number(dailyNew))} days</strong>. Each new word adds a few reviews a day for the next weeks.</>
              : 'New words are paused. Reviews continue as usual.'}
          </p>
        </div>

        <div>
          <label className="field-label">Daily review goal: {dailyGoal} cards</label>
          <input
            type="range"
            min={5}
            max={100}
            step={5}
            value={dailyGoal}
            onChange={(e) => setDailyGoal(e.target.value)}
            className="w-full accent-nobunaga-red cursor-pointer"
          />
          <div className="flex justify-between text-[10px] text-slate-500 font-mono mt-1">
            <span>5 casual</span>
            <span>20 standard</span>
            <span>100 hardcore</span>
          </div>
        </div>
      </section>

      {/* Display */}
      <section className="panel p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3">
          <div className="icon-box"><Target size={20} /></div>
          <div>
            <h2 className="h-section">Study display</h2>
            <p className="text-xs text-slate-500">How cards look and sound during reviews.</p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div>
            <label className="field-label">Reading (furigana)</label>
            <select value={furiganaMode} onChange={(e) => setFuriganaMode(e.target.value)} className="field">
              <option value="always">Always show the reading</option>
              <option value="hover">Hidden, tap to reveal</option>
              <option value="off">Hidden until answered</option>
            </select>
          </div>
          <div>
            <label className="field-label">Default JLPT level</label>
            <select value={preferredLevel} onChange={(e) => setPreferredLevel(e.target.value)} className="field">
              <option value="N5">JLPT N5 (Beginner)</option>
              <option value="N4">JLPT N4 (Elementary)</option>
            </select>
          </div>
          <label className="sm:col-span-2 flex items-center gap-3 p-3 border border-nobunaga-dark/20 bg-nobunaga-cream/40 cursor-pointer hover:border-nobunaga-dark/40">
            <input
              type="checkbox"
              checked={audioAutoplay}
              onChange={(e) => setAudioAutoplay(e.target.checked)}
              className="w-4 h-4 accent-nobunaga-red cursor-pointer"
            />
            <span className="text-sm">Play the Japanese pronunciation automatically when a new card appears</span>
          </label>
        </div>
      </section>

      <div className="flex justify-end">
        <button disabled={saving} onClick={handleSavePreferences} className="btn-red btn-lg w-full sm:w-auto">
          <Save size={18} />
          <span>{saving ? 'Saving…' : 'Save Settings'}</span>
        </button>
      </div>

      {/* Data */}
      <section className="panel-paper p-6 sm:p-8 space-y-4">
        <div>
          <h2 className="h-section">Backup &amp; restore</h2>
          <p className="text-xs text-slate-600 mt-1">Your data is yours. Export a JSON snapshot of your schedule, notes and history.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button onClick={handleExportBackup} className="panel panel-hover p-4 flex items-center justify-between text-left group">
            <div>
              <div className="text-sm font-bold group-hover:text-nobunaga-red">Export backup</div>
              <div className="text-[11px] text-slate-500">Download all review history and cards</div>
            </div>
            <Download size={18} className="text-slate-400 group-hover:text-nobunaga-red" />
          </button>
          <label className="panel panel-hover p-4 flex items-center justify-between cursor-pointer group">
            <div>
              <div className="text-sm font-bold group-hover:text-nobunaga-red">{importing ? 'Importing…' : 'Import backup'}</div>
              <div className="text-[11px] text-slate-500">Restore from a JSON file</div>
            </div>
            <Upload size={18} className="text-slate-400 group-hover:text-nobunaga-red" />
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              disabled={importing}
              className="hidden"
            />
          </label>
        </div>
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="panel p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-bold">Setup guide</div>
            <div className="text-xs text-slate-500">Run the welcome guide again.</div>
          </div>
          <button onClick={openOnboarding} className="btn-ghost shrink-0"><RotateCcw size={13} /> Open</button>
        </div>
        {user && (
          <div className="panel p-5 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="label">Signed in as</div>
              <div className="text-sm font-bold truncate">{isGuest ? 'Guest session' : `${user.username} (${user.email})`}</div>
            </div>
            <button
              onClick={() => {
                if (!isGuest || window.confirm('Leave guest mode? Guest progress cannot be recovered unless you create an account first.')) {
                  logout();
                }
              }}
              className="btn-ghost shrink-0 hover:!bg-nobunaga-red hover:!text-white"
            >
              <LogOut size={13} /> Log out
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
