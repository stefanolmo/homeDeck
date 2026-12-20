import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Mail,
  Send,
  X,
} from 'lucide-react';
import type {
  NotificationConfigPublic,
  NotificationDigestSummary,
  UserPublic,
} from '../types';
import { api } from '../lib/api';

function fullName(u: { name: string; lastName?: string }): string {
  return [u.name, u.lastName].filter(Boolean).join(' ').trim();
}

function userInitials(u: { name: string; lastName?: string }): string {
  const first = u.name?.trim().slice(0, 1) || '';
  const last = u.lastName?.trim().slice(0, 1) || '';
  return (first + last).toUpperCase() || '?';
}

interface NotificationsPanelProps {
  users: UserPublic[];
  currentUser: UserPublic;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

export function NotificationsPanel({ users, currentUser, onToast }: NotificationsPanelProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [sendingNow, setSendingNow] = useState(false);
  const [showPass, setShowPass] = useState(false);

  const [config, setConfig] = useState<NotificationConfigPublic | null>(null);
  const [preview, setPreview] = useState<NotificationDigestSummary | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [dirty, setDirty] = useState(false);

  const load = async () => {
    try {
      const res = await api.getNotifications();
      setConfig(res.config);
      setPreview(res.preview);
      setDirty(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Impossibile caricare le notifiche', 'err');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading || !config) {
    return (
      <div className="ui-surface border rounded-xl p-8 text-center text-sm ui-subtle">
        Caricamento impostazioni notifiche...
      </div>
    );
  }

  const updateField = <K extends keyof NotificationConfigPublic>(
    key: K,
    value: NotificationConfigPublic[K],
  ) => {
    setConfig((prev) => (prev ? { ...prev, [key]: value } : prev));
    setDirty(true);
  };

  const selectPreset = (preset: 'gmail' | 'custom') => {
    setConfig((prev) => {
      if (!prev) return prev;
      if (preset === 'gmail') {
        return {
          ...prev,
          preset: 'gmail',
          smtpHost: 'smtp.gmail.com',
          smtpPort: 465,
          smtpSecure: true,
        };
      }
      return { ...prev, preset: 'custom' };
    });
    setDirty(true);
  };

  const selectedRecipients = config.recipientUserIds
    .map((id) => users.find((u) => u.id === id))
    .filter((u): u is UserPublic => Boolean(u));
  const availableRecipients = users.filter((u) => !config.recipientUserIds.includes(u.id));

  const addRecipient = (userId: string) => {
    if (!userId || config.recipientUserIds.includes(userId)) return;
    updateField('recipientUserIds', [...config.recipientUserIds, userId]);
  };

  const removeRecipient = (userId: string) => {
    updateField(
      'recipientUserIds',
      config.recipientUserIds.filter((id) => id !== userId),
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateNotifications({
        enabled: config.enabled,
        preset: config.preset,
        smtpHost: config.smtpHost,
        smtpPort: Number(config.smtpPort) || 465,
        smtpSecure: config.smtpSecure,
        smtpUser: config.smtpUser,
        smtpPass: passwordInput.trim() ? passwordInput : undefined,
        senderName: config.senderName,
        recipientUserIds: config.recipientUserIds,
        sendHour: Number(config.sendHour),
        includeMaintenance: config.includeMaintenance,
        maintenanceDaysAhead: Number(config.maintenanceDaysAhead) || 14,
        includeWarranties: config.includeWarranties,
        warrantyDaysAhead: Number(config.warrantyDaysAhead) || 45,
        includeVehicles: config.includeVehicles !== false,
        vehicleDaysAhead: Number(config.vehicleDaysAhead) || 30,
        includeContracts: config.includeContracts !== false,
        contractDaysAhead: Number(config.contractDaysAhead) || 30,
      });
      setConfig(res.config);
      setPreview(res.preview);
      setPasswordInput('');
      setDirty(false);
      onToast('Impostazioni notifiche salvate');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio notifiche', 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleClearPassword = async () => {
    setSaving(true);
    try {
      const res = await api.updateNotifications({ clearPassword: true });
      setConfig(res.config);
      setPreview(res.preview);
      setPasswordInput('');
      onToast('Password SMTP rimossa');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore rimozione password', 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleSendTest = async () => {
    if (dirty || passwordInput.trim()) {
      onToast('Salva prima le modifiche prima di inviare la prova', 'err');
      return;
    }
    setTesting(true);
    try {
      const res = await api.sendTestNotification();
      onToast(`Email di prova inviata a ${res.sentTo}`);
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore invio email di prova', 'err');
      await load();
    } finally {
      setTesting(false);
    }
  };

  const handleSendNow = async () => {
    if (dirty || passwordInput.trim()) {
      onToast('Salva prima le modifiche prima di inviare il riepilogo', 'err');
      return;
    }
    setSendingNow(true);
    try {
      const res = await api.sendDigestNow();
      if (res.skipped) {
        onToast(res.skipped);
      } else {
        onToast(`Riepilogo inviato (${res.totalItems} voci)`);
      }
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore invio riepilogo', 'err');
      await load();
    } finally {
      setSendingNow(false);
    }
  };

  const canSend = Boolean(config.smtpHost && config.smtpUser && config.hasPassword);

  return (
    <form onSubmit={handleSave} className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left column: Provider & Credentials */}
      <section className="xl:col-span-7 ui-surface border rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-medium ui-ink">Account email mittente</h2>
            <p className="text-xs ui-subtle mt-0.5">
              Usa il tuo account Google con una Password per le app oppure un altro server SMTP.
            </p>
          </div>
          <label className="inline-flex items-center gap-2.5 cursor-pointer select-none shrink-0">
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => updateField('enabled', e.target.checked)}
              className="w-4 h-4 accent-[var(--accent)] rounded"
            />
            <span className="text-sm font-medium ui-ink">Promemoria attivi</span>
          </label>
        </div>

        {/* Preset Switch */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => selectPreset('gmail')}
            className={`px-4 py-2.5 text-sm font-medium rounded-lg border transition-colors ${
              config.preset === 'gmail'
                ? 'ui-accent-soft border-[var(--accent)]/40 font-semibold'
                : 'ui-surface-muted ui-muted hover:text-[var(--ink)]'
            }`}
          >
            Gmail (consigliato)
          </button>
          <button
            type="button"
            onClick={() => selectPreset('custom')}
            className={`px-4 py-2.5 text-sm font-medium rounded-lg border transition-colors ${
              config.preset === 'custom'
                ? 'ui-accent-soft border-[var(--accent)]/40 font-semibold'
                : 'ui-surface-muted ui-muted hover:text-[var(--ink)]'
            }`}
          >
            Altro SMTP
          </button>
        </div>

        {config.preset === 'gmail' && (
          <div className="rounded-lg border ui-border ui-surface-muted p-4 space-y-2 text-xs ui-muted leading-relaxed">
            <p className="font-semibold ui-ink">Come ottenere la Password per le app Google:</p>
            <ol className="list-decimal list-inside space-y-1">
              <li>Attiva la Verifica in due passaggi sul tuo account Google.</li>
              <li>
                Apri{' '}
                <a
                  href="https://myaccount.google.com/apppasswords"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ui-accent-text font-medium inline-flex items-center gap-0.5 hover:underline"
                >
                  Password per le app
                  <ExternalLink className="w-3 h-3" />
                </a>{' '}
                e crea una voce chiamata “Home Deck”.
              </li>
              <li>Copia qui sotto il codice da 16 caratteri (gli spazi vengono rimossi in automatico).</li>
            </ol>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium ui-muted mb-1">
              {config.preset === 'gmail' ? 'Indirizzo Gmail mittente' : 'Email / Utente SMTP'}
            </label>
            <input
              type="text"
              autoComplete="off"
              value={config.smtpUser}
              onChange={(e) => updateField('smtpUser', e.target.value)}
              placeholder={config.preset === 'gmail' ? 'nome@gmail.com' : 'utente@esempio.it'}
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
            />
          </div>

          <div className="sm:col-span-2">
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="block text-xs font-medium ui-muted">
                {config.preset === 'gmail' ? 'Password per le app (16 caratteri)' : 'Password SMTP'}
              </label>
              {config.hasPassword && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleClearPassword}
                  className="text-xs ui-subtle hover:text-[var(--status-danger)] hover:underline"
                >
                  Rimuovi salvata
                </button>
              )}
            </div>
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                autoComplete="new-password"
                value={passwordInput}
                onChange={(e) => {
                  setPasswordInput(e.target.value);
                  setDirty(true);
                }}
                placeholder={
                  config.hasPassword
                    ? '•••••••••••••••• (salvata, lascia vuoto per mantenerla)'
                    : config.preset === 'gmail'
                      ? 'abcd efgh ijkl mnop'
                      : 'Password server SMTP'
                }
                className="w-full pl-3 pr-10 py-2 text-sm border ui-border rounded-lg font-mono"
              />
              <button
                type="button"
                onClick={() => setShowPass((p) => !p)}
                aria-label={showPass ? 'Nascondi password' : 'Mostra password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 ui-subtle hover:ui-ink"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="mt-1 text-[11px] ui-subtle">
              La password viene salvata solo sul server locale e non viene inclusa nei backup esportati.
            </p>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium ui-muted mb-1">Nome mittente</label>
            <input
              type="text"
              value={config.senderName}
              onChange={(e) => updateField('senderName', e.target.value)}
              placeholder="Home Deck"
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
            />
          </div>

          {config.preset === 'custom' && (
            <>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium ui-muted mb-1">Host SMTP</label>
                <input
                  type="text"
                  value={config.smtpHost}
                  onChange={(e) => updateField('smtpHost', e.target.value)}
                  placeholder="smtp.esempio.it"
                  className="w-full px-3 py-2 text-sm border ui-border rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Porta</label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={config.smtpPort}
                  onChange={(e) => updateField('smtpPort', Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border ui-border rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Sicurezza</label>
                <select
                  value={config.smtpSecure ? 'ssl' : 'starttls'}
                  onChange={(e) => {
                    const isSsl = e.target.value === 'ssl';
                    setConfig((prev) =>
                      prev
                        ? {
                            ...prev,
                            smtpSecure: isSsl,
                            smtpPort: isSsl && prev.smtpPort === 587 ? 465 : !isSsl && prev.smtpPort === 465 ? 587 : prev.smtpPort,
                          }
                        : prev,
                    );
                    setDirty(true);
                  }}
                  className="w-full px-3 py-2 text-sm border ui-border rounded-lg bg-[var(--surface)]"
                >
                  <option value="ssl">SSL/TLS (porta 465)</option>
                  <option value="starttls">STARTTLS (porta 587)</option>
                </select>
              </div>
            </>
          )}
        </div>

        <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t ui-border">
          <button
            type="button"
            disabled={!canSend || testing || saving}
            onClick={handleSendTest}
            title={`Invia un’email di prova a ${currentUser.email}`}
            className="px-3.5 py-2 text-xs font-medium ui-muted border ui-border ui-row-hover rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Mail className="w-3.5 h-3.5" />
            {testing ? 'Invio prova...' : `Invia prova a ${currentUser.email}`}
          </button>

          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg disabled:opacity-60"
          >
            {saving ? 'Salvataggio...' : 'Salva impostazioni'}
          </button>
        </div>
      </section>

      {/* Right column: Recipients, Schedule & Status */}
      <div className="xl:col-span-5 space-y-6">
        <section className="ui-surface border rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-lg font-medium ui-ink">Destinatari e frequenza</h2>
            <p className="text-xs ui-subtle mt-0.5">
              Un unico riepilogo giornaliero inviato solo quando ci sono scadenze da segnalare.
            </p>
          </div>

          {/* Recipients compact chip + dropdown */}
          <div className="space-y-2">
            <label className="block text-xs font-medium ui-muted">
              Destinatari ({selectedRecipients.length})
            </label>
            {selectedRecipients.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {selectedRecipients.map((u) => (
                  <div
                    key={u.id}
                    className="inline-flex items-center gap-2 pl-2 pr-1.5 py-1.5 rounded-md border ui-border ui-surface-muted text-sm ui-ink max-w-full"
                  >
                    <span className="w-5 h-5 rounded ui-accent-soft text-[11px] font-semibold flex items-center justify-center shrink-0">
                      {userInitials(u)}
                    </span>
                    <span className="truncate font-medium">{fullName(u)}</span>
                    <button
                      type="button"
                      onClick={() => removeRecipient(u.id)}
                      aria-label={`Rimuovi ${fullName(u)} dai destinatari`}
                      className="p-0.5 rounded ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/15 transition-colors shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs ui-subtle px-3 py-2 border border-dashed ui-border rounded-lg">
                Nessun destinatario selezionato.
              </p>
            )}

            {availableRecipients.length > 0 && (
              <select
                aria-label="Aggiungi destinatario"
                value=""
                onChange={(e) => {
                  if (e.target.value) addRecipient(e.target.value);
                }}
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg bg-[var(--surface)] ui-muted focus:text-[var(--ink)]"
              >
                <option value="">+ Aggiungi destinatario...</option>
                {availableRecipients.map((u) => (
                  <option key={u.id} value={u.id}>
                    {fullName(u)} ({u.email})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="space-y-3 pt-2 border-t ui-border">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Orario invio giornaliero</label>
              <select
                value={config.sendHour}
                onChange={(e) => updateField('sendHour', Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg bg-[var(--surface)] font-mono"
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {String(h).padStart(2, '0')}:00
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-sm ui-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.includeMaintenance}
                  onChange={(e) => updateField('includeMaintenance', e.target.checked)}
                  className="w-4 h-4 accent-[var(--accent)]"
                />
                Manutenzioni (anticipo gg)
              </label>
              <input
                type="number"
                min={1}
                max={180}
                disabled={!config.includeMaintenance}
                value={config.maintenanceDaysAhead}
                onChange={(e) => updateField('maintenanceDaysAhead', Number(e.target.value))}
                className="w-20 px-2.5 py-1.5 text-sm border ui-border rounded-lg font-mono text-right disabled:opacity-50"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-sm ui-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.includeWarranties}
                  onChange={(e) => updateField('includeWarranties', e.target.checked)}
                  className="w-4 h-4 accent-[var(--accent)]"
                />
                Garanzie (anticipo gg)
              </label>
              <input
                type="number"
                min={1}
                max={365}
                disabled={!config.includeWarranties}
                value={config.warrantyDaysAhead}
                onChange={(e) => updateField('warrantyDaysAhead', Number(e.target.value))}
                className="w-20 px-2.5 py-1.5 text-sm border ui-border rounded-lg font-mono text-right disabled:opacity-50"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-sm ui-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.includeVehicles !== false}
                  onChange={(e) => updateField('includeVehicles', e.target.checked)}
                  className="w-4 h-4 accent-[var(--accent)]"
                />
                Automobili (anticipo gg)
              </label>
              <input
                type="number"
                min={1}
                max={365}
                disabled={config.includeVehicles === false}
                value={config.vehicleDaysAhead ?? 30}
                onChange={(e) => updateField('vehicleDaysAhead', Number(e.target.value))}
                className="w-20 px-2.5 py-1.5 text-sm border ui-border rounded-lg font-mono text-right disabled:opacity-50"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-sm ui-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.includeContracts !== false}
                  onChange={(e) => updateField('includeContracts', e.target.checked)}
                  className="w-4 h-4 accent-[var(--accent)]"
                />
                Contratti e utenze (anticipo gg)
              </label>
              <input
                type="number"
                min={1}
                max={365}
                disabled={config.includeContracts === false}
                value={config.contractDaysAhead ?? 30}
                onChange={(e) => updateField('contractDaysAhead', Number(e.target.value))}
                className="w-20 px-2.5 py-1.5 text-sm border ui-border rounded-lg font-mono text-right disabled:opacity-50"
              />
            </div>
          </div>
        </section>

        {/* Live preview & manual send */}
        <section className="ui-surface border rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-lg font-medium ui-ink">Scadenze da segnalare oggi</h2>
            <p className="text-xs ui-subtle mt-0.5">
              Anteprima di ciò che verrebbe incluso nel prossimo riepilogo.
            </p>
          </div>

          {preview && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
              <div className="rounded-lg border ui-border ui-surface-muted p-3">
                <p className="text-lg font-semibold font-mono tabular-nums ui-danger">
                  {preview.overdueMaintenanceCount}
                </p>
                <p className="text-[11px] ui-subtle mt-0.5">Scadute</p>
              </div>
              <div className="rounded-lg border ui-border ui-surface-muted p-3">
                <p className="text-lg font-semibold font-mono tabular-nums ui-ink">
                  {preview.upcomingMaintenanceCount}
                </p>
                <p className="text-[11px] ui-subtle mt-0.5">Manutenzioni</p>
              </div>
              <div className="rounded-lg border ui-border ui-surface-muted p-3">
                <p className="text-lg font-semibold font-mono tabular-nums ui-ink">
                  {preview.expiringWarrantiesCount}
                </p>
                <p className="text-[11px] ui-subtle mt-0.5">Garanzie</p>
              </div>
              <div className="rounded-lg border ui-border ui-surface-muted p-3">
                <p className="text-lg font-semibold font-mono tabular-nums ui-ink">
                  {preview.expiringVehiclesCount ?? 0}
                </p>
                <p className="text-[11px] ui-subtle mt-0.5">Auto</p>
              </div>
              <div className="rounded-lg border ui-border ui-surface-muted p-3">
                <p className="text-lg font-semibold font-mono tabular-nums ui-ink">
                  {preview.expiringContractsCount ?? 0}
                </p>
                <p className="text-[11px] ui-subtle mt-0.5">Contratti</p>
              </div>
            </div>
          )}

          {config.lastSentAt && (
            <div
              className={`rounded-lg border p-3 text-xs flex items-start gap-2 ${
                config.lastSentStatus === 'error'
                  ? 'border-red-500/30 bg-red-500/10 ui-danger'
                  : 'ui-border ui-surface-muted ui-muted'
              }`}
            >
              {config.lastSentStatus === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 ui-accent-text" />
              )}
              <div className="min-w-0">
                <p className="font-medium ui-ink">
                  Ultimo invio: {new Date(config.lastSentAt).toLocaleString('it-IT')}
                </p>
                {config.lastSentMessage && (
                  <p className="mt-0.5 break-words">{config.lastSentMessage}</p>
                )}
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={!canSend || selectedRecipients.length === 0 || sendingNow || saving}
            onClick={handleSendNow}
            className="w-full px-4 py-2 text-sm font-medium ui-muted border ui-border ui-row-hover rounded-lg inline-flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            {sendingNow ? 'Invio riepilogo...' : 'Invia riepilogo ora'}
          </button>
        </section>
      </div>
    </form>
  );
}
