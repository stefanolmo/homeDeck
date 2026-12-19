import React, { useMemo, useState } from 'react';
import { Mail, Pencil, Phone, Plus, Search, Trash2, Users } from 'lucide-react';
import type { DimoraDatabase, Maintainer } from '../types';
import { api } from '../lib/api';
import { Modal } from './ui/Modal';
import { EmptyState } from './ui/EmptyState';

interface MaintainersViewProps {
  db: DimoraDatabase;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

export function MaintainersView({ db, onRefresh, onToast }: MaintainersViewProps) {
  const [search, setSearch] = useState('');
  const [specialtyFilter, setSpecialtyFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Maintainer | null>(null);

  const [form, setForm] = useState({
    companyName: '',
    contactName: '',
    specialty: '',
    phone: '',
    email: '',
    address: '',
    vatNumber: '',
    callOutNotes: '',
    notes: '',
  });

  const specialties = useMemo(
    () => Array.from(new Set(db.maintainers.map((m) => m.specialty))).sort(),
    [db.maintainers],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.maintainers
      .filter((m) => !specialtyFilter || m.specialty === specialtyFilter)
      .filter((m) => {
        if (!q) return true;
        return [m.companyName, m.contactName, m.specialty, m.phone, m.email, m.notes]
          .filter(Boolean)
          .some((s) => String(s).toLowerCase().includes(q));
      });
  }, [db.maintainers, specialtyFilter, search]);

  const openNew = () => {
    setEditing(null);
    setForm({
      companyName: '',
      contactName: '',
      specialty: '',
      phone: '',
      email: '',
      address: '',
      vatNumber: '',
      callOutNotes: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (m: Maintainer) => {
    setEditing(m);
    setForm({
      companyName: m.companyName,
      contactName: m.contactName || '',
      specialty: m.specialty,
      phone: m.phone || '',
      email: m.email || '',
      address: m.address || '',
      vatNumber: m.vatNumber || '',
      callOutNotes: m.callOutNotes || '',
      notes: m.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        companyName: form.companyName.trim(),
        contactName: form.contactName.trim() || undefined,
        specialty: form.specialty.trim(),
        phone: form.phone.trim() || undefined,
        email: form.email.trim() || undefined,
        address: form.address.trim() || undefined,
        vatNumber: form.vatNumber.trim() || undefined,
        callOutNotes: form.callOutNotes.trim() || undefined,
        notes: form.notes.trim() || undefined,
      };
      if (editing) {
        await api.updateMaintainer(editing.id, payload);
        onToast('Contatto aggiornato');
      } else {
        await api.createMaintainer(payload);
        onToast('Manutentore aggiunto alla rubrica');
      }
      await onRefresh();
      setModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio contatto', 'err');
    }
  };

  const handleDelete = async (m: Maintainer) => {
    try {
      await api.deleteMaintainer(m.id);
      await onRefresh();
      onToast(`"${m.companyName}" rimosso dalla rubrica`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione', 'err');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-1 flex-col sm:flex-row gap-3 max-w-2xl">
          <div className="relative flex-1">
            <Search className="w-4 h-4 ui-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cerca azienda, referente o specializzazione..."
              className="w-full pl-9 pr-3 py-2 text-sm ui-surface border rounded-lg focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
          <select
            value={specialtyFilter}
            onChange={(e) => setSpecialtyFilter(e.target.value)}
            className="px-3 py-2 text-sm ui-surface border rounded-lg sm:w-52"
          >
            <option value="">Tutte le categorie</option>
            {specialties.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>

        <button
          type="button"
          onClick={openNew}
          className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Nuovo manutentore
        </button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Users className="w-8 h-8" />}
          title="Rubrica vuota"
          description="Salva numeri di telefono, email e note di intervento dei tuoi tecnici di fiducia."
          actionLabel="Aggiungi manutentore"
          onAction={openNew}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
          {filtered.map((m) => {
            const assetsCount = db.assets.filter((a) => a.maintainerId === m.id).length;
            const tasksCount = db.maintenanceTasks.filter((t) => t.maintainerId === m.id).length;
            const cleanPhone = m.phone ? m.phone.replace(/[^\d+]/g, '') : '';

            return (
              <article key={m.id} className="ui-surface border rounded-xl p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium ui-accent-text">{m.specialty}</p>
                      <h3 className="mt-0.5 text-base font-semibold ui-ink truncate">{m.companyName}</h3>
                      {m.contactName && <p className="text-xs ui-subtle">Referente: {m.contactName}</p>}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(m)}
                        aria-label={`Modifica ${m.companyName}`}
                        className="p-1.5 ui-subtle hover:text-[var(--ink)] ui-row-hover rounded-md"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(m)}
                        aria-label={`Elimina ${m.companyName}`}
                        className="p-1.5 ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/15 rounded-md"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 space-y-1 text-sm ui-muted">
                    {m.phone && (
                      <a href={`tel:${cleanPhone}`} className="flex items-center gap-2 hover:text-[var(--accent-ink)] font-mono text-xs">
                        <Phone className="w-3.5 h-3.5 ui-subtle" />
                        {m.phone}
                      </a>
                    )}
                    {m.email && (
                      <a href={`mailto:${encodeURIComponent(m.email)}`} className="flex items-center gap-2 hover:text-[var(--accent-ink)] text-xs truncate">
                        <Mail className="w-3.5 h-3.5 ui-subtle shrink-0" />
                        <span className="truncate">{m.email}</span>
                      </a>
                    )}
                    {m.address && <p className="text-xs ui-subtle">{m.address}</p>}
                  </div>

                  {(m.callOutNotes || m.notes) && (
                    <p className="mt-3 text-xs ui-muted leading-relaxed">
                      {m.callOutNotes || m.notes}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t ui-border flex items-center justify-between text-xs ui-subtle tabular-nums">
                  <span>{assetsCount} impianti · {tasksCount} scadenze</span>
                  {m.vatNumber && <span className="font-mono">{m.vatNumber}</span>}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Modifica manutentore' : 'Nuovo manutentore'}
        width="lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Azienda / Tecnico *</label>
              <input
                type="text"
                required
                value={form.companyName}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Specializzazione *</label>
              <input
                type="text"
                required
                value={form.specialty}
                onChange={(e) => setForm({ ...form, specialty: e.target.value })}
                placeholder="es. Idraulico, Elettricista, Caldaista"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Referente</label>
              <input
                type="text"
                value={form.contactName}
                onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Telefono</label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Partita IVA</label>
              <input
                type="text"
                value={form.vatNumber}
                onChange={(e) => setForm({ ...form, vatNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium ui-muted mb-1">Indirizzo</label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium ui-muted mb-1">Tariffe / Reperibilità</label>
              <input
                type="text"
                value={form.callOutNotes}
                onChange={(e) => setForm({ ...form, callOutNotes: e.target.value })}
                placeholder="es. Diritto di chiamata € 50 · lun-ven 8-18"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium ui-muted mb-1">Note</label>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md">
              Annulla
            </button>
            <button type="submit" className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md">
              Salva contatto
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
