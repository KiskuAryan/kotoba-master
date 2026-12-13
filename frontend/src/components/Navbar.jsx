import React from 'react';
import { useAuth } from '../context/AuthContext';
import { Flame, BookOpen, Layers, BarChart2, Settings, UserCheck, LogIn, Library, GraduationCap } from 'lucide-react';

export default function Navbar({ currentView, setCurrentView, dueCount = 0, newCount = 0, streak = 0, openAuthModal }) {
  const { user, isGuest, logout } = useAuth();

  const badge = (n) => (n > 0 ? (n > 99 ? '99+' : n) : null);
  const navItems = [
    { id: 'dashboard', label: 'Today', jp: '今日', icon: Layers },
    { id: 'learn', label: 'Learn', jp: '学ぶ', icon: GraduationCap, badge: badge(newCount) },
    { id: 'review', label: 'Review', jp: '復習', icon: BookOpen, badge: badge(dueCount) },
    { id: 'decks', label: 'Decks', jp: '単語帳', icon: Library },
    { id: 'stats', label: 'Stats', jp: '記録', icon: BarChart2 },
    { id: 'settings', label: 'Settings', jp: '設定', icon: Settings },
  ];

  return (
    <>
    <header className="sticky top-0 z-40 bg-nobunaga-cream/90 backdrop-blur-sm border-b border-nobunaga-dark/15 text-nobunaga-dark">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        {/* Brand */}
        <button onClick={() => setCurrentView('dashboard')} className="flex items-center gap-3 text-left group shrink-0">
          <div className="w-9 h-9 bg-nobunaga-red text-white flex items-center justify-center font-kanji text-xl font-bold shadow-sm group-hover:-rotate-6 transition-transform">
            言
          </div>
          <div className="hidden sm:block md:hidden xl:block">
            <div className="font-display tracking-widest text-lg font-black text-nobunaga-red leading-none">KOTOBA MASTER</div>
            <div className="text-[9px] tracking-[0.2em] uppercase font-bold text-slate-600 mt-1">言葉マスター • Daily Japanese</div>
          </div>
        </button>

        {/* Desktop nav */}
        <nav className="hidden md:flex items-stretch h-full">
          {navItems.map((item) => {
            const isActive = currentView === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setCurrentView(item.id)}
                className={`relative px-2.5 lg:px-4 flex flex-col items-center justify-center border-b-[3px] transition-colors ${
                  isActive
                    ? 'border-nobunaga-red text-nobunaga-red'
                    : 'border-transparent text-slate-600 hover:text-nobunaga-dark hover:border-nobunaga-dark/20'
                }`}
              >
                <span className="text-[9px] font-kanji font-bold opacity-70 leading-none mb-0.5">{item.jp}</span>
                <span className="text-xs font-bold uppercase tracking-[0.15em] flex items-center gap-1.5">
                  {item.label}
                  {item.badge !== null && item.badge !== undefined && (
                    <span className="bg-nobunaga-red text-white text-[10px] px-1.5 py-px font-bold tracking-normal">{item.badge}</span>
                  )}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Right side */}
        <div className="flex items-center gap-2 shrink-0">
          {user && (
            <div
              className={`flex items-center gap-1 px-2.5 py-1.5 border text-xs font-bold ${
                streak > 0 ? 'border-nobunaga-red/40 bg-nobunaga-red/10 text-nobunaga-red' : 'border-nobunaga-dark/20 text-slate-500'
              }`}
              title={`Daily study streak: ${streak} day${streak === 1 ? '' : 's'}`}
            >
              <Flame size={14} className={streak > 0 ? 'fill-nobunaga-red' : ''} />
              <span>{streak}d</span>
            </div>
          )}

          {user ? (
            isGuest ? (
              <>
                <button
                  onClick={() => openAuthModal('register')}
                  className="hidden sm:inline-flex btn-ghost bg-white"
                  title="You're studying as a guest. Create an account to keep your progress; everything carries over."
                >
                  <UserCheck size={14} className="text-nobunaga-red" />
                  <span className="hidden lg:inline">Save Progress</span>
                  <span className="lg:hidden">Save</span>
                </button>
                <button
                  onClick={() => {
                    if (window.confirm('Leave guest mode? Guest progress cannot be recovered unless you create an account first.')) {
                      logout();
                    }
                  }}
                  className="text-[11px] font-bold uppercase tracking-wider text-slate-500 hover:text-nobunaga-red px-2 py-1"
                >
                  Exit
                </button>
              </>
            ) : (
              <>
                <span className="text-xs font-bold text-slate-700 hidden lg:inline max-w-[120px] truncate">{user.username}</span>
                <button onClick={logout} className="text-[11px] font-bold uppercase tracking-wider text-slate-500 hover:text-nobunaga-red px-2 py-1">
                  Log out
                </button>
              </>
            )
          ) : (
            <button onClick={() => openAuthModal('login')} className="btn-red !px-4 !py-2 !text-xs">
              <LogIn size={14} />
              <span>Sign In</span>
            </button>
          )}
        </div>
      </div>
    </header>

      {/* Mobile bottom navigation (outside the header: its backdrop-filter would trap position:fixed) */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-nobunaga-cream/95 backdrop-blur-sm border-t-2 border-nobunaga-dark flex justify-around items-stretch">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentView === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setCurrentView(item.id)}
              className={`flex-1 flex flex-col items-center justify-center py-2 relative transition-colors ${
                isActive ? 'text-white bg-nobunaga-red' : 'text-slate-600'
              }`}
            >
              <div className="relative">
                <Icon size={19} />
                {item.badge !== null && item.badge !== undefined && (
                  <span className={`absolute -top-1.5 -right-3 text-[9px] min-w-4 h-4 px-0.5 flex items-center justify-center font-bold ${
                    isActive ? 'bg-white text-nobunaga-red' : 'bg-nobunaga-red text-white'
                  }`}>
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider mt-1">{item.label}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
