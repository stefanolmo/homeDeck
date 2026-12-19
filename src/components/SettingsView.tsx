import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  ImagePlus,
  KeyRound,
  Moon,
  Pencil,
  Plus,
  RotateCcw,
  Shield,
  Sliders,
  Sun,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { DimoraDatabase, HouseSettings, UserPublic, UserRole } from '../types';
import { api, setAuthToken } from '../lib/api';
import { isSafeHref } from '../lib/format';
import { Modal } from './ui/Modal';
import { NotificationsPanel } from './NotificationsPanel';

const DEFAULT_HERO_IMAGE = '/src/assets/images/home_overview_hero_1797682976038.jpg';

function fullName(u: { name: string; lastName?: string }): string {
  return [u.name, u.lastName].filter(Boolean).join(' ').trim();
}

function userInitials(u: { name: string; lastName?: string }): string {
  const first = u.name?.trim().slice(0, 1) || '';
  const last = u.lastName?.trim().slice(0, 1) || '';
  return (first + last).toUpperCase() || '?';
}

interface SettingsViewProps {
  db: DimoraDatabase;
  users: UserPublic[];
  currentUser: UserPublic;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onUserUpdated: (user: UserPublic) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

export function SettingsView({
  db,
  users,
  currentUser,
  theme,
  onToggleTheme,
  onUserUpdated,
  onRefresh,
  onToast,
}: SettingsViewProps) {
  const isAdmin = currentUser.role === 'admin';
  const [tab, setTab] = useState<'general' | 'notifications' | 'users' | 'account'>('general');

  // General settings form
  const [form, setForm] = useState<HouseSettings>({
    ...db.settings,
    ownerIds: db.settings.ownerIds || [],
  });
  const [saving, setSaving] = useState(false);
  const [uploadingHero, setUploadingHero] = useState(false);
  const heroInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setForm({
      ...db.settings,
      ownerIds: db.settings.ownerIds || [],
    });
  }, [db.settings]);

  // User management modal state
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserPublic | null>(null);
  const [savingUser, setSavingUser] = useState(false);
  const [userForm, setUserForm] = useState<{
    name: string;
    lastName: string;
    email: string;
    role: UserRole;
    password: string;
  }>({
    name: '',
    lastName: '',
    email: '',
    role: 'member',
    password: '',
  });

  // Self-account state
  const [myName, setMyName] = useState(currentUser.name);
  const [myLastName, setMyLastName] = useState(currentUser.lastName || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [pwdForm, setPwdForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [savingPwd, setSavingPwd] = useState(false);

  useEffect(() => {
    setMyName(currentUser.name);
    setMyLastName(currentUser.lastName || '');
  }, [currentUser.name, currentUser.lastName]);

  const currentHeroUrl =
    db.settings.heroImageUrl && isSafeHref(db.settings.heroImageUrl)
      ? db.settings.heroImageUrl
      : DEFAULT_HERO_IMAGE;
  const isCustomHero = Boolean(db.settings.heroImageUrl);

  const selectedOwnerIds = form.ownerIds || [];
  const selectedOwners = selectedOwnerIds
    .map((id) => users.find((u) => u.id === id))
    .filter((u): u is UserPublic => Boolean(u));
  const availableOwners = users.filter((u) => !selectedOwnerIds.includes(u.id));
  const adminCount = users.filter((u) => u.role === 'admin').length;

  const addOwner = (userId: string) => {
    if (!isAdmin || !userId) return;
    setForm((prev) => {
      const current = prev.ownerIds || [];
      if (current.includes(userId)) return prev;
      return { ...prev, ownerIds: [...current, userId] };
    });
  };

  const removeOwner = (userId: string) => {
    if (!isAdmin) return;
    setForm((prev) => ({
      ...prev,
      ownerIds: (prev.ownerIds || []).filter((id) => id !== userId),
    }));
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    try {
      const ownerNames = (form.ownerIds || [])
        .map((id) => {
          const found = users.find((u) => u.id === id);
          return found ? fullName(found) : '';
        })
        .filter(Boolean)
        .join(', ');
      await api.updateSettings({
        ...form,
        ownerName: ownerNames,
        warningDaysAhead: Math.max(7, Math.min(365, Number(form.warningDaysAhead || 45))),
      });
      await onRefresh();
      onToast('Impostazioni salvate');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio', 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadHero = async (file?: File) => {
    if (!file || !isAdmin) return;
    setUploadingHero(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      await api.uploadHeroImage(fd);
      await onRefresh();
      onToast('Immagine della casa aggiornata');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore caricamento immagine', 'err');
    } finally {
      setUploadingHero(false);
    }
  };

  const handleResetHero = async () => {
    if (!isAdmin) return;
    setUploadingHero(true);
    try {
      await api.resetHeroImage();
      await onRefresh();
      onToast('Immagine predefinita ripristinata');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore ripristino immagine', 'err');
    } finally {
      setUploadingHero(false);
    }
  };

  const openNewUserModal = () => {
    setEditingUser(null);
    setUserForm({ name: '', lastName: '', email: '', role: 'member', password: '' });
    setUserModalOpen(true);
  };

  const openEditUserModal = (u: UserPublic) => {
    setEditingUser(u);
    setUserForm({
      name: u.name,
      lastName: u.lastName || '',
      email: u.email,
      role: u.role,
      password: '',
    });
    setUserModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUser(true);
    try {
      if (editingUser) {
        const res = await api.updateUser(editingUser.id, {
          name: userForm.name.trim(),
          lastName: userForm.lastName.trim(),
          email: userForm.email.trim(),
          role: userForm.role,
          password: userForm.password.trim() ? userForm.password : undefined,
        });
        if (editingUser.id === currentUser.id) onUserUpdated(res.user);
        onToast('Utente aggiornato');
      } else {
        await api.createUser({
          name: userForm.name.trim(),
          lastName: userForm.lastName.trim() || undefined,
          email: userForm.email.trim(),
          role: userForm.role,
          password: userForm.password,
        });
        onToast('Nuovo utente creato');
      }
      await onRefresh();
      setUserModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio utente', 'err');
    } finally {
      setSavingUser(false);
    }
  };

  const handleDeleteUser = async (u: UserPublic) => {
    try {
      await api.deleteUser(u.id);
      await onRefresh();
      onToast(`Utente "${fullName(u)}" eliminato`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione utente', 'err');
    }
  };

  const handleSaveMyProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await api.updateMyProfile({
        name: myName.trim(),
        lastName: myLastName.trim(),
      });
      onUserUpdated(res.user);
      await onRefresh();
      onToast('Profilo personale aggiornato');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore aggiornamento profilo', 'err');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangeMyPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwdForm.newPassword.length < 8) {
      onToast('La nuova password deve avere almeno 8 caratteri', 'err');
      return;
    }
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      onToast('Le nuove password non coincidono', 'err');
      return;
    }
    setSavingPwd(true);
    try {
      const res = await api.changeMyPassword({
        currentPassword: pwdForm.currentPassword,
        newPassword: pwdForm.newPassword,
      });
      if (res.token) setAuthToken(res.token);
      setPwdForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      onToast('Password aggiornata (altri dispositivi disconnessi)');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore cambio password', 'err');
    } finally {
      setSavingPwd(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Settings Section Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b ui-border pb-3">
        <button
          type="button"
          onClick={() => setTab('general')}
          className={`px-3.5 py-2 text-sm font-medium rounded-md inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            tab === 'general' ? 'ui-accent-btn' : 'ui-muted hover:text-[var(--ink)] hover:ui-surface-muted'
          }`}
        >
          <Sliders className="w-4 h-4 shrink-0" />
          <span>Generale</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('users')}
          className={`px-3.5 py-2 text-sm font-medium rounded-md inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            tab === 'users' ? 'ui-accent-btn' : 'ui-muted hover:text-[var(--ink)] hover:ui-surface-muted'
          }`}
        >
          <Users className="w-4 h-4 shrink-0" />
          <span>Utenti e accessi</span>
          <span className={`font-mono text-xs tabular-nums ${tab === 'users' ? 'text-white/70' : 'ui-subtle'}`}>
            {users.length}
          </span>
        </button>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setTab('notifications')}
            className={`px-3.5 py-2 text-sm font-medium rounded-md inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
              tab === 'notifications' ? 'ui-accent-btn' : 'ui-muted hover:text-[var(--ink)] hover:ui-surface-muted'
            }`}
          >
            <Bell className="w-4 h-4 shrink-0" />
            <span>Notifiche</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setTab('account')}
          className={`px-3.5 py-2 text-sm font-medium rounded-md inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            tab === 'account' ? 'ui-accent-btn' : 'ui-muted hover:text-[var(--ink)] hover:ui-surface-muted'
          }`}
        >
          <KeyRound className="w-4 h-4 shrink-0" />
          <span>Il mio account</span>
        </button>
      </div>

      {/* NOTIFICATIONS TAB (Admin only) */}
      {tab === 'notifications' && isAdmin && (
        <NotificationsPanel users={users} currentUser={currentUser} onToast={onToast} />
      )}

      {/* GENERAL TAB */}
      {tab === 'general' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Immagine copertina casa (Panoramica) */}
          <section className="xl:col-span-7 ui-surface border rounded-xl overflow-hidden flex flex-col">
            <div className="px-6 py-4 border-b ui-border flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-medium ui-ink">Immagine casa in Panoramica</h2>
                <p className="text-xs ui-subtle mt-0.5">
                  Personalizza la foto principale mostrata nella pagina Panoramica (JPG, PNG, WebP o GIF, max 15 MB).
                </p>
              </div>
              {isAdmin && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={heroInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const picked = e.target.files?.[0];
                      if (picked) handleUploadHero(picked);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingHero}
                    onClick={() => heroInputRef.current?.click()}
                    className="px-4 py-2 text-xs font-medium ui-accent-btn rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    {uploadingHero ? 'Caricamento...' : 'Carica nuova immagine'}
                  </button>
                  {isCustomHero && (
                    <button
                      type="button"
                      disabled={uploadingHero}
                      onClick={handleResetHero}
                      className="px-3.5 py-2 text-xs font-medium ui-muted border ui-border ui-row-hover rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Ripristina predefinita
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="p-6">
              <div className="relative rounded-xl overflow-hidden border ui-border ui-surface-muted aspect-[16/9] xl:aspect-[16/10] 2xl:aspect-[16/9] max-h-[540px] w-full">
                <img
                  src={currentHeroUrl}
                  alt={`Copertina ${db.settings.houseName}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#1A1612]/70 to-transparent flex items-end px-5 pb-3">
                  <p className="text-xs text-[#FAF6F0]">
                    {isCustomHero ? 'Immagine personalizzata salvata in /data/uploads' : 'Immagine architettonica predefinita'}
                  </p>
                </div>
              </div>
            </div>
          </section>

          <div className="xl:col-span-5 space-y-6">
            {/* Profilo abitazione */}
            <form onSubmit={handleSaveSettings} className="ui-surface border rounded-xl p-6 space-y-5">
              <div>
                <h2 className="text-lg font-medium ui-ink">Profilo abitazione</h2>
                <p className="text-xs ui-subtle mt-0.5">
                  {isAdmin
                    ? 'Nome, indirizzo, intestatari, preavviso scadenze e valuta principale.'
                    : 'Solo gli amministratori possono modificare il profilo abitazione.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium ui-muted mb-1">Nome abitazione *</label>
                  <input
                    type="text"
                    required
                    disabled={!isAdmin}
                    value={form.houseName}
                    onChange={(e) => setForm({ ...form, houseName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border rounded-lg disabled:opacity-60"
                  />
                </div>

                {/* Multi-owner selector (compact, without displaying the full users list) */}
                <div className="sm:col-span-2 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-medium ui-muted">
                      Intestatari ({selectedOwners.length})
                    </label>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setTab('users')}
                        className="text-xs font-medium ui-accent-text hover:underline"
                      >
                        Gestisci utenti →
                      </button>
                    )}
                  </div>

                  {selectedOwners.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {selectedOwners.map((u) => (
                        <div
                          key={u.id}
                          className="inline-flex items-center gap-2 pl-2 pr-1.5 py-1.5 rounded-md border ui-border ui-surface-muted text-sm ui-ink max-w-full"
                        >
                          <span className="w-5 h-5 rounded ui-accent-soft text-[11px] font-semibold flex items-center justify-center shrink-0">
                            {userInitials(u)}
                          </span>
                          <span className="truncate font-medium">{fullName(u)}</span>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => removeOwner(u.id)}
                              aria-label={`Rimuovi ${fullName(u)} dagli intestatari`}
                              title="Rimuovi"
                              className="p-0.5 rounded ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/15 transition-colors shrink-0"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs ui-subtle px-3 py-2 border border-dashed ui-border rounded-lg">
                      Nessun intestatario selezionato.
                    </p>
                  )}

                  {isAdmin && availableOwners.length > 0 && (
                    <select
                      aria-label="Aggiungi intestatario"
                      value=""
                      onChange={(e) => {
                        if (e.target.value) addOwner(e.target.value);
                      }}
                      className="w-full px-3 py-2 text-sm border ui-border rounded-lg bg-[var(--surface)] ui-muted focus:text-[var(--ink)]"
                    >
                      <option value="">+ Aggiungi intestatario...</option>
                      {availableOwners.map((u) => (
                        <option key={u.id} value={u.id}>
                          {fullName(u)} ({u.email})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium ui-muted mb-1">Indirizzo</label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full px-3 py-2 text-sm border rounded-lg disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium ui-muted mb-1">Preavviso garanzie (gg)</label>
                  <input
                    type="number"
                    min="7"
                    max="365"
                    disabled={!isAdmin}
                    value={form.warningDaysAhead}
                    onChange={(e) => setForm({ ...form, warningDaysAhead: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border rounded-lg font-mono disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium ui-muted mb-1">Valuta</label>
                  <select
                    disabled={!isAdmin}
                    value={form.currency}
                    onChange={(e) => setForm({ ...form, currency: e.target.value })}
                    className="w-full px-3 py-2 text-sm border rounded-lg disabled:opacity-60"
                  >
                    <option value="EUR">EUR (€)</option>
                    <option value="CHF">CHF</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </div>
              </div>

              {isAdmin && (
                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg disabled:opacity-60"
                  >
                    {saving ? 'Salvataggio...' : 'Salva profilo'}
                  </button>
                </div>
              )}
            </form>

            {/* Aspetto */}
            <section className="ui-surface border rounded-xl p-6 space-y-4">
              <div>
                <h2 className="text-lg font-medium ui-ink">Aspetto</h2>
                <p className="text-xs ui-subtle mt-0.5">
                  Scegli il tema dell’interfaccia. La preferenza resta salvata su questo dispositivo.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (theme !== 'light') onToggleTheme();
                  }}
                  className={`px-4 py-3 text-sm font-medium rounded-lg border inline-flex items-center justify-center gap-2 transition-colors ${
                    theme === 'light'
                      ? 'ui-accent-soft border-[var(--accent)]/40 font-semibold'
                      : 'ui-surface-muted ui-muted hover:text-[var(--ink)]'
                  }`}
                >
                  <Sun className="w-4 h-4" />
                  Chiaro
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (theme !== 'dark') onToggleTheme();
                  }}
                  className={`px-4 py-3 text-sm font-medium rounded-lg border inline-flex items-center justify-center gap-2 transition-colors ${
                    theme === 'dark'
                      ? 'ui-accent-soft border-[var(--accent)]/40 font-semibold'
                      : 'ui-surface-muted ui-muted hover:text-[var(--ink)]'
                  }`}
                >
                  <Moon className="w-4 h-4" />
                  Scuro
                </button>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* USERS TAB */}
      {tab === 'users' && (
        <section className="ui-surface border rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b ui-border flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-medium ui-ink">Utenti e accessi</h2>
              <p className="text-xs ui-subtle mt-0.5">
                {isAdmin
                  ? 'Crea gli account per familiari o coinquilini e assegnali come intestatari in Profilo abitazione.'
                  : 'Elenco degli utenti registrati in questa casa. Solo gli amministratori possono aggiungerne o modificarli.'}
              </p>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={openNewUserModal}
                className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Nuovo utente
              </button>
            )}
          </div>

          <div className="divide-y ui-divider">
            {users.map((u) => {
              const isOwner = (db.settings.ownerIds || []).includes(u.id);
              const isSelf = u.id === currentUser.id;
              const isLastAdmin = u.role === 'admin' && adminCount <= 1;

              return (
                <div key={u.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full ui-accent-soft flex items-center justify-center font-semibold text-sm shrink-0">
                      {userInitials(u)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold ui-ink flex flex-wrap items-center gap-2">
                        <span className="truncate">{fullName(u)}</span>
                        {isSelf && <span className="text-xs font-normal ui-subtle">(tu)</span>}
                      </p>
                      <p className="text-xs ui-subtle truncate">{u.email}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <div className="text-right text-xs">
                      <p className="font-medium ui-muted inline-flex items-center gap-1">
                        {u.role === 'admin' ? (
                          <>
                            <Shield className="w-3.5 h-3.5 ui-accent-text" />
                            Amministratore
                          </>
                        ) : (
                          'Membro'
                        )}
                      </p>
                      {isOwner && (
                        <p className="ui-accent-text inline-flex items-center gap-1 ml-3">
                          <UserCheck className="w-3.5 h-3.5" />
                          Intestatario
                        </p>
                      )}
                    </div>

                    {isAdmin && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditUserModal(u)}
                          aria-label={`Modifica ${fullName(u)}`}
                          className="p-1.5 ui-subtle hover:text-[var(--ink)] ui-row-hover rounded-md"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isSelf || isLastAdmin}
                          title={
                            isSelf
                              ? 'Non puoi eliminare il tuo account'
                              : isLastAdmin
                                ? 'Deve rimanere almeno un amministratore'
                                : `Elimina ${fullName(u)}`
                          }
                          onClick={() => handleDeleteUser(u)}
                          aria-label={`Elimina ${fullName(u)}`}
                          className="p-1.5 ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/15 rounded-md disabled:opacity-30 disabled:pointer-events-none"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* MY ACCOUNT TAB */}
      {tab === 'account' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <form onSubmit={handleSaveMyProfile} className="ui-surface border rounded-xl p-6 space-y-4">
            <div>
              <h2 className="text-lg font-medium ui-ink">Profilo personale</h2>
              <p className="text-xs ui-subtle mt-0.5">{currentUser.email}</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Nome *</label>
                <input
                  type="text"
                  required
                  autoComplete="given-name"
                  value={myName}
                  onChange={(e) => setMyName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Cognome</label>
                <input
                  type="text"
                  autoComplete="family-name"
                  value={myLastName}
                  onChange={(e) => setMyLastName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingProfile}
                className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg disabled:opacity-60"
              >
                {savingProfile ? 'Salvataggio...' : 'Salva profilo'}
              </button>
            </div>
          </form>

          <form onSubmit={handleChangeMyPassword} className="ui-surface border rounded-xl p-6 space-y-4">
            <div>
              <h2 className="text-lg font-medium ui-ink">Cambia password</h2>
              <p className="text-xs ui-subtle mt-0.5">
                Almeno 8 caratteri. Gli altri dispositivi collegati verranno disconnessi.
              </p>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Password attuale *</label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={pwdForm.currentPassword}
                  onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
                  className="w-full px-3 py-2 text-sm border rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Nuova password *</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={pwdForm.newPassword}
                  onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
                  className="w-full px-3 py-2 text-sm border rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Conferma nuova password *</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={pwdForm.confirmPassword}
                  onChange={(e) => setPwdForm({ ...pwdForm, confirmPassword: e.target.value })}
                  className="w-full px-3 py-2 text-sm border rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingPwd}
                className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg disabled:opacity-60"
              >
                {savingPwd ? 'Aggiornamento...' : 'Aggiorna password'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create / Edit User Modal */}
      <Modal
        open={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        title={editingUser ? `Modifica "${fullName(editingUser)}"` : 'Nuovo utente'}
        subtitle="Le credenziali vengono cifrate con hash sicuro sul server."
        width="md"
      >
        <form onSubmit={handleSaveUser} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Nome *</label>
              <input
                type="text"
                required
                value={userForm.name}
                onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
                placeholder="es. Giulia"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Cognome</label>
              <input
                type="text"
                value={userForm.lastName}
                onChange={(e) => setUserForm({ ...userForm, lastName: e.target.value })}
                placeholder="es. Rossi"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Email *</label>
              <input
                type="email"
                required
                value={userForm.email}
                onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
                placeholder="nome@esempio.it"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Ruolo *</label>
              <select
                value={userForm.role}
                onChange={(e) => setUserForm({ ...userForm, role: e.target.value as UserRole })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
              >
                <option value="member">Membro</option>
                <option value="admin">Amministratore</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">
              {editingUser ? 'Nuova password (lascia vuoto per mantenerla)' : 'Password * (min. 8 caratteri)'}
            </label>
            <input
              type="password"
              required={!editingUser}
              minLength={editingUser ? undefined : 8}
              autoComplete="new-password"
              value={userForm.password}
              onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setUserModalOpen(false)}
              className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={savingUser}
              className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md disabled:opacity-60"
            >
              {savingUser ? 'Salvataggio...' : editingUser ? 'Salva modifiche' : 'Crea utente'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
