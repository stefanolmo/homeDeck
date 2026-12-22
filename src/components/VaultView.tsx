import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  QrCode,
  Search,
  ShieldCheck,
  Trash2,
  Wifi,
} from 'lucide-react';
import type {
  DimoraDatabase,
  VaultAccountCategory,
  VaultEntryPublic,
  VaultSecretPayload,
  VaultStatusResponse,
} from '../types';
import { api } from '../lib/api';
import { isSafeHref } from '../lib/format';
import { Modal } from './ui/Modal';
import { EmptyState } from './ui/EmptyState';

const CATEGORIES: VaultAccountCategory[] = [
  'Router / Gateway',
  'Switch / AP',
  'Wi-Fi',
  'Inverter / FV',
  'Pompa di calore / Caldaia',
  'Domotica / Hub',
  'Allarme / Telecamere',
  'Account cloud / App',
  'Altro',
];

const REVEAL_AUTO_HIDE_MS = 30_000;

function escapeWifiField(value: string): string {
  return value.replace(/([\\;,:"])/g, '\\$1');
}

function buildWifiQrString(ssid: string, security: 'WPA' | 'WEP' | 'nopass', password?: string): string {
  const sec = security || 'WPA';
  const passPart = sec === 'nopass' ? '' : `P:${escapeWifiField(password || '')};`;
  return `WIFI:T:${sec};S:${escapeWifiField(ssid)};${passPart};`;
}

function formatRemaining(expiresAt: number | null, nowMs: number): string {
  if (!expiresAt) return '';
  const diffSec = Math.max(0, Math.floor((expiresAt - nowMs) / 1000));
  const m = Math.floor(diffSec / 60);
  const s = diffSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface VaultViewProps {
  db: DimoraDatabase;
  initialSystemId?: string;
  initialEntryId?: string;
  onOpenSystem: (systemId: string) => void;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

export function VaultView({
  db,
  initialSystemId,
  initialEntryId,
  onOpenSystem,
  onToast,
}: VaultViewProps) {
  const [status, setStatus] = useState<VaultStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Filters
  const [systemFilter, setSystemFilter] = useState<string>(initialSystemId || 'all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [query, setQuery] = useState('');

  // Setup / Unlock forms
  const [setupPass, setSetupPass] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [setupShowPass, setSetupShowPass] = useState(false);
  const [unlockPass, setUnlockPass] = useState('');
  const [unlockShowPass, setUnlockShowPass] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Per-entry revealed secret (auto-hides after 30s)
  const [revealedMap, setRevealedMap] = useState<Record<string, VaultSecretPayload>>({});
  const [loadingRevealId, setLoadingRevealId] = useState<string | null>(null);
  const revealTimersRef = useRef<Record<string, number>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Wi-Fi QR modal
  const [qrState, setQrState] = useState<{ title: string; ssid: string; dataUrl: string } | null>(null);

  // Change Master Password modal
  const [changePwOpen, setChangePwOpen] = useState(false);
  const [changePwForm, setChangePwForm] = useState({ current: '', next: '', confirm: '' });
  const [changePwBusy, setChangePwBusy] = useState(false);
  const [changePwError, setChangePwError] = useState<string | null>(null);

  // Entry create/edit modal
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<VaultEntryPublic | null>(null);
  const [savingEntry, setSavingEntry] = useState(false);
  const [entryForm, setEntryForm] = useState({
    title: '',
    category: 'Router / Gateway' as VaultAccountCategory,
    systemId: '',
    roomId: '',
    hostOrUrl: '',
    username: '',
    ssid: '',
    wifiSecurity: 'WPA' as 'WPA' | 'WEP' | 'nopass',
    password: '',
    clearPassword: false,
    pin: '',
    clearPin: false,
    secretNotes: '',
    clearSecretNotes: false,
  });

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<VaultEntryPublic | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (initialSystemId) setSystemFilter(initialSystemId);
  }, [initialSystemId]);

  const clearAllRevealed = useCallback(() => {
    Object.values(revealTimersRef.current).forEach((timerId) => window.clearTimeout(timerId));
    revealTimersRef.current = {};
    setRevealedMap({});
    setQrState(null);
  }, []);

  const hideEntrySecret = useCallback((id: string) => {
    const existing = revealTimersRef.current[id];
    if (existing) {
      window.clearTimeout(existing);
      delete revealTimersRef.current[id];
    }
    setRevealedMap((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const loadStatus = useCallback(async () => {
    try {
      const data = await api.vaultStatus();
      setStatus(data);
      if (!data.unlocked) {
        clearAllRevealed();
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Impossibile caricare la cassaforte', 'err');
    } finally {
      setLoading(false);
    }
  }, [clearAllRevealed, onToast]);

  useEffect(() => {
    void loadStatus();
    return () => {
      clearAllRevealed();
    };
  }, [loadStatus, clearAllRevealed]);

  // Countdown tick while unlocked; auto-lock UI when expired
  useEffect(() => {
    if (!status?.unlocked || !status.expiresAt) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (status.expiresAt && now >= status.expiresAt) {
        clearAllRevealed();
        setStatus((prev) => (prev ? { ...prev, unlocked: false, expiresAt: null } : prev));
        onToast('Cassaforte bloccata automaticamente per inattività');
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [status?.unlocked, status?.expiresAt, clearAllRevealed, onToast]);

  const systemMap = useMemo(() => new Map((db.systems || []).map((s) => [s.id, s])), [db.systems]);
  const roomMap = useMemo(() => new Map(db.rooms.map((r) => [r.id, r.name])), [db.rooms]);

  const filteredEntries = useMemo(() => {
    const entries = status?.entries || [];
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (systemFilter === 'unlinked' && e.systemId) return false;
      if (systemFilter !== 'all' && systemFilter !== 'unlinked' && e.systemId !== systemFilter) return false;
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      if (q) {
        const sysName = e.systemId ? systemMap.get(e.systemId)?.name || '' : '';
        const roomName = e.roomId ? roomMap.get(e.roomId) || '' : '';
        const hay = `${e.title} ${e.category} ${e.hostOrUrl || ''} ${e.username || ''} ${e.ssid || ''} ${sysName} ${roomName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [status?.entries, systemFilter, categoryFilter, query, systemMap, roomMap]);

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (setupPass.length < 10) {
      setAuthError('La Master Password deve avere almeno 10 caratteri.');
      return;
    }
    if (setupPass !== setupConfirm) {
      setAuthError('Le Master Password non coincidono.');
      return;
    }
    setAuthBusy(true);
    try {
      await api.vaultSetup(setupPass);
      setSetupPass('');
      setSetupConfirm('');
      await loadStatus();
      onToast('Cassaforte creata e sbloccata');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Errore creazione cassaforte');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      await api.vaultUnlock(unlockPass);
      setUnlockPass('');
      await loadStatus();
      onToast('Cassaforte sbloccata');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Master Password non corretta');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLock = async () => {
    try {
      await api.vaultLock();
      clearAllRevealed();
      setStatus((prev) => (prev ? { ...prev, unlocked: false, expiresAt: null } : prev));
      onToast('Cassaforte bloccata');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore blocco cassaforte', 'err');
    }
  };

  const handleChangeMasterPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangePwError(null);
    if (changePwForm.next.length < 10) {
      setChangePwError('La nuova Master Password deve avere almeno 10 caratteri.');
      return;
    }
    if (changePwForm.next !== changePwForm.confirm) {
      setChangePwError('Le nuove Master Password non coincidono.');
      return;
    }
    setChangePwBusy(true);
    try {
      const res = await api.vaultChangeMasterPassword(changePwForm.current, changePwForm.next);
      setChangePwForm({ current: '', next: '', confirm: '' });
      setChangePwOpen(false);
      setStatus((prev) => (prev ? { ...prev, unlocked: true, expiresAt: res.expiresAt } : prev));
      onToast('Master Password aggiornata e archivio ricifrato');
    } catch (err) {
      setChangePwError(err instanceof Error ? err.message : 'Errore cambio Master Password');
    } finally {
      setChangePwBusy(false);
    }
  };

  const handleToggleReveal = async (entry: VaultEntryPublic) => {
    if (revealedMap[entry.id]) {
      hideEntrySecret(entry.id);
      return;
    }
    setLoadingRevealId(entry.id);
    try {
      const res = await api.revealVaultEntry(entry.id);
      setRevealedMap((prev) => ({ ...prev, [entry.id]: res.secrets }));
      setStatus((prev) => (prev ? { ...prev, expiresAt: res.expiresAt } : prev));
      const existing = revealTimersRef.current[entry.id];
      if (existing) window.clearTimeout(existing);
      revealTimersRef.current[entry.id] = window.setTimeout(() => {
        hideEntrySecret(entry.id);
      }, REVEAL_AUTO_HIDE_MS);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Impossibile decifrare la voce', 'err');
      await loadStatus();
    } finally {
      setLoadingRevealId(null);
    }
  };

  const handleCopy = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
      onToast(`${label} copiato`);
    } catch {
      onToast('Copia non disponibile nel browser', 'err');
    }
  };

  const handleShowWifiQr = async (entry: VaultEntryPublic) => {
    if (!entry.ssid) return;
    setLoadingRevealId(entry.id);
    try {
      let secretPass: string | undefined;
      if (entry.wifiSecurity !== 'nopass') {
        const res = await api.revealVaultEntry(entry.id);
        secretPass = res.secrets.password;
        setStatus((prev) => (prev ? { ...prev, expiresAt: res.expiresAt } : prev));
      }
      const qrString = buildWifiQrString(entry.ssid, entry.wifiSecurity || 'WPA', secretPass);
      const dataUrl = await QRCode.toDataURL(qrString, {
        width: 280,
        margin: 2,
        color: { dark: '#1F1B16', light: '#FFFFFF' },
      });
      setQrState({ title: entry.title, ssid: entry.ssid, dataUrl });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Impossibile generare il QR Wi-Fi', 'err');
      await loadStatus();
    } finally {
      setLoadingRevealId(null);
    }
  };

  const openNewEntryModal = (presetSystemId?: string) => {
    setEditingEntry(null);
    setEntryForm({
      title: '',
      category: 'Router / Gateway',
      systemId: presetSystemId || (systemFilter !== 'all' && systemFilter !== 'unlinked' ? systemFilter : ''),
      roomId: '',
      hostOrUrl: '',
      username: '',
      ssid: '',
      wifiSecurity: 'WPA',
      password: '',
      clearPassword: false,
      pin: '',
      clearPin: false,
      secretNotes: '',
      clearSecretNotes: false,
    });
    setEntryModalOpen(true);
  };

  const openEditEntryModal = (entry: VaultEntryPublic) => {
    setEditingEntry(entry);
    setEntryForm({
      title: entry.title,
      category: entry.category,
      systemId: entry.systemId || '',
      roomId: entry.roomId || '',
      hostOrUrl: entry.hostOrUrl || '',
      username: entry.username || '',
      ssid: entry.ssid || '',
      wifiSecurity: entry.wifiSecurity || 'WPA',
      password: '',
      clearPassword: false,
      pin: '',
      clearPin: false,
      secretNotes: '',
      clearSecretNotes: false,
    });
    setEntryModalOpen(true);
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEntry(true);
    try {
      if (editingEntry) {
        await api.updateVaultEntry(editingEntry.id, {
          title: entryForm.title.trim(),
          category: entryForm.category,
          systemId: entryForm.systemId || null,
          roomId: entryForm.roomId || null,
          hostOrUrl: entryForm.hostOrUrl.trim() || null,
          username: entryForm.username.trim() || null,
          ssid: entryForm.ssid.trim() || null,
          wifiSecurity: entryForm.category === 'Wi-Fi' ? entryForm.wifiSecurity : undefined,
          ...(entryForm.clearPassword
            ? { clearPassword: true }
            : entryForm.password
              ? { password: entryForm.password }
              : {}),
          ...(entryForm.clearPin
            ? { clearPin: true }
            : entryForm.pin
              ? { pin: entryForm.pin }
              : {}),
          ...(entryForm.clearSecretNotes
            ? { clearSecretNotes: true }
            : entryForm.secretNotes
              ? { secretNotes: entryForm.secretNotes }
              : {}),
        });
        hideEntrySecret(editingEntry.id);
        onToast('Accesso aggiornato');
      } else {
        await api.createVaultEntry({
          title: entryForm.title.trim(),
          category: entryForm.category,
          systemId: entryForm.systemId || undefined,
          roomId: entryForm.roomId || undefined,
          hostOrUrl: entryForm.hostOrUrl.trim() || undefined,
          username: entryForm.username.trim() || undefined,
          ssid: entryForm.ssid.trim() || undefined,
          wifiSecurity: entryForm.category === 'Wi-Fi' ? entryForm.wifiSecurity : undefined,
          password: entryForm.password || undefined,
          pin: entryForm.pin || undefined,
          secretNotes: entryForm.secretNotes || undefined,
        });
        onToast('Nuovo accesso salvato e cifrato');
      }
      await loadStatus();
      setEntryModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio accesso', 'err');
    } finally {
      setSavingEntry(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteVaultEntry(deleteTarget.id);
      hideEntrySecret(deleteTarget.id);
      setDeleteTarget(null);
      await loadStatus();
      onToast(`"${deleteTarget.title}" eliminato`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione voce', 'err');
    } finally {
      setDeleting(false);
    }
  };

  if (loading || !status) {
    return (
      <div className="ui-surface border rounded-xl p-10 flex items-center justify-center gap-2 text-sm ui-subtle">
        <Loader2 className="w-4 h-4 animate-spin" />
        Caricamento cassaforte...
      </div>
    );
  }

  // FIRST-TIME SETUP
  if (!status.initialized) {
    return (
      <div className="max-w-xl mx-auto ui-surface border rounded-xl p-6 sm:p-8 space-y-5">
        <div className="flex items-start gap-3">
          <span className="w-11 h-11 rounded-xl ui-accent-soft flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </span>
          <div>
            <h2 className="text-xl font-medium ui-ink">Configura la Master Password</h2>
            <p className="text-sm ui-subtle mt-1 leading-relaxed">
              Conserva qui gli account di router, switch, Wi-Fi, inverter, pompa di calore e allarme collegati agli impianti. Tutte le password, i PIN e le note segrete vengono cifrati con <strong>AES-256-GCM</strong> in un file separato dal database.
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs ui-ink leading-relaxed">
          <strong>Importante:</strong> la Master Password non viene mai salvata sul server. Se la dimentichi, le password cifrate non potranno essere recuperate. Conservala anche in un luogo sicuro esterno (es. manager password o copia cartacea).
        </div>

        <form onSubmit={handleSetup} className="space-y-4">
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">
              Master Password * (almeno 10 caratteri)
            </label>
            <div className="relative">
              <input
                type={setupShowPass ? 'text' : 'password'}
                required
                minLength={10}
                autoComplete="new-password"
                value={setupPass}
                onChange={(e) => setSetupPass(e.target.value)}
                className="w-full pl-3.5 pr-10 py-2.5 text-sm border ui-border rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30"
              />
              <button
                type="button"
                onClick={() => setSetupShowPass((v) => !v)}
                aria-label={setupShowPass ? 'Nascondi' : 'Mostra'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 ui-subtle hover:ui-ink"
              >
                {setupShowPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Conferma Master Password *</label>
            <input
              type={setupShowPass ? 'text' : 'password'}
              required
              minLength={10}
              autoComplete="new-password"
              value={setupConfirm}
              onChange={(e) => setSetupConfirm(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border ui-border rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30"
            />
          </div>

          {authError && (
            <div role="alert" className="px-3.5 py-2.5 rounded-lg bg-red-500/10 border border-red-500/25 text-xs ui-danger">
              {authError}
            </div>
          )}

          <button
            type="submit"
            disabled={authBusy}
            className="w-full py-2.5 px-4 text-sm font-medium ui-accent-btn rounded-lg disabled:opacity-60"
          >
            {authBusy ? 'Creazione cassaforte...' : 'Crea cassaforte cifrata'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Status / Unlock Banner */}
      {!status.unlocked ? (
        <section className="ui-surface border rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-10 h-10 rounded-lg ui-surface-muted border ui-border flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5 ui-accent-text" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold ui-ink">Cassaforte bloccata</h2>
              <p className="text-xs ui-subtle mt-0.5 leading-relaxed">
                Puoi consultare l’elenco dei dispositivi collegati agli impianti, ma per vedere, copiare o modificare password, PIN, note segrete e QR Wi-Fi inserisci la Master Password.
              </p>
            </div>
          </div>

          <form onSubmit={handleUnlock} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
            <div className="relative">
              <input
                type={unlockShowPass ? 'text' : 'password'}
                required
                autoComplete="off"
                value={unlockPass}
                onChange={(e) => {
                  setUnlockPass(e.target.value);
                  if (authError) setAuthError(null);
                }}
                placeholder="Master Password..."
                className="w-full sm:w-64 pl-3.5 pr-9 py-2 text-sm border ui-border rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30"
              />
              <button
                type="button"
                onClick={() => setUnlockShowPass((v) => !v)}
                aria-label={unlockShowPass ? 'Nascondi' : 'Mostra'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 ui-subtle hover:ui-ink"
              >
                {unlockShowPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="submit"
              disabled={authBusy}
              className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-60"
            >
              {authBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <LockOpen className="w-4 h-4" />}
              Sblocca
            </button>
          </form>
        </section>
      ) : (
        <section className="ui-surface border border-emerald-500/35 bg-emerald-500/5 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <LockOpen className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold ui-ink">
                Cassaforte sbloccata
                {status.expiresAt && (
                  <span className="ml-2 text-xs font-mono font-normal ui-subtle">
                    · blocco automatico tra {formatRemaining(status.expiresAt, nowMs)}
                  </span>
                )}
              </p>
              <p className="text-xs ui-subtle">
                Le password restano mascherate e si nascondono automaticamente 30 secondi dopo la visualizzazione.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setChangePwError(null);
                setChangePwForm({ current: '', next: '', confirm: '' });
                setChangePwOpen(true);
              }}
              className="px-3 py-1.5 text-xs font-medium ui-muted hover:ui-ink ui-surface border ui-border rounded-md inline-flex items-center gap-1.5"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Cambia Master Password
            </button>
            <button
              type="button"
              onClick={handleLock}
              className="px-3 py-1.5 text-xs font-medium ui-ink ui-surface border ui-border hover:opacity-90 rounded-md inline-flex items-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5" />
              Blocca ora
            </button>
            <button
              type="button"
              onClick={() => openNewEntryModal()}
              className="px-3.5 py-1.5 text-xs font-medium ui-accent-btn rounded-md inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Nuovo accesso
            </button>
          </div>
        </section>
      )}

      {authError && !status.unlocked && (
        <div role="alert" className="px-4 py-2.5 rounded-lg bg-red-500/10 border border-red-500/25 text-xs ui-danger">
          {authError}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 ui-subtle absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cerca dispositivo, IP o utente..."
              className="pl-8 pr-3 py-2 text-xs border ui-border rounded-lg bg-[var(--surface)] w-60"
            />
          </div>

          <select
            value={systemFilter}
            onChange={(e) => setSystemFilter(e.target.value)}
            className="px-3 py-2 text-xs border ui-border rounded-lg bg-[var(--surface)]"
          >
            <option value="all">Tutti gli impianti ({status.entries.length})</option>
            {(db.systems || []).map((sys) => (
              <option key={sys.id} value={sys.id}>
                {sys.name}
              </option>
            ))}
            <option value="unlinked">Non collegati a impianti</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 text-xs border ui-border rounded-lg bg-[var(--surface)]"
          >
            <option value="all">Tutte le categorie</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Entries */}
      {filteredEntries.length === 0 ? (
        <EmptyState
          icon={<KeyRound className="w-8 h-8" />}
          title={status.entries.length === 0 ? 'Nessun accesso salvato' : 'Nessun risultato'}
          description={
            status.entries.length === 0
              ? 'Salva account di router, switch, Wi-Fi, inverter, pompa di calore o domotica e collegali agli impianti di casa.'
              : 'Prova a cambiare i filtri di impianto, categoria o ricerca.'
          }
          actionLabel={status.unlocked ? 'Aggiungi primo accesso' : undefined}
          onAction={status.unlocked ? () => openNewEntryModal() : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredEntries.map((entry) => {
            const linkedSystem = entry.systemId ? systemMap.get(entry.systemId) : undefined;
            const roomName = entry.roomId ? roomMap.get(entry.roomId) : undefined;
            const revealed = revealedMap[entry.id];
            const isHighlighted = initialEntryId === entry.id;
            const hostIsUrl = entry.hostOrUrl && /^https?:\/\//i.test(entry.hostOrUrl) && isSafeHref(entry.hostOrUrl);

            return (
              <article
                key={entry.id}
                className={`ui-surface border rounded-xl p-5 space-y-3.5 ${
                  isHighlighted ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/30' : 'ui-border'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs ui-subtle">
                      {entry.category === 'Wi-Fi' ? <Wifi className="w-3.5 h-3.5 ui-accent-text" /> : <KeyRound className="w-3.5 h-3.5 ui-accent-text" />}
                      <span>{entry.category}</span>
                      {roomName && <span>· {roomName}</span>}
                    </div>
                    <h3 className="text-base font-semibold ui-ink mt-0.5 truncate">{entry.title}</h3>
                  </div>

                  {status.unlocked && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditEntryModal(entry)}
                        aria-label={`Modifica ${entry.title}`}
                        className="p-1.5 ui-subtle hover:ui-ink rounded"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(entry)}
                        aria-label={`Elimina ${entry.title}`}
                        className="p-1.5 ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/15 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Metadata */}
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  {linkedSystem && (
                    <div className="sm:col-span-2">
                      <dt className="ui-subtle">Impianto collegato</dt>
                      <dd className="mt-0.5">
                        <button
                          type="button"
                          onClick={() => onOpenSystem(linkedSystem.id)}
                          className="font-medium ui-accent-text hover:underline"
                        >
                          {linkedSystem.name} ({linkedSystem.type}) →
                        </button>
                      </dd>
                    </div>
                  )}

                  {entry.ssid && (
                    <div>
                      <dt className="ui-subtle">Rete Wi-Fi (SSID)</dt>
                      <dd className="mt-0.5 font-mono ui-ink break-all">
                        {entry.ssid}
                        {entry.wifiSecurity === 'nopass' && ' (aperta)'}
                      </dd>
                    </div>
                  )}

                  {entry.hostOrUrl && (
                    <div>
                      <dt className="ui-subtle">Indirizzo / IP</dt>
                      <dd className="mt-0.5 font-mono break-all">
                        {hostIsUrl ? (
                          <a
                            href={entry.hostOrUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ui-accent-text hover:underline inline-flex items-center gap-1"
                          >
                            {entry.hostOrUrl}
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        ) : (
                          <span className="ui-ink">{entry.hostOrUrl}</span>
                        )}
                      </dd>
                    </div>
                  )}

                  {entry.username && (
                    <div>
                      <dt className="ui-subtle">Utente / Email</dt>
                      <dd className="mt-0.5 flex items-center gap-1.5 min-w-0">
                        <span className="font-mono ui-ink truncate">{entry.username}</span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(`u-${entry.id}`, entry.username!, 'Nome utente')}
                          aria-label="Copia nome utente"
                          className="p-1 ui-subtle hover:ui-ink shrink-0"
                        >
                          {copiedKey === `u-${entry.id}` ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                        </button>
                      </dd>
                    </div>
                  )}
                </dl>

                {/* Secrets Area */}
                {(entry.hasPassword || entry.hasPin || entry.hasSecretNotes || (entry.category === 'Wi-Fi' && entry.ssid)) && (
                  <div className="pt-3 border-t ui-border space-y-2.5">
                    {revealed && (
                      <div className="rounded-lg ui-surface-muted border ui-border p-3 space-y-2 text-xs">
                        {revealed.password !== undefined && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="ui-subtle shrink-0">Password</span>
                            <div className="flex items-center gap-1.5 min-w-0">
                              <code className="font-mono ui-ink break-all select-all">{revealed.password}</code>
                              <button
                                type="button"
                                onClick={() => void handleCopy(`p-${entry.id}`, revealed.password!, 'Password')}
                                aria-label="Copia password"
                                className="p-1 ui-subtle hover:ui-ink shrink-0"
                              >
                                {copiedKey === `p-${entry.id}` ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                          </div>
                        )}
                        {revealed.pin !== undefined && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="ui-subtle shrink-0">PIN / Codice</span>
                            <div className="flex items-center gap-1.5 min-w-0">
                              <code className="font-mono ui-ink break-all select-all">{revealed.pin}</code>
                              <button
                                type="button"
                                onClick={() => void handleCopy(`pin-${entry.id}`, revealed.pin!, 'PIN')}
                                aria-label="Copia PIN"
                                className="p-1 ui-subtle hover:ui-ink shrink-0"
                              >
                                {copiedKey === `pin-${entry.id}` ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                          </div>
                        )}
                        {revealed.secretNotes && (
                          <div className="pt-1 border-t ui-border">
                            <p className="ui-subtle mb-0.5">Note segrete / codici recupero</p>
                            <p className="ui-ink whitespace-pre-line font-mono text-[11px] leading-relaxed select-all">
                              {revealed.secretNotes}
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      {(entry.hasPassword || entry.hasPin || entry.hasSecretNotes) && (
                        <button
                          type="button"
                          disabled={!status.unlocked || loadingRevealId === entry.id}
                          onClick={() => void handleToggleReveal(entry)}
                          className="px-3 py-1.5 text-xs font-medium ui-ink ui-surface-muted border ui-border hover:opacity-90 rounded-md inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          {loadingRevealId === entry.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : revealed ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                          {revealed ? 'Nascondi' : 'Mostra segreti'}
                        </button>
                      )}

                      {entry.category === 'Wi-Fi' && entry.ssid && (
                        <button
                          type="button"
                          disabled={!status.unlocked || loadingRevealId === entry.id}
                          onClick={() => void handleShowWifiQr(entry)}
                          className="px-3 py-1.5 text-xs font-medium ui-accent-text ui-accent-soft rounded-md inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          QR Wi-Fi
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Entry Modal */}
      <Modal
        open={entryModalOpen}
        onClose={() => {
          if (!savingEntry) setEntryModalOpen(false);
        }}
        title={editingEntry ? `Modifica ${editingEntry.title}` : 'Nuovo accesso dispositivo'}
        subtitle="Le password, i PIN e le note segrete vengono cifrati con la Master Password prima del salvataggio."
        width="lg"
      >
        <form onSubmit={handleSaveEntry} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Nome dispositivo / rete *</label>
              <input
                type="text"
                required
                value={entryForm.title}
                onChange={(e) => setEntryForm({ ...entryForm, title: e.target.value })}
                placeholder="es. Router FritzBox, Inverter Huawei, Wi-Fi Ospiti"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Categoria *</label>
              <select
                value={entryForm.category}
                onChange={(e) => setEntryForm({ ...entryForm, category: e.target.value as VaultAccountCategory })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Impianto collegato</label>
              <select
                value={entryForm.systemId}
                onChange={(e) => setEntryForm({ ...entryForm, systemId: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
              >
                <option value="">Nessun impianto</option>
                {(db.systems || []).map((sys) => (
                  <option key={sys.id} value={sys.id}>
                    {sys.name} ({sys.type})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Stanza (opzionale)</label>
              <select
                value={entryForm.roomId}
                onChange={(e) => setEntryForm({ ...entryForm, roomId: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
              >
                <option value="">Nessuna stanza</option>
                {db.rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {entryForm.category === 'Wi-Fi' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Nome rete (SSID)</label>
                <input
                  type="text"
                  value={entryForm.ssid}
                  onChange={(e) => setEntryForm({ ...entryForm, ssid: e.target.value })}
                  placeholder="es. CasaRossi-5G"
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Sicurezza Wi-Fi</label>
                <select
                  value={entryForm.wifiSecurity}
                  onChange={(e) =>
                    setEntryForm({ ...entryForm, wifiSecurity: e.target.value as 'WPA' | 'WEP' | 'nopass' })
                  }
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
                >
                  <option value="WPA">WPA / WPA2 / WPA3</option>
                  <option value="WEP">WEP (legacy)</option>
                  <option value="nopass">Rete aperta (senza password)</option>
                </select>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Indirizzo IP o URL portale</label>
                <input
                  type="text"
                  value={entryForm.hostOrUrl}
                  onChange={(e) => setEntryForm({ ...entryForm, hostOrUrl: e.target.value })}
                  placeholder="es. http://192.168.1.1 o https://..."
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Utente / Email</label>
                <input
                  type="text"
                  value={entryForm.username}
                  onChange={(e) => setEntryForm({ ...entryForm, username: e.target.value })}
                  placeholder="es. admin"
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t ui-border">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium ui-muted">
                  Password {editingEntry?.hasPassword ? '(lascia vuoto per mantenere)' : ''}
                </label>
                {editingEntry?.hasPassword && (
                  <label className="text-[11px] ui-danger inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={entryForm.clearPassword}
                      onChange={(e) => setEntryForm({ ...entryForm, clearPassword: e.target.checked, password: '' })}
                    />
                    Rimuovi
                  </label>
                )}
              </div>
              <input
                type="password"
                autoComplete="new-password"
                disabled={entryForm.clearPassword}
                value={entryForm.password}
                onChange={(e) => setEntryForm({ ...entryForm, password: e.target.value })}
                placeholder={editingEntry?.hasPassword ? '••••••••' : 'Password cifrata'}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono disabled:opacity-50"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium ui-muted">
                  PIN / Codice installatore {editingEntry?.hasPin ? '(opzionale)' : ''}
                </label>
                {editingEntry?.hasPin && (
                  <label className="text-[11px] ui-danger inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={entryForm.clearPin}
                      onChange={(e) => setEntryForm({ ...entryForm, clearPin: e.target.checked, pin: '' })}
                    />
                    Rimuovi
                  </label>
                )}
              </div>
              <input
                type="password"
                autoComplete="new-password"
                disabled={entryForm.clearPin}
                value={entryForm.pin}
                onChange={(e) => setEntryForm({ ...entryForm, pin: e.target.value })}
                placeholder={editingEntry?.hasPin ? '••••' : 'es. PIN centrale / codice tecnico'}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono disabled:opacity-50"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium ui-muted">
                Note segrete / codici di recupero {editingEntry?.hasSecretNotes ? '(lascia vuoto per mantenere)' : ''}
              </label>
              {editingEntry?.hasSecretNotes && (
                <label className="text-[11px] ui-danger inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={entryForm.clearSecretNotes}
                    onChange={(e) => setEntryForm({ ...entryForm, clearSecretNotes: e.target.checked, secretNotes: '' })}
                  />
                  Rimuovi
                </label>
              )}
            </div>
            <textarea
              rows={2}
              disabled={entryForm.clearSecretNotes}
              value={entryForm.secretNotes}
              onChange={(e) => setEntryForm({ ...entryForm, secretNotes: e.target.value })}
              placeholder={editingEntry?.hasSecretNotes ? 'Nota cifrata già presente...' : 'Codici 2FA di backup, seriali privati, domande di sicurezza...'}
              className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono text-xs disabled:opacity-50"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t ui-border">
            <button
              type="button"
              disabled={savingEntry}
              onClick={() => setEntryModalOpen(false)}
              className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={savingEntry}
              className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md disabled:opacity-60"
            >
              {savingEntry ? 'Salvataggio...' : 'Salva cifrato'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Change Master Password Modal */}
      <Modal
        open={changePwOpen}
        onClose={() => {
          if (!changePwBusy) setChangePwOpen(false);
        }}
        title="Cambia Master Password"
        subtitle="Tutte le password e note nella cassaforte verranno ricifrate automaticamente con la nuova chiave."
        width="md"
      >
        <form onSubmit={handleChangeMasterPassword} className="space-y-4">
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Master Password attuale *</label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={changePwForm.current}
              onChange={(e) => setChangePwForm({ ...changePwForm, current: e.target.value })}
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Nuova Master Password * (min 10 caratteri)</label>
            <input
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              value={changePwForm.next}
              onChange={(e) => setChangePwForm({ ...changePwForm, next: e.target.value })}
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Conferma nuova Master Password *</label>
            <input
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              value={changePwForm.confirm}
              onChange={(e) => setChangePwForm({ ...changePwForm, confirm: e.target.value })}
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>
          {changePwError && (
            <div role="alert" className="px-3 py-2 rounded-md bg-red-500/10 border border-red-500/25 text-xs ui-danger">
              {changePwError}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t ui-border">
            <button
              type="button"
              disabled={changePwBusy}
              onClick={() => setChangePwOpen(false)}
              className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={changePwBusy}
              className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md disabled:opacity-60"
            >
              {changePwBusy ? 'Ricifratura...' : 'Aggiorna Master Password'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Wi-Fi QR Code Modal */}
      <Modal
        open={Boolean(qrState)}
        onClose={() => setQrState(null)}
        title={qrState ? `QR Wi-Fi — ${qrState.title}` : 'QR Wi-Fi'}
        subtitle={qrState ? `Scansiona con la fotocamera del telefono per connetterti a “${qrState.ssid}”.` : undefined}
        width="md"
      >
        {qrState && (
          <div className="flex flex-col items-center gap-4 py-2">
            <div className="p-3 bg-white rounded-xl border border-[#E4DED4]">
              <img src={qrState.dataUrl} alt={`QR Wi-Fi ${qrState.ssid}`} className="w-60 h-60 block" />
            </div>
            <p className="text-xs ui-subtle text-center">
              Generato interamente in locale nel browser: la password Wi-Fi non viene inviata a nessun servizio esterno.
            </p>
          </div>
        )}
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        title="Elimina accesso"
        subtitle={deleteTarget ? `Stai per eliminare “${deleteTarget.title}”.` : undefined}
        width="md"
      >
        <div className="space-y-4">
          <p className="text-sm ui-muted">
            Le credenziali cifrate associate a questa voce verranno rimosse definitivamente dalla cassaforte. L’impianto collegato non verrà modificato.
          </p>
          <div className="flex justify-end gap-2 pt-2 border-t ui-border">
            <button
              type="button"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
              className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
            >
              Annulla
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
              className="px-4 py-2 text-sm font-medium bg-[#9E2A2B] hover:bg-[#822223] text-white rounded-md disabled:opacity-60"
            >
              {deleting ? 'Eliminazione...' : 'Elimina'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
