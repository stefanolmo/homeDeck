import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  FileImage,
  FileText,
  Paperclip,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AssetCategory, AssetWarranty, DimoraDatabase, HouseDocument } from '../types';
import { api } from '../lib/api';
import { formatBytes, formatCurrency, formatDateIT, getWarrantyInfo, isSafeHref, todayISO } from '../lib/format';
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

  // Manual preview & quick attach modals
  const [previewDoc, setPreviewDoc] = useState<HouseDocument | null>(null);
  const [manualModalAsset, setManualModalAsset] = useState<AssetWarranty | null>(null);
  const [manualUploadFile, setManualUploadFile] = useState<File | null>(null);
  const [manualUploadTitle, setManualUploadTitle] = useState('');
  const [manualUploadCategory, setManualUploadCategory] = useState<'Manuale istruzioni' | 'Garanzia e ricevuta' | 'Impianto e certificazione'>('Manuale istruzioni');
  const [uploadingManual, setUploadingManual] = useState(false);
  const inlineFileInputRef = useRef<HTMLInputElement>(null);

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

  // Unified bidirectional document lookup (matches either asset.documentIds or doc.assetId)
  const getLinkedDocs = (asset: AssetWarranty): HouseDocument[] => {
    const idSet = new Set(asset.documentIds || []);
    return db.documents.filter((d) => idSet.has(d.id) || d.assetId === asset.id);
  };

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
    const linkedIds = getLinkedDocs(asset).map((d) => d.id);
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
      documentIds: linkedIds,
      notes: asset.notes || '',
    });
    setModalOpen(true);
  };

  const openManualModal = (asset: AssetWarranty) => {
    setManualModalAsset(asset);
    setManualUploadFile(null);
    setManualUploadTitle(`Manuale ${asset.brand} ${asset.model}`.trim());
    setManualUploadCategory('Manuale istruzioni');
  };

  const handleUploadManualForAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualModalAsset || !manualUploadFile) {
      onToast('Seleziona un file PDF o immagine', 'err');
      return;
    }
    setUploadingManual(true);
    try {
      const fd = new FormData();
      fd.append('file', manualUploadFile);
      fd.append('title', manualUploadTitle.trim() || manualUploadFile.name);
      fd.append('category', manualUploadCategory);
      fd.append('assetId', manualModalAsset.id);
      if (manualModalAsset.roomId) fd.append('roomId', manualModalAsset.roomId);
      await api.uploadDocument(fd);
      await onRefresh();
      setManualUploadFile(null);
      setManualModalAsset(null);
      onToast(`Manuale collegato a "${manualModalAsset.name}"`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore caricamento manuale', 'err');
    } finally {
      setUploadingManual(false);
    }
  };

  const handleInlineUploadInAssetForm = async (picked?: File) => {
    if (!picked) return;
    setUploadingManual(true);
    try {
      const fd = new FormData();
      fd.append('file', picked);
      const baseTitle = form.brand || form.model ? `Manuale ${form.brand} ${form.model}`.trim() : picked.name.replace(/\.[^/.]+$/, '');
      fd.append('title', baseTitle);
      fd.append('category', 'Manuale istruzioni');
      if (editing) fd.append('assetId', editing.id);
      if (form.roomId) fd.append('roomId', form.roomId);
      const res = await api.uploadDocument(fd);
      setForm((prev) => ({
        ...prev,
        documentIds: Array.from(new Set([...prev.documentIds, res.document.id])),
      }));
      await onRefresh();
      onToast('PDF caricato e selezionato');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore caricamento PDF', 'err');
    } finally {
      setUploadingManual(false);
    }
  };

  const handleToggleExistingDoc = async (asset: AssetWarranty, docId: string) => {
    const current = getLinkedDocs(asset).map((d) => d.id);
    const nextIds = current.includes(docId)
      ? current.filter((id) => id !== docId)
      : [...current, docId];
    try {
      await api.updateAsset(asset.id, { documentIds: nextIds });
      await onRefresh();
      // Keep local modal reference in sync
      setManualModalAsset((prev) => (prev && prev.id === asset.id ? { ...prev, documentIds: nextIds } : prev));
      onToast(current.includes(docId) ? 'Collegamento rimosso' : 'Documento collegato all’apparato');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore aggiornamento collegamento', 'err');
    }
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
        <div className="flex flex-wrap items-center gap-1 p-1 ui-surface-muted border rounded-lg">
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
                statusFilter === id ? 'bg-[var(--surface)] ui-ink shadow-sm border ui-border' : 'ui-muted hover:text-[var(--ink)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={openNew}
          className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Nuovo apparato
        </button>
      </div>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 ui-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cerca marca, modello, seriale o venditore..."
          className="w-full pl-9 pr-3 py-2 text-sm ui-surface border rounded-lg focus:outline-none focus:border-[var(--accent)]"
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
        <div className="ui-surface border rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b ui-border ui-surface-muted">
                  <th className="py-3 px-4 text-xs font-semibold ui-muted">Impianto / Apparato</th>
                  <th className="py-3 px-4 text-xs font-semibold ui-muted whitespace-nowrap">Stanza</th>
                  <th className="py-3 px-4 text-xs font-semibold ui-muted whitespace-nowrap">Manuale / Doc</th>
                  <th className="py-3 px-4 text-xs font-semibold ui-muted whitespace-nowrap">Seriale</th>
                  <th className="py-3 px-4 text-xs font-semibold ui-muted whitespace-nowrap">Scadenza</th>
                  <th className="py-3 px-4 text-xs font-semibold ui-muted whitespace-nowrap">Stato</th>
                  <th className="py-3 px-4 text-xs font-semibold ui-muted text-right whitespace-nowrap">Azioni</th>
                </tr>
              </thead>
              <tbody className="divide-y ui-divider">
                {filtered.map(({ asset, info }) => {
                  const linkedDocs = getLinkedDocs(asset);
                  return (
                    <tr key={asset.id} className="ui-row-hover transition-colors">
                      <td className="py-3.5 px-4 min-w-[230px]">
                        <p className="text-sm font-medium ui-ink">{asset.name}</p>
                        <p className="mt-0.5 text-xs ui-subtle">
                          {asset.brand} {asset.model} · {asset.category}
                          {asset.purchasePriceEur !== undefined ? ` · ${formatCurrency(asset.purchasePriceEur, db.settings.currency)}` : ''}
                        </p>
                        {asset.maintainerId && (
                          <p className="mt-0.5 text-xs ui-subtle">
                            Assistenza: {maintainerMap.get(asset.maintainerId) || '—'}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-sm ui-subtle whitespace-nowrap">
                        {asset.roomId ? roomMap.get(asset.roomId) || '—' : '—'}
                      </td>
                      <td className="py-3.5 px-4 min-w-[190px]">
                        <div className="flex flex-col items-start gap-1.5">
                          {linkedDocs.map((doc) => {
                            const isPdf = doc.mimeType === 'application/pdf';
                            return (
                              <button
                                key={doc.id}
                                type="button"
                                onClick={() => setPreviewDoc(doc)}
                                className="inline-flex items-center gap-1.5 text-xs font-medium ui-accent-text hover:underline text-left max-w-[210px]"
                                title={`Apri ${doc.title}`}
                              >
                                {isPdf ? (
                                  <FileText className="w-3.5 h-3.5 ui-danger shrink-0" />
                                ) : (
                                  <FileImage className="w-3.5 h-3.5 shrink-0" />
                                )}
                                <span className="truncate">{doc.title}</span>
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            onClick={() => openManualModal(asset)}
                            className="inline-flex items-center gap-1 text-xs ui-muted hover:text-[var(--accent-ink)] whitespace-nowrap"
                          >
                            <Paperclip className="w-3 h-3" />
                            {linkedDocs.length === 0 ? 'Allega manuale PDF' : 'Gestisci allegati'}
                          </button>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono ui-muted whitespace-nowrap">
                        {asset.serialNumber || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-sm ui-ink whitespace-nowrap tabular-nums">
                        {formatDateIT(info.expiryDate)}
                        <span className="block text-xs ui-subtle">{asset.warrantyMonths} mesi</span>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold whitespace-nowrap tabular-nums">
                        <span
                          className={
                            info.status === 'scaduta'
                              ? 'ui-danger'
                              : info.status === 'scadenza'
                                ? 'ui-warn'
                                : 'ui-ok'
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
                            className="p-1.5 ui-subtle hover:text-[var(--ink)] ui-row-hover rounded-md"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(asset)}
                            aria-label={`Elimina ${asset.name}`}
                            className="p-1.5 ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/15 rounded-md"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Asset Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Modifica ${editing.name}` : 'Nuovo impianto o elettrodomestico'}
        width="lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-7">
              <label className="block text-xs font-medium ui-muted mb-1">Nome apparato *</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="es. Caldaia a condensazione"
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="block text-xs font-medium ui-muted mb-1">Categoria</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as AssetCategory })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg bg-[var(--surface)]"
              >
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium ui-muted mb-1">Marca *</label>
              <input
                type="text"
                required
                value={form.brand}
                onChange={(e) => setForm({ ...form, brand: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium ui-muted mb-1">Modello *</label>
              <input
                type="text"
                required
                value={form.model}
                onChange={(e) => setForm({ ...form, model: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium ui-muted mb-1">Numero seriale</label>
              <input
                type="text"
                value={form.serialNumber}
                onChange={(e) => setForm({ ...form, serialNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg font-mono"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium ui-muted mb-1">Data acquisto *</label>
              <input
                type="date"
                required
                value={form.purchaseDate}
                onChange={(e) => setForm({ ...form, purchaseDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium ui-muted mb-1">Durata garanzia (mesi)</label>
              <input
                type="number"
                min="0"
                max="600"
                value={form.warrantyMonths}
                onChange={(e) => setForm({ ...form, warrantyMonths: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg font-mono"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium ui-muted mb-1">Prezzo (€)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.purchasePriceEur}
                onChange={(e) => setForm({ ...form, purchasePriceEur: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg font-mono"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium ui-muted mb-1">Stanza</label>
              <select
                value={form.roomId}
                onChange={(e) => setForm({ ...form, roomId: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg bg-[var(--surface)]"
              >
                <option value="">Nessuna stanza</option>
                {db.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium ui-muted mb-1">Venditore</label>
              <input
                type="text"
                value={form.vendor}
                onChange={(e) => setForm({ ...form, vendor: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium ui-muted mb-1">Manutentore</label>
              <select
                value={form.maintainerId}
                onChange={(e) => setForm({ ...form, maintainerId: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg bg-[var(--surface)]"
              >
                <option value="">Nessuno</option>
                {db.maintainers.map((m) => <option key={m.id} value={m.id}>{m.companyName}</option>)}
              </select>
            </div>
          </div>

          <div className="border-t ui-border pt-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-semibold ui-muted">Manuali di istruzione e documenti collegati</label>
              <div>
                <input
                  ref={inlineFileInputRef}
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    handleInlineUploadInAssetForm(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingManual}
                  onClick={() => inlineFileInputRef.current?.click()}
                  className="px-2.5 py-1 text-xs font-medium ui-accent-soft rounded-md inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-60"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingManual ? 'Caricamento...' : 'Carica nuovo PDF'}
                </button>
              </div>
            </div>

            {db.documents.length === 0 ? (
              <p className="text-xs ui-subtle">Nessun file ancora in archivio. Carica un PDF qui sopra.</p>
            ) : (
              <div className="max-h-32 overflow-y-auto space-y-1.5 border ui-border rounded-lg p-2.5 ui-surface-muted">
                {db.documents.map((doc) => (
                  <label key={doc.id} className="flex items-center gap-2 text-xs ui-muted cursor-pointer">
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
                    <span className="truncate font-medium ui-ink">{doc.title}</span>
                    <span className="ui-subtle shrink-0">· {doc.category}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Note</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-lg">
              Annulla
            </button>
            <button type="submit" className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg">
              Salva garanzia
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Attach / Upload Manual Modal */}
      <Modal
        open={Boolean(manualModalAsset)}
        onClose={() => setManualModalAsset(null)}
        title={manualModalAsset ? `Manuali — ${manualModalAsset.name}` : 'Manuali'}
        subtitle="Carica un nuovo manuale PDF oppure collega un file già presente in archivio."
        width="md"
      >
        {manualModalAsset && (
          <div className="space-y-6">
            <form onSubmit={handleUploadManualForAsset} className="space-y-3 p-4 ui-surface-muted border rounded-xl">
              <p className="text-xs font-semibold ui-ink">Carica un nuovo file PDF o immagine</p>
              <input
                type="file"
                required
                accept="application/pdf,image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => {
                  const picked = e.target.files?.[0] || null;
                  setManualUploadFile(picked);
                  if (picked && !manualUploadTitle) {
                    setManualUploadTitle(picked.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '));
                  }
                }}
                className="w-full text-xs ui-muted file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-[var(--accent-soft)] file:text-[var(--accent-ink)]"
              />
              <input
                type="text"
                value={manualUploadTitle}
                onChange={(e) => setManualUploadTitle(e.target.value)}
                placeholder="Titolo (es. Manuale istruzioni PDF)"
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
              />
              <div className="flex items-center justify-between gap-2">
                <select
                  value={manualUploadCategory}
                  onChange={(e) =>
                    setManualUploadCategory(
                      e.target.value as 'Manuale istruzioni' | 'Garanzia e ricevuta' | 'Impianto e certificazione',
                    )
                  }
                  className="px-3 py-1.5 text-xs border ui-border rounded-lg bg-[var(--surface)]"
                >
                  <option value="Manuale istruzioni">Manuale istruzioni</option>
                  <option value="Garanzia e ricevuta">Garanzia e ricevuta</option>
                  <option value="Impianto e certificazione">Impianto e certificazione</option>
                </select>
                <button
                  type="submit"
                  disabled={uploadingManual}
                  className="px-3.5 py-1.5 text-xs font-medium ui-accent-btn rounded-lg inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingManual ? 'Caricamento...' : 'Carica e collega'}
                </button>
              </div>
            </form>

            <div>
              <p className="text-xs font-semibold ui-muted mb-2">Oppure collega da Archivio documenti</p>
              {db.documents.length === 0 ? (
                <p className="text-xs ui-subtle">L’archivio documenti è vuoto.</p>
              ) : (
                <div className="divide-y ui-divider border ui-border rounded-xl max-h-52 overflow-y-auto">
                  {db.documents.map((doc) => {
                    const isLinked = getLinkedDocs(manualModalAsset).some((d) => d.id === doc.id);
                    return (
                      <label key={doc.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer ui-row-hover">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={isLinked}
                            onChange={() => handleToggleExistingDoc(manualModalAsset, doc.id)}
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-medium ui-ink truncate">{doc.title}</p>
                            <p className="text-[11px] ui-subtle truncate">{doc.category} · {formatBytes(doc.sizeBytes)}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            setPreviewDoc(doc);
                          }}
                          className="text-xs ui-accent-text hover:underline shrink-0"
                        >
                          Apri
                        </button>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Inline PDF / Image Preview Modal */}
      <Modal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        title={previewDoc?.title || ''}
        subtitle={previewDoc ? `${previewDoc.category} · ${formatBytes(previewDoc.sizeBytes)}` : ''}
        width="xl"
      >
        {previewDoc && isSafeHref(previewDoc.url) && (
          <div className="space-y-4">
            <div className="flex justify-end">
              <a
                href={previewDoc.url.startsWith('/api/files/') ? `${previewDoc.url}?download=1` : previewDoc.url}
                download={previewDoc.originalName}
                className="px-3 py-1.5 text-xs font-medium ui-accent-btn rounded-lg inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Scarica file
              </a>
            </div>
            {previewDoc.mimeType === 'application/pdf' ? (
              <iframe
                title={previewDoc.title}
                src={previewDoc.url}
                className="w-full h-[65vh] border ui-border rounded-lg ui-surface-muted"
              />
            ) : (
              <div className="flex justify-center ui-surface-muted border ui-border rounded-lg p-3">
                <img
                  src={previewDoc.url}
                  alt={previewDoc.title}
                  referrerPolicy="no-referrer"
                  className="max-h-[65vh] w-auto object-contain rounded"
                />
              </div>
            )}
            {previewDoc.notes && <p className="text-sm ui-muted">{previewDoc.notes}</p>}
          </div>
        )}
      </Modal>
    </div>
  );
}
