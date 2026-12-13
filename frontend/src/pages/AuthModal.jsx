import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../api';
import { X, Mail, Lock, User, KeyRound, Sparkles, Inbox, ExternalLink, CheckCircle } from 'lucide-react';

export default function AuthModal({ initialMode = 'login', initialResetToken = '', isOpen, onClose, onAuthSuccess }) {
  const [mode, setMode] = useState(initialMode); // 'login' | 'register' | 'forgot' | 'reset' | 'dev_emails'
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [devEmails, setDevEmails] = useState([]);

  const { user, isGuest, login, register, loginGuest } = useAuth();
  const { showToast } = useToast();

  useEffect(() => {
    if (!isOpen) return;
    setMode(initialMode);
    setPassword('');
    setNewPassword('');
    if (initialResetToken) setResetToken(initialResetToken);
  }, [initialMode, initialResetToken, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsLoading(true);
    try {
      if (mode === 'login') {
        await login(username.trim(), password);
        showToast('Logged in successfully!', 'success');
        onAuthSuccess?.();
        onClose();
      } else if (mode === 'register') {
        await register(username.trim(), email.trim(), password);
        showToast(
          isGuest
            ? 'Account created! Your guest progress has been saved to it.'
            : 'Account created successfully! Welcome to Kotoba Master.',
          'success'
        );
        onAuthSuccess?.();
        onClose();
      } else if (mode === 'forgot') {
        const res = await api.forgotPassword(email.trim());
        showToast(res.message || 'If that email exists, a reset link has been sent.', 'info');
        if (res.dev_token) {
          // Local development without SMTP: jump straight to the reset form
          setResetToken(res.dev_token);
          setMode('reset');
        } else {
          setMode('login');
        }
      } else if (mode === 'reset') {
        await api.resetPassword(resetToken, newPassword);
        showToast('Password reset successfully! Please log in.', 'success');
        setMode('login');
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleGuest = async () => {
    setIsLoading(true);
    try {
      await loginGuest();
      showToast('Welcome! You are now in Guest Mode.', 'info');
      onAuthSuccess?.();
      onClose();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchDevEmails = async () => {
    try {
      const data = await api.getDevEmails();
      setDevEmails(data);
    } catch (err) {
      console.warn('Failed to fetch dev emails:', err);
    }
  };

  return (
    <div className="modal-backdrop z-50">
      <div className="modal-panel max-w-md p-6 sm:p-8">
        {/* Close Button */}
        <button onClick={onClose} className="modal-close" aria-label="Close">
          <X size={20} />
        </button>

        {/* Header */}
        <div className="mb-6 pr-8">
          <div className="w-11 h-11 bg-nobunaga-red text-white flex items-center justify-center font-kanji text-2xl font-black mb-4 shadow-md">
            言
          </div>
          <h2 className="h-display text-4xl">
            {mode === 'login' && <>Welcome <span className="text-nobunaga-red">back</span></>}
            {mode === 'register' && <>Join <span className="text-nobunaga-red">Kotoba</span></>}
            {mode === 'forgot' && 'Forgot password'}
            {mode === 'reset' && 'New password'}
            {mode === 'dev_emails' && 'Dev mailbox'}
          </h2>
          <p className="text-sm text-slate-600 mt-2">
            {mode === 'login' && 'Sign in to sync your reviews, streak & stars'}
            {mode === 'register' && (isGuest
              ? 'Create an account to keep everything you studied as a guest'
              : 'Create your personal Japanese learning journey')}
            {mode === 'forgot' && 'Enter your email to receive a password reset link'}
            {mode === 'reset' && 'Enter the reset token sent to your email'}
            {mode === 'dev_emails' && 'View locally generated verification & reset emails'}
          </p>
        </div>

        {/* Tab switcher for login / register */}
        {(mode === 'login' || mode === 'register') && (
          <div className="flex border-b-2 border-nobunaga-dark/10 mb-6">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`tab flex-1 -mb-0.5 ${mode === 'login' ? 'tab-active' : ''}`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`tab flex-1 -mb-0.5 ${mode === 'register' ? 'tab-active' : ''}`}
            >
              Register
            </button>
          </div>
        )}

        {/* DEV MAILBOX VIEW */}
        {mode === 'dev_emails' ? (
          <div className="space-y-4">
            <div className="flex justify-between items-center text-xs text-slate-600 pb-2 border-b border-nobunaga-dark/10">
              <span>Captured Email Simulator ({devEmails.length})</span>
              <button
                onClick={fetchDevEmails}
                className="text-nobunaga-red hover:underline font-bold"
              >
                Refresh
              </button>
            </div>

            <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
              {devEmails.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500 panel-paper">
                  No simulated emails yet. Register or request password reset first.
                </div>
              ) : (
                devEmails.map((item, idx) => (
                  <div key={idx} className="p-3 panel text-xs space-y-1">
                    <div className="flex justify-between text-slate-500 text-[10px]">
                      <span>To: <strong className="text-nobunaga-dark">{item.to}</strong></span>
                      <span>{item.subject}</span>
                    </div>
                    {item.token && (
                      <div className="pt-1 flex items-center justify-between">
                        <span className="font-mono text-nobunaga-red text-[11px] truncate max-w-[200px]">
                          Token: {item.token}
                        </span>
                        <button
                          onClick={() => {
                            setResetToken(item.token);
                            setMode('reset');
                          }}
                          className="btn-ghost !py-0.5 !px-2 !text-[10px]"
                        >
                          Use Token
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            <button
              onClick={() => setMode('login')}
              className="btn-outline w-full"
            >
              Back to Sign In
            </button>
          </div>
        ) : (
          /* FORM VIEW */
          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="field-label">Username</label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={50}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. samurai99"
                    className="field !pl-10"
                  />
                </div>
              </div>
            )}

            {(mode === 'register' || mode === 'forgot') && (
              <div>
                <label className="field-label">Email</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@domain.com"
                    className="field !pl-10"
                  />
                </div>
              </div>
            )}

            {mode === 'login' && (
              <div>
                <label className="field-label">Username or Email</label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Username or email"
                    className="field !pl-10"
                  />
                </div>
              </div>
            )}

            {(mode === 'login' || mode === 'register') && (
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="field-label !mb-0">Password</label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => setMode('forgot')}
                      className="text-xs font-bold text-slate-500 hover:text-nobunaga-red transition-colors"
                    >
                      Forgot?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'register' ? 'At least 6 characters' : '••••••••'}
                    minLength={mode === 'register' ? 6 : undefined}
                    className="field !pl-10"
                  />
                </div>
              </div>
            )}

            {mode === 'reset' && (
              <>
                <div>
                  <label className="field-label">Reset Token</label>
                  <div className="relative">
                    <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                    <input
                      type="text"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      placeholder="Paste token here"
                      className="field !pl-10 font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="field-label">New Password</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                    <input
                      type="password"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="New password (6+ characters)"
                      minLength={6}
                      className="field !pl-10"
                    />
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={isLoading}
              className="btn-red w-full !py-3"
            >
              {isLoading ? (
                <span>Loading...</span>
              ) : (
                <span>
                  {mode === 'login' && 'Sign In'}
                  {mode === 'register' && 'Create Account'}
                  {mode === 'forgot' && 'Send Reset Link'}
                  {mode === 'reset' && 'Update Password'}
                </span>
              )}
            </button>

            {(mode === 'forgot' || mode === 'reset') && (
              <button
                type="button"
                onClick={() => setMode('login')}
                className="w-full text-xs font-bold text-slate-500 hover:text-nobunaga-red"
              >
                ← Back to Sign In
              </button>
            )}
          </form>
        )}

        {/* Dev Mailbox Simulator Shortcut Button */}
        {mode !== 'dev_emails' && (
          <div className="mt-5 pt-3 border-t border-nobunaga-dark/10 flex justify-between items-center text-xs text-slate-500">
            <button
              onClick={() => {
                fetchDevEmails();
                setMode('dev_emails');
              }}
              className="hover:text-nobunaga-red flex items-center gap-1 text-[11px]"
            >
              <Inbox size={13} />
              <span>Dev Mailbox (Inspect Verification / Reset Links)</span>
            </button>
          </div>
        )}

        {/* Guest Mode option */}
        {(mode === 'login' || mode === 'register') && !user && (
          <div className="mt-3">
            <div className="relative flex py-2 items-center">
              <div className="flex-grow border-t border-nobunaga-dark/10"></div>
              <span className="flex-shrink mx-3 label">or</span>
              <div className="flex-grow border-t border-nobunaga-dark/10"></div>
            </div>
            <button
              type="button"
              onClick={handleGuest}
              disabled={isLoading}
              className="btn-outline w-full"
            >
              <Sparkles size={14} />
              <span>Continue as Guest</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
