import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from './context/AuthContext';
import { ToastProvider, useToast } from './context/ToastContext';
import Navbar from './components/Navbar';
import LandingPage from './pages/LandingPage';
import Dashboard from './pages/Dashboard';
import ReviewSession from './pages/ReviewSession';
import LearnSession from './pages/LearnSession';
import DeckLibrary from './pages/DeckLibrary';
import StatsPage from './pages/StatsPage';
import SettingsPage from './pages/SettingsPage';
import AuthModal from './pages/AuthModal';
import OnboardingModal from './pages/OnboardingModal';
import { api } from './api';

const onboardingKey = (userId) => `kotoba_onboarding_completed_${userId}`;

// Big faded background kanji per page, like the landing page's 記憶
const WATERMARKS = {
  dashboard: '今日',
  learn: '学',
  review: '復習',
  decks: '単語',
  stats: '記録',
  settings: '設定'
};

function AppContent() {
  const { user, loading, settings, loginGuest } = useAuth();
  const { showToast } = useToast();
  const [currentView, setCurrentView] = useState('dashboard');
  const [summary, setSummary] = useState(null);
  const [newRemaining, setNewRemaining] = useState(0);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState('login');
  const [authResetToken, setAuthResetToken] = useState('');
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [dataVersion, setDataVersion] = useState(0); // bump to remount pages after big data changes

  // Header data: due count, streak, today's reviews
  const refreshSummary = useCallback(async () => {
    if (!user) {
      setSummary(null);
      return;
    }
    try {
      const [sum, plan] = await Promise.all([api.getSummary(), api.getStudyToday()]);
      setSummary(sum);
      setNewRemaining(plan?.new_remaining_today ?? 0);
    } catch (e) {
      // non-critical
    }
  }, [user]);

  useEffect(() => {
    refreshSummary();
  }, [refreshSummary, currentView]);

  // Handle links from emails: /?reset_token=... and /?verify_token=...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const resetToken = params.get('reset_token');
    const verifyToken = params.get('verify_token');
    if (!resetToken && !verifyToken) return;

    window.history.replaceState({}, '', window.location.pathname);

    if (resetToken) {
      setAuthResetToken(resetToken);
      setAuthInitialMode('reset');
      setAuthModalOpen(true);
    }
    if (verifyToken) {
      api.verifyEmail(verifyToken)
        .then((res) => showToast(res.message || 'Email verified!', 'success'))
        .catch((err) => showToast(err.message, 'error'));
    }
  }, [showToast]);

  // Show onboarding once per user, until the server says it's complete
  useEffect(() => {
    if (!user || !settings) {
      setOnboardingOpen(false);
      return;
    }
    const doneLocally = localStorage.getItem(onboardingKey(user.id)) === 'true';
    setOnboardingOpen(!(settings.onboarding_completed || doneLocally));
  }, [user, settings]);

  // Go back to the dashboard whenever a different account signs in
  useEffect(() => {
    setCurrentView('dashboard');
  }, [user?.id]);

  const handleOpenAuth = (mode = 'login') => {
    setAuthResetToken('');
    setAuthInitialMode(mode);
    setAuthModalOpen(true);
  };

  const handleStartGuest = async () => {
    try {
      await loginGuest();
      showToast('Welcome! You are studying in Guest Mode.', 'info');
    } catch (err) {
      showToast('Could not start guest mode: ' + err.message, 'error');
    }
  };

  const markOnboardingDone = () => {
    if (user) localStorage.setItem(onboardingKey(user.id), 'true');
    setOnboardingOpen(false);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-nobunaga-cream flex flex-col items-center justify-center text-nobunaga-dark">
        <div className="w-14 h-14 bg-nobunaga-red text-white flex items-center justify-center font-kanji text-3xl font-bold shadow-lg animate-pulse mb-4">
          言
        </div>
        <span className="font-display tracking-widest text-lg text-nobunaga-red">KOTOBA MASTER</span>
      </div>
    );
  }

  const authModal = (
    <AuthModal
      isOpen={authModalOpen}
      initialMode={authInitialMode}
      initialResetToken={authResetToken}
      onClose={() => setAuthModalOpen(false)}
      onAuthSuccess={() => {
        setCurrentView('dashboard');
        refreshSummary();
      }}
    />
  );

  // If not logged in, render the Nobunaga-style landing page
  if (!user) {
    return (
      <>
        <LandingPage
          onStartGuest={handleStartGuest}
          onOpenAuth={handleOpenAuth}
          onExploreDecks={() => handleOpenAuth('login')}
        />
        {authModal}
      </>
    );
  }

  const dueCount = summary?.due_count ?? 0;

  return (
    <div className="page flex flex-col font-sans selection:bg-nobunaga-red selection:text-white !overflow-visible">
      <div className="watermark font-kanji" aria-hidden="true">{WATERMARKS[currentView] || '言葉'}</div>
      {/* Global Navbar */}
      <Navbar
        currentView={currentView}
        setCurrentView={setCurrentView}
        dueCount={dueCount}
        newCount={newRemaining}
        streak={summary?.current_streak ?? 0}
        openAuthModal={handleOpenAuth}
      />

      {/* Main Content View Switcher */}
      <main className="flex-1 relative z-10">
        {currentView === 'dashboard' && (
          <Dashboard
            key={dataVersion}
            summary={summary}
            onStartLearn={() => setCurrentView('learn')}
            onStartReview={() => setCurrentView('review')}
            onBrowseDecks={() => setCurrentView('decks')}
            onViewStats={() => setCurrentView('stats')}
          />
        )}

        {currentView === 'learn' && (
          <LearnSession
            onBackToDashboard={() => setCurrentView('dashboard')}
            onStartReview={() => setCurrentView('review')}
            onOpenSettings={() => setCurrentView('settings')}
            onProgressChanged={refreshSummary}
          />
        )}

        {currentView === 'review' && (
          <ReviewSession
            onBackToDashboard={() => setCurrentView('dashboard')}
            onBrowseDecks={() => setCurrentView('decks')}
            onStartLearn={() => setCurrentView('learn')}
            onProgressChanged={refreshSummary}
          />
        )}

        {currentView === 'decks' && <DeckLibrary onQueueChanged={refreshSummary} />}

        {currentView === 'stats' && <StatsPage />}

        {currentView === 'settings' && (
          <SettingsPage
            openAuthModal={handleOpenAuth}
            onDataImported={() => {
              refreshSummary();
              setDataVersion((v) => v + 1);
            }}
            openOnboarding={() => setOnboardingOpen(true)}
          />
        )}
      </main>

      {/* Global Modals */}
      {authModal}

      <OnboardingModal
        isOpen={onboardingOpen}
        onClose={markOnboardingDone}
        onComplete={(startLearning) => {
          markOnboardingDone();
          refreshSummary();
          setDataVersion((v) => v + 1);
          setCurrentView(startLearning ? 'learn' : 'dashboard');
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppContent />
    </ToastProvider>
  );
}
