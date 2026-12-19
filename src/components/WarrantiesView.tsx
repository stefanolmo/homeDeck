import React, { useMemo, useState } from 'react';
import { FileText, Pencil, Plus, Search, ShieldCheck, Trash2 } from 'lucide-react';
import type { AssetCategory, AssetWarranty, DimoraDatabase } from '../types';
import { api } from '../lib/api';
import { formatCurrency, formatDateIT, getWarrantyInfo, isSafeHref, todayISO } from '../lib/format';
import { Modal } from './ui/Modal';
import { EmptyState } from './ui/EmptyState';

interface WarrantiesViewProps {
  db: DimoraDatabase;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

const CATEGORIES: AssetCategory[] = [
  'Elettrodomestico',
  'Impianto',
  'Climatizzazione',
  'Elettronica',
  'Laboratorio',
  'Esterno',
];

export function WarrantiesView({ db, onRefresh, onToast }: WarrantiesViewProps) {
  const [statusFilter, setStatusFilter] = useState<'tutte' | 'attiva' | 'scadenza' | 'scaduta'>('tutte');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AssetWarranty | null>(null);

  const [form, setForm] = useState({
    name: '',
    category: 'Elettrodomestico' as AssetCategory,
    brand: '',
    model: '',
    serialNumber: '',
    roomId: '',
    purchaseDate: todayISO(),
    warrantyMonths: '24',
    purchasePriceEur: '',
    vendor: '',
    maintainerId: '',
    documentIds: [] as string[],
    notes: '',
  });

  const roomMap = useMemo(() => new Map(db.rooms.map((r) => [r.id, r.name])), [db.rooms]);
  const maintainerMap = useMemo(() => new Map(db.maintainers.map((m) => [m.id, m.companyName])), [db.maintainers]);
  const docMap = useMemo(() => new Map(db.documents.map((d) => [d.id, d])), [db.documents]);

  const enriched = useMemo(
    () =>
      db.assets.map((asset) => ({
        asset,
        info: getWarrantyInfo(asset, db.settings.warningDaysAhead),
      })),
    [db.assets, db.settings.warningDaysAhead],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enriched
      .filter(({ info }) => statusFilter === 'tutte' || info.status === statusFilter)
      .filter(({ asset }) => {
        if (!q) return true;
        return [asset.name, asset.brand, asset.model, asset.serialNumber, asset.vendor, asset.category]
          .filter(Boolean)
          .some((s) => String(s).toLowerCase().includes(q));
      })
      .sort((a, b) => a.info.daysLeft - b.info.daysLeft);
  }, [enriched, statusFilter, search]);

  const openNew = () => {
    setEditing(null);
    setForm({
      name: '',
      category: 'Elettrodomestico',
      brand: '',
      model: '',
      serialNumber: '',
      roomId: '',
      purchaseDate: todayISO(),
      warrantyMonths: '24',
      purchasePriceEur: '',
      vendor: '',
      maintainerId: '',
      documentIds: [],
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (asset: AssetWarranty) => {
    setEditing(asset);
    setForm({
      name: asset.name,
      category: asset.category,
      brand: asset.brand,
      model: asset.model,
      serialNumber: asset.serialNumber || '',
      roomId: asset.roomId || '',
      purchaseDate: asset.purchaseDate,
      warrantyMonths: String(asset.warrantyMonths),
      purchasePriceEur: asset.purchasePriceEur !== undefined ? String(asset.purchasePriceEur) : '',
      vendor: asset.vendor || '',
      maintainerId: asset.maintainerId || '',
      documentIds: asset.documentIds || [],
      notes: asset.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name: form.name.trim(),
        category: form.category,
        brand: form.brand.trim(),
        model: form.model.trim(),
        serialNumber: form.serialNumber.trim() || undefined,
        roomId: form.roomId || undefined,
        purchaseDate: form.purchaseDate,
        warrantyMonths: Math.max(0, Number(form.warrantyMonths || 0)),
        purchasePriceEur: form.purchasePriceEur !== '' ? Number(form.purchasePriceEur) : undefined,
        vendor: form.vendor.trim() || undefined,
        maintainerId: form.maintainerId || undefined,
        documentIds: form.documentIds,
        notes: form.notes.trim() || undefined,
      };
      if (editing) {
        await api.updateAsset(editing.id, payload);
        onToast('Garanzia aggiornata');
      } else {
        await api.createAsset(payload);
        onToast('Impianto / elettrodomestico registrato');
      }
      await onRefresh();
      setModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio', 'err');
    }
  };

  const handleDelete = async (asset: AssetWarranty) => {
    try {
      await api.deleteAsset(asset.id);
      await onRefresh();
      onToast(`"${asset.name}" rimosso`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione', 'err');
    }
  };

  const counts = {
    tutte: enriched.length,
    attiva: enriched.filter((e) => e.info.status === 'attiva').length,
    scadenza: enriched.filter((e) => e.info.status === 'scadenza').length,
    scaduta: enriched.filter((e) => e.info.status === 'scaduta').length,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {(
            [
              ['tutte', `Tutte (${counts.tutte})`],
              ['attiva', `Attive (${counts.attiva})`],
              ['scadenza', `In scadenza (${counts.scadenza})`],
              ['scaduta', `Scadute (${counts.scaduta})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setStatusFilter(id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                statusFilter === id ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={openNew}
          className="px-4 py-2 text-sm font-medium text-white bg-[#1E4D6B] hover:bg-[#163B52] rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Nuovo apparato
        </button>
      </div>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cerca marca, modello, seriale o venditore..."
          className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#E2E6EC] rounded-md focus:outline-none focus:border-[#1E4D6B]"
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="w-8 h-8" />}
          title="Nessuna garanzia trovata"
          description="Registra caldaia, climatizzatori ed elettrodomestici per monitorare scadenze, seriali e manuali."
          actionLabel="Aggiungi apparato"
          onAction={openNew}
        />
      ) : (
        <div className="bg-white border border-[#E2E6EC] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E6EC] bg-slate-50/70">
                  <th className="py-3 px-4 text-xs font-semibold text-[#475569]">Impianto / Apparato</th>
                  <th className="py-3 px-4 text-xs font-semibold text-[#475569] whitespace-nowrap">Stanza</th>
                  <th className="py-3 px-4 text-xs font-semibold text-[#475569] whitespace-nowrap">Seriale</th>
                  <th className="py-3 px-4 text-xs font-semibold text-[#475569] whitespace-nowrap">Acquisto</th>
                  <th className="py-3 px-4 text-xs font-semibold text-[#475569] whitespace-nowrap">Scadenza</th>
                  <th className="py-3 px-4 text-xs font-semibold text-[#475569] whitespace-nowrap">Stato</th>
                  <th className="py-3 px-4 text-xs font-semibold text-[#475569] text-right whitespace-nowrap">Azioni</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {filtered.map(({ asset, info }) => (
                  <tr key={asset.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-4 min-w-[240px]">
                      <p className="text-sm font-medium text-[#0F172A]">{asset.name}</p>
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        {asset.brand} {asset.model} · {asset.category}
                        {asset.purchasePriceEur !== undefined ? ` · ${formatCurrency(asset.purchasePriceEur, db.settings.currency)}` : ''}
                      </p>
                      {(asset.maintainerId || (asset.documentIds && asset.documentIds.length > 0)) && (
                        <div className="mt-1 text-xs text-[#64748B] flex flex-wrap items-center gap-2">
                          {asset.maintainerId && (
                            <span>Assistenza: {maintainerMap.get(asset.maintainerId) || '—'}</span>
                          )}
                          {asset.documentIds?.map((docId) => {
                            const doc = docMap.get(docId);
                            if (!doc || !isSafeHref(doc.url)) return null;
                            return (
                              <a
                                key={doc.id}
                                href={doc.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#1E4D6B] hover:underline"
                              >
                                <FileText className="w-3 h-3" />
                                {doc.title}
                              </a>
                            );
                          })}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-sm text-[#64748B] whitespace-nowrap">
                      {asset.roomId ? roomMap.get(asset.roomId) || '—' : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-mono text-[#475569] whitespace-nowrap">
                      {asset.serialNumber || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-sm text-[#475569] whitespace-nowrap tabular-nums">
                      {formatDateIT(asset.purchaseDate)}
                    </td>
                    <td className="py-3.5 px-4 text-sm text-[#0F172A] whitespace-nowrap tabular-nums">
                      {formatDateIT(info.expiryDate)}
                      <span className="block text-xs text-[#64748B]">{asset.warrantyMonths} mesi</span>
                    </td>
                    <td className="py-3.5 px-4 text-xs font-semibold whitespace-nowrap tabular-nums">
                      <span
                        className={
                          info.status === 'scaduta'
                            ? 'text-[#B91C1C]'
                            : info.status === 'scadenza'
                              ? 'text-[#B45309]'
                              : 'text-[#15803D]'
                        }
                      >
                        {info.label}
                        {info.status !== 'scaduta' ? ` · ${info.daysLeft} gg` : ''}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(asset)}
                          aria-label={`Modifica ${asset.name}`}
                          className="p-1.5 text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100 rounded-md"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(asset)}
                          aria-label={`Elimina ${asset.name}`}
                          className="p-1.5 text-[#64748B] hover:text-[#B91C1C] hover:bg-red-50 rounded-md"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Modifica ${editing.name}` : 'Nuovo impianto o elettrodomestico'}
        width="lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-7">
              <label className="block text-xs font-medium text-[#475569] mb-1">Nome apparato *</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="es. Caldaia a condensazione"
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="block text-xs font-medium text-[#475569] mb-1">Categoria</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as AssetCategory })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md bg-white"
              >
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-[#475569] mb-1">Marca *</label>
              <input
                type="text"
                required
                value={form.brand}
                onChange={(e) => setForm({ ...form, brand: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-[#475569] mb-1">Modello *</label>
              <input
                type="text"
                required
                value={form.model}
                onChange={(e) => setForm({ ...form, model: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-[#475569] mb-1">Numero seriale</label>
              <input
                type="text"
                value={form.serialNumber}
                onChange={(e) => setForm({ ...form, serialNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md font-mono"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-[#475569] mb-1">Data acquisto *</label>
              <input
                type="date"
                required
                value={form.purchaseDate}
                onChange={(e) => setForm({ ...form, purchaseDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-[#475569] mb-1">Durata garanzia (mesi)</label>
              <input
                type="number"
                min="0"
                max="600"
                value={form.warrantyMonths}
                onChange={(e) => setForm({ ...form, warrantyMonths: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md font-mono"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-[#475569] mb-1">Prezzo (€)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.purchasePriceEur}
                onChange={(e) => setForm({ ...form, purchasePriceEur: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md font-mono"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-[#475569] mb-1">Stanza</label>
              <select
                value={form.roomId}
                onChange={(e) => setForm({ ...form, roomId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md bg-white"
              >
                <option value="">Nessuna stanza</option>
                {db.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-[#475569] mb-1">Venditore</label>
              <input
                type="text"
                value={form.vendor}
                onChange={(e) => setForm({ ...form, vendor: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-[#475569] mb-1">Manutentore</label>
              <select
                value={form.maintainerId}
                onChange={(e) => setForm({ ...form, maintainerId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md bg-white"
              >
                <option value="">Nessuno</option>
                {db.maintainers.map((m) => <option key={m.id} value={m.id}>{m.companyName}</option>)}
              </select>
            </div>
          </div>

          {db.documents.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1.5">Manuali e ricevute collegate</label>
              <div className="max-h-28 overflow-y-auto space-y-1.5 border border-[#E2E6EC] rounded-md p-2.5 bg-[#F8FAFC]">
                {db.documents.map((doc) => (
                  <label key={doc.id} className="flex items-center gap-2 text-xs text-[#334155] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.documentIds.includes(doc.id)}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          documentIds: e.target.checked
                            ? [...prev.documentIds, doc.id]
                            : prev.documentIds.filter((id) => id !== doc.id),
                        }))
                      }
                    />
                    <span className="truncate">{doc.title}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#475569] mb-1">Note</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-sm font-medium text-[#475569] hover:bg-slate-100 rounded-md">
              Annulla
            </button>
            <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-[#1E4D6B] hover:bg-[#163B52] rounded-md">
              Salva garanzia
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
