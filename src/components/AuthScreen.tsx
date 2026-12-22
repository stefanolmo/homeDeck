import React, { useEffect, useRef, useState } from 'react';
import { Archive, ArrowLeft, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, Lock, Mail, Moon, ShieldCheck, Sun } from 'lucide-react';
import { api } from '../lib/api';
import type { UserPublic } from '../types';
import { HomeDeckLogo } from './ui/HomeDeckLogo';

interface AuthScreenProps {
  mode: 'setup' | 'login';
  theme: 'light' | 'dark';
  passwordResetEnabled?: boolean;
  initialResetToken?: string | null;
  onResetTokenConsumed?: () => void;
  onBackupRestored?: (hasUsers: boolean) => void;
  onToggleTheme: () => void;
  onAuthenticated: (user: UserPublic) => void;
}

type AuthView = 'login' | 'setup' | 'forgot' | 'reset';

export function AuthScreen({
  mode,
  theme,
  passwordResetEnabled = false,
  initialResetToken = null,
  onResetTokenConsumed,
  onBackupRestored,
  onToggleTheme,
  onAuthenticated,
}: AuthScreenProps) {
  const [view, setView] = useState<AuthView>(() => {
    if (mode === 'setup') return 'setup';
    if (initialResetToken) return 'reset';
    return 'login';
  });
  const [name, setName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetToken, setResetToken] = useState(initialResetToken || '');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);

  const handleInitialRestore = async (file?: File) => {
    if (!file) return;
    setError(null);
    setNotice(null);
    setRestoringBackup(true);
    try {
      const res = await api.restoreInitialBackup(file);
      if (res.hasUsers) {
        setView('login');
      }
      setNotice(res.message);
      onBackupRestored?.(res.hasUsers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ripristino backup non riuscito');
    } finally {
      setRestoringBackup(false);
    }
  };

  useEffect(() => {
    if (mode === 'setup') {
      setView('setup');
    } else if (initialResetToken) {
      setResetToken(initialResetToken);
      setView('reset');
      setError(null);
      setNotice(null);
    }
  }, [mode, initialResetToken]);

  const switchView = (next: AuthView) => {
    setView(next);
    setError(null);
    setNotice(null);
    setPassword('');
    setConfirmPassword('');
    if (next !== 'reset' && initialResetToken) {
      onResetTokenConsumed?.();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (view === 'setup' || view === 'reset') {
      if (password.length < 8) {
        setError('La password deve avere almeno 8 caratteri.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Le password non coincidono.');
        return;
      }
    }

    if (view === 'reset') {
      const cleanedToken = resetToken.trim();
      if (!/^[a-f0-9]{64}$/i.test(cleanedToken)) {
        setError('Il codice di reset non sembra valido. Controlla di averlo incollato per intero.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (view === 'setup') {
        const res = await api.authSetup({
          name: name.trim(),
          lastName: lastName.trim() || undefined,
          email: email.trim(),
          password,
        });
        onAuthenticated(res.user);
      } else if (view === 'login') {
        const res = await api.authLogin({
          email: email.trim(),
          password,
        });
        onAuthenticated(res.user);
      } else if (view === 'forgot') {
        const res = await api.authForgotPassword({ email: email.trim() });
        setNotice(res.message);
      } else if (view === 'reset') {
        const res = await api.authResetPassword({
          token: resetToken.trim(),
          newPassword: password,
        });
        setResetToken('');
        onResetTokenConsumed?.();
        setPassword('');
        setConfirmPassword('');
        setView('login');
        setNotice(res.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operazione non riuscita');
    } finally {
      setSubmitting(false);
    }
  };

  const heading = (() => {
    if (view === 'setup') {
      return {
        badgeIcon: <ShieldCheck className="w-3.5 h-3.5" />,
        badge: 'Configurazione iniziale',
        title: 'Crea il primo account amministratore',
        subtitle:
          'Questo account sarà l’amministratore e il primo intestatario della casa. Potrai aggiungere altri utenti in Impostazioni.',
      };
    }
    if (view === 'forgot') {
      return {
        badgeIcon: <Mail className="w-3.5 h-3.5" />,
        badge: 'Recupero accesso',
        title: 'Password dimenticata',
        subtitle:
          'Inserisci l’email del tuo account: se esiste, ti invieremo un link e un codice monouso validi 30 minuti.',
      };
    }
    if (view === 'reset') {
      return {
        badgeIcon: <KeyRound className="w-3.5 h-3.5" />,
        badge: 'Nuova password',
        title: 'Reimposta la password',
        subtitle:
          'Scegli una nuova password di almeno 8 caratteri. Tutte le sessioni precedenti verranno disconnesse.',
      };
    }
    return {
      badgeIcon: <Lock className="w-3.5 h-3.5" />,
      badge: 'Area riservata',
      title: 'Accedi a Home Deck',
      subtitle: 'Inserisci le tue credenziali per gestire la casa.',
    };
  })();

  const submitLabel = (() => {
    if (submitting) {
      if (view === 'setup') return 'Creazione account...';
      if (view === 'forgot') return 'Invio richiesta...';
      if (view === 'reset') return 'Aggiornamento password...';
      return 'Accesso in corso...';
    }
    if (view === 'setup') return 'Crea account e accedi';
    if (view === 'forgot') return 'Invia link di recupero';
    if (view === 'reset') return 'Salva nuova password';
    return 'Accedi';
  })();

  return (
    <div className="min-h-screen ui-canvas flex items-center justify-center p-4 sm:p-8 relative">
      <button
        type="button"
        onClick={onToggleTheme}
        aria-label={theme === 'dark' ? 'Attiva tema chiaro' : 'Attiva tema scuro'}
        className="absolute top-5 right-5 p-2.5 ui-surface border ui-border ui-muted hover:ui-ink rounded-lg transition-colors"
      >
        {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>

      <div className="w-full max-w-4xl ui-surface border ui-border rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 shadow-[0_18px_50px_-22px_rgba(31,27,22,0.28)]">
        {/* Visual Architectural Panel */}
        <div className="hidden lg:block lg:col-span-5 relative ui-surface-muted border-r ui-border">
          <img
            src="/src/assets/images/home_overview_hero_1797682976038.jpg"
            alt="Interno casa Home Deck"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#151311]/85 via-[#151311]/35 to-[#151311]/20 p-8 flex flex-col justify-between">
            <div className="inline-flex items-center gap-2.5 text-[#FAF6F0]">
              <HomeDeckLogo className="w-8 h-8 shrink-0" />
              <span className="text-xl font-semibold tracking-tight font-[var(--font-display)]">
                Home Deck
              </span>
            </div>

            <div className="space-y-2 text-[#FAF6F0]">
              <p className="text-lg font-medium leading-snug font-[var(--font-display)]">
                L’archivio privato della tua casa.
              </p>
              <p className="text-xs text-[#FAF6F0]/80 leading-relaxed">
                Planimetrie, contenitori, inventari, garanzie, manutenzioni e manuali tecnici protetti sul tuo server locale.
              </p>
            </div>
          </div>
        </div>

        {/* Form Panel */}
        <div className="lg:col-span-7 p-7 sm:p-10 flex flex-col justify-center">
          <div className="lg:hidden flex items-center gap-2.5 mb-6">
            <HomeDeckLogo className="w-7 h-7 shrink-0" />
            <span className="text-xl font-semibold tracking-tight ui-ink font-[var(--font-display)]">
              Home Deck
            </span>
          </div>

          <div className="space-y-1.5 mb-6">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium ui-accent-text">
              {heading.badgeIcon}
              <span>{heading.badge}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-medium ui-ink font-[var(--font-display)]">
              {heading.title}
            </h1>
            <p className="text-sm ui-subtle leading-relaxed">{heading.subtitle}</p>
          </div>

          {view === 'forgot' && !passwordResetEnabled && (
            <div className="mb-4 px-3.5 py-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs ui-ink leading-relaxed">
              L’invio email non è ancora configurato su questo server. Un amministratore può attivare Gmail/SMTP in{' '}
              <span className="font-medium">Impostazioni → Notifiche email</span> oppure reimpostare la password direttamente dalla gestione utenti.
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {view === 'setup' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium ui-muted mb-1">Nome *</label>
                  <input
                    type="text"
                    required
                    autoComplete="given-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="es. Stefano"
                    className="w-full px-3.5 py-2.5 text-sm border ui-border rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium ui-muted mb-1">Cognome</label>
                  <input
                    type="text"
                    autoComplete="family-name"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="es. Rossi"
                    className="w-full px-3.5 py-2.5 text-sm border ui-border rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30"
                  />
                </div>
              </div>
            )}

            {(view === 'setup' || view === 'login' || view === 'forgot') && (
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Email *</label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nome@esempio.it"
                  className="w-full px-3.5 py-2.5 text-sm border ui-border rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30"
                />
              </div>
            )}

            {view === 'reset' && !initialResetToken && (
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Codice di reset *</label>
                <input
                  type="text"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Incolla il codice ricevuto via email"
                  className="w-full px-3.5 py-2.5 text-xs font-mono border ui-border rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30"
                />
              </div>
            )}

            {(view === 'setup' || view === 'login' || view === 'reset') && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium ui-muted">
                    {view === 'reset' ? 'Nuova password * (almeno 8 caratteri)' : `Password *${view === 'setup' ? ' (almeno 8 caratteri)' : ''}`}
                  </label>
                  {view === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchView('forgot')}
                      className="text-xs font-medium ui-accent-text hover:underline"
                    >
                      Password dimenticata?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={view === 'setup' || view === 'reset' ? 8 : 1}
                    autoComplete={view === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm border ui-border rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Nascondi password' : 'Mostra password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 ui-subtle hover:ui-ink"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {(view === 'setup' || view === 'reset') && (
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">
                  {view === 'reset' ? 'Conferma nuova password *' : 'Conferma password *'}
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border ui-border rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30"
                />
              </div>
            )}

            {notice && (
              <div
                role="status"
                className="px-3.5 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs ui-ink flex items-start gap-2"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{notice}</span>
              </div>
            )}

            {error && (
              <div role="alert" className="px-3.5 py-2.5 rounded-lg bg-red-500/10 border border-red-500/25 text-xs ui-danger">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || restoringBackup || (view === 'forgot' && !passwordResetEnabled)}
              className="w-full py-2.5 px-4 text-sm font-medium ui-accent-btn rounded-lg transition-opacity disabled:opacity-60"
            >
              {submitLabel}
            </button>

            {view === 'setup' && (
              <div className="pt-3 mt-1 border-t ui-border flex flex-col items-center gap-2">
                <p className="text-xs ui-subtle">Stai migrando da un’altra installazione?</p>
                <input
                  ref={backupInputRef}
                  type="file"
                  accept=".tar.gz,.tgz,application/gzip,application/x-gzip"
                  className="hidden"
                  onChange={(e) => {
                    handleInitialRestore(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={restoringBackup || submitting}
                  onClick={() => backupInputRef.current?.click()}
                  className="w-full py-2 px-4 text-xs font-medium ui-ink ui-surface-muted border ui-border hover:opacity-90 rounded-lg inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  {restoringBackup ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Archive className="w-3.5 h-3.5" />}
                  {restoringBackup ? 'Ripristino archivio in corso...' : 'Ripristina da backup completo (.tar.gz)'}
                </button>
              </div>
            )}

            {(view === 'forgot' || view === 'reset') && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => switchView('login')}
                  className="inline-flex items-center gap-1 ui-muted hover:ui-ink font-medium"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Torna al login</span>
                </button>
                {view === 'forgot' && (
                  <button
                    type="button"
                    onClick={() => switchView('reset')}
                    className="ui-accent-text hover:underline font-medium"
                  >
                    Ho già un codice di reset
                  </button>
                )}
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
