import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { api } from '../lib/api';
import type { UserPublic } from '../types';
import { HomeDeckLogo } from './ui/HomeDeckLogo';

interface AuthScreenProps {
  mode: 'setup' | 'login';
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onAuthenticated: (user: UserPublic) => void;
}

export function AuthScreen({ mode, theme, onToggleTheme, onAuthenticated }: AuthScreenProps) {
  const [name, setName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'setup') {
      if (password.length < 8) {
        setError('La password deve avere almeno 8 caratteri.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Le password non coincidono.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'setup') {
        const res = await api.authSetup({
          name: name.trim(),
          lastName: lastName.trim() || undefined,
          email: email.trim(),
          password,
        });
        onAuthenticated(res.user);
      } else {
        const res = await api.authLogin({
          email: email.trim(),
          password,
        });
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operazione non riuscita');
    } finally {
      setSubmitting(false);
    }
  };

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
              {mode === 'setup' ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Configurazione iniziale</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  <span>Area riservata</span>
                </>
              )}
            </div>
            <h1 className="text-2xl sm:text-3xl font-medium ui-ink font-[var(--font-display)]">
              {mode === 'setup' ? 'Crea il primo account amministratore' : 'Accedi a Home Deck'}
            </h1>
            <p className="text-sm ui-subtle leading-relaxed">
              {mode === 'setup'
                ? 'Questo account sarà l’amministratore e il primo intestatario della casa. Potrai aggiungere altri utenti in Impostazioni.'
                : 'Inserisci le tue credenziali per gestire la casa.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'setup' && (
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

            <div>
              <label className="block text-xs font-medium ui-muted mb-1">
                Password *{mode === 'setup' ? ' (almeno 8 caratteri)' : ''}
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={mode === 'setup' ? 8 : 1}
                  autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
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

            {mode === 'setup' && (
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Conferma password *</label>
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

            {error && (
              <div role="alert" className="px-3.5 py-2.5 rounded-lg bg-red-500/10 border border-red-500/25 text-xs ui-danger">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 text-sm font-medium ui-accent-btn rounded-lg transition-opacity disabled:opacity-60"
            >
              {submitting
                ? mode === 'setup'
                  ? 'Creazione account...'
                  : 'Accesso in corso...'
                : mode === 'setup'
                  ? 'Crea account e accedi'
                  : 'Accedi'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
