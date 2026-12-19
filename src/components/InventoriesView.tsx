import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  ExternalLink,
  FileText,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
} from 'lucide-react';
import type {
  CustomCollection,
  CustomField,
  DimoraDatabase,
  FieldType,
  InventoryItem,
} from '../types';
import { api } from '../lib/api';
import { exportCollectionToCSV, formatCurrency, formatDateIT, isSafeHref } from '../lib/format';
import { Modal } from './ui/Modal';
import { EmptyState } from './ui/EmptyState';
import { COLLECTION_ICONS, CollectionIcon } from './ui/CollectionIcon';

interface InventoriesViewProps {
  db: DimoraDatabase;
  initialCollectionId?: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'Testo',
  number: 'Numero',
  date: 'Data',
  select: 'Menu a tendina',
  boolean: 'Sì / No',
  url: 'Link web',
};

function sanitizeFieldKey(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || `campo_${Date.now().toString(36)}`;
}

export function InventoriesView({ db, initialCollectionId, onRefresh, onToast }: InventoriesViewProps) {
  const [selectedColId, setSelectedColId] = useState<string>(
    initialCollectionId || db.collections[0]?.id || '',
  );
  const [search, setSearch] = useState('');
  const [roomFilter, setRoomFilter] = useState('');

  // Collection builder modal
  const [colModalOpen, setColModalOpen] = useState(false);
  const [editingCol, setEditingCol] = useState<CustomCollection | null>(null);
  const [colForm, setColForm] = useState<{
    name: string;
    description: string;
    icon: string;
    fields: Array<CustomField & { optionsRaw?: string }>;
  }>({
    name: '',
    description: '',
    icon: 'Package',
    fields: [],
  });

  // Item modal
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [itemForm, setItemForm] = useState<{
    name: string;
    roomId: string;
    quantity: string;
    valueEur: string;
    purchaseDate: string;
    notes: string;
    documentIds: string[];
    fields: Record<string, string | number | boolean>;
  }>({
    name: '',
    roomId: '',
    quantity: '1',
    valueEur: '',
    purchaseDate: '',
    notes: '',
    documentIds: [],
    fields: {},
  });

  useEffect(() => {
    if (initialCollectionId && db.collections.some((c) => c.id === initialCollectionId)) {
      setSelectedColId(initialCollectionId);
    }
  }, [initialCollectionId, db.collections]);

  const currentCol = db.collections.find((c) => c.id === selectedColId) || db.collections[0];
  const roomMap = useMemo(() => new Map(db.rooms.map((r) => [r.id, r.name])), [db.rooms]);
  const docMap = useMemo(() => new Map(db.documents.map((d) => [d.id, d])), [db.documents]);

  const visibleFields = useMemo(
    () => (currentCol ? currentCol.fields.filter((f) => f.showInTable !== false).slice(0, 5) : []),
    [currentCol],
  );

  const filteredItems = useMemo(() => {
    if (!currentCol) return [];
    const q = search.trim().toLowerCase();
    return db.items
      .filter((item) => item.collectionId === currentCol.id)
      .filter((item) => !roomFilter || item.roomId === roomFilter)
      .filter((item) => {
        if (!q) return true;
        if (item.name.toLowerCase().includes(q)) return true;
        if (item.notes?.toLowerCase().includes(q)) return true;
        if (item.roomId && roomMap.get(item.roomId)?.toLowerCase().includes(q)) return true;
        return Object.values(item.fields).some((v) => String(v).toLowerCase().includes(q));
      });
  }, [db.items, currentCol, roomFilter, search, roomMap]);

  const totalQty = filteredItems.reduce((acc, i) => acc + i.quantity, 0);
  const totalVal = filteredItems.reduce((acc, i) => acc + (i.valueEur || 0) * i.quantity, 0);

  // Collection Builder handlers
  const openNewCollectionModal = () => {
    setEditingCol(null);
    setColForm({
      name: '',
      description: '',
      icon: 'Layers',
      fields: [
        {
          id: `fld-${Date.now().toString(36)}-1`,
          key: 'marca',
          label: 'Marca',
          type: 'text',
          showInTable: true,
        },
        {
          id: `fld-${Date.now().toString(36)}-2`,
          key: 'stato',
          label: 'Stato',
          type: 'select',
          options: ['Nuovo', 'In uso', 'Usurato'],
          optionsRaw: 'Nuovo, In uso, Usurato',
          showInTable: true,
        },
      ],
    });
    setColModalOpen(true);
  };

  const openEditCollectionModal = (col: CustomCollection) => {
    setEditingCol(col);
    setColForm({
      name: col.name,
      description: col.description,
      icon: col.icon,
      fields: col.fields.map((f) => ({
        ...f,
        optionsRaw: f.options?.join(', ') || '',
      })),
    });
    setColModalOpen(true);
  };

  const addBuilderField = () => {
    setColForm((prev) => ({
      ...prev,
      fields: [
        ...prev.fields,
        {
          id: `fld-${Date.now().toString(36)}-${prev.fields.length}`,
          key: '',
          label: '',
          type: 'text',
          unit: '',
          optionsRaw: '',
          showInTable: true,
        },
      ],
    }));
  };

  const handleSaveCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!colForm.name.trim()) return;

    const usedKeys = new Set<string>();
    const fields: CustomField[] = colForm.fields
      .filter((f) => f.label.trim().length > 0)
      .map((f, idx) => {
        let key = f.key && /^[a-zA-Z0-9_]+$/.test(f.key) ? f.key : sanitizeFieldKey(f.label);
        if (usedKeys.has(key)) key = `${key}_${idx}`;
        usedKeys.add(key);
        return {
          id: f.id,
          key,
          label: f.label.trim(),
          type: f.type,
          unit: f.unit?.trim() || undefined,
          options:
            f.type === 'select'
              ? (f.optionsRaw || '')
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
              : undefined,
          required: Boolean(f.required),
          showInTable: f.showInTable !== false,
        };
      });

    try {
      const payload = {
        name: colForm.name.trim(),
        description: colForm.description.trim(),
        icon: colForm.icon,
        coverImageUrl: editingCol?.coverImageUrl,
        fields,
      };
      if (editingCol) {
        await api.updateCollection(editingCol.id, payload);
        onToast('Struttura inventario aggiornata');
      } else {
        const created = await api.createCollection(payload);
        setSelectedColId(created.id);
        onToast(`Inventario "${created.name}" creato`);
      }
      await onRefresh();
      setColModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio inventario', 'err');
    }
  };

  const handleDeleteCollection = async (col: CustomCollection) => {
    try {
      await api.deleteCollection(col.id);
      await onRefresh();
      const remaining = db.collections.filter((c) => c.id !== col.id);
      setSelectedColId(remaining[0]?.id || '');
      setColModalOpen(false);
      onToast(`Inventario "${col.name}" eliminato`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione inventario', 'err');
    }
  };

  // Item handlers
  const openNewItemModal = () => {
    if (!currentCol) return;
    setEditingItem(null);
    const initialFields: Record<string, string | number | boolean> = {};
    for (const f of currentCol.fields) {
      initialFields[f.key] = f.type === 'boolean' ? false : f.type === 'select' ? f.options?.[0] || '' : '';
    }
    setItemForm({
      name: '',
      roomId: '',
      quantity: '1',
      valueEur: '',
      purchaseDate: '',
      notes: '',
      documentIds: [],
      fields: initialFields,
    });
    setItemModalOpen(true);
  };

  const openEditItemModal = (item: InventoryItem) => {
    setEditingItem(item);
    setItemForm({
      name: item.name,
      roomId: item.roomId || '',
      quantity: String(item.quantity),
      valueEur: item.valueEur !== undefined ? String(item.valueEur) : '',
      purchaseDate: item.purchaseDate || '',
      notes: item.notes || '',
      documentIds: item.documentIds || [],
      fields: { ...item.fields },
    });
    setItemModalOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentCol || !itemForm.name.trim()) return;

    const normalizedFields: Record<string, string | number | boolean> = {};
    for (const f of currentCol.fields) {
      const raw = itemForm.fields[f.key];
      if (f.type === 'number') {
        if (raw !== '' && raw !== undefined) normalizedFields[f.key] = Number(raw);
      } else if (f.type === 'boolean') {
        normalizedFields[f.key] = Boolean(raw);
      } else if (raw !== undefined && String(raw).trim() !== '') {
        normalizedFields[f.key] = String(raw).trim();
      }
    }

    try {
      const payload = {
        collectionId: currentCol.id,
        name: itemForm.name.trim(),
        roomId: itemForm.roomId || undefined,
        quantity: Math.max(0, Number(itemForm.quantity || 1)),
        valueEur: itemForm.valueEur !== '' ? Number(itemForm.valueEur) : undefined,
        purchaseDate: itemForm.purchaseDate || undefined,
        notes: itemForm.notes.trim() || undefined,
        documentIds: itemForm.documentIds,
        fields: normalizedFields,
      };
      if (editingItem) {
        await api.updateItem(editingItem.id, payload);
        onToast('Elemento aggiornato');
      } else {
        await api.createItem(payload);
        onToast('Elemento aggiunto all’inventario');
      }
      await onRefresh();
      setItemModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio elemento', 'err');
    }
  };

  const handleQuickQuantity = async (item: InventoryItem, delta: number) => {
    const nextQty = Math.max(0, item.quantity + delta);
    try {
      await api.updateItem(item.id, { quantity: nextQty });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore aggiornamento quantità', 'err');
    }
  };

  const handleDeleteItem = async (item: InventoryItem) => {
    try {
      await api.deleteItem(item.id);
      await onRefresh();
      onToast(`"${item.name}" rimosso`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione elemento', 'err');
    }
  };

  return (
    <div className="space-y-6">
      {/* Collection Switcher Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E6EC] pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {db.collections.map((col) => {
            const active = col.id === currentCol?.id;
            const count = db.items.filter((i) => i.collectionId === col.id).length;
            return (
              <button
                key={col.id}
                type="button"
                onClick={() => {
                  setSelectedColId(col.id);
                  setSearch('');
                  setRoomFilter('');
                }}
                className={`px-3.5 py-2 text-sm font-medium rounded-md inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#0F172A] text-white'
                    : 'text-[#475569] hover:text-[#0F172A] hover:bg-slate-200/60'
                }`}
              >
                <CollectionIcon name={col.icon} className="w-4 h-4 shrink-0" />
                <span>{col.name}</span>
                <span className={`font-mono text-xs tabular-nums ${active ? 'text-white/70' : 'text-[#64748B]'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={openNewCollectionModal}
          className="px-3.5 py-2 text-sm font-medium text-[#1E4D6B] hover:bg-[#ECF3F7] rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Nuovo inventario
        </button>
      </div>

      {!currentCol ? (
        <EmptyState
          icon={<Plus className="w-8 h-8" />}
          title="Crea il tuo primo inventario"
          description="Puoi creare cataloghi personalizzati per qualsiasi cosa: filamenti 3D, vinili, libri, ricambi, cantina o attrezzi."
          actionLabel="Crea inventario"
          onAction={openNewCollectionModal}
        />
      ) : (
        <>
          {/* Collection header & optional editorial preview */}
          <div className="bg-white border border-[#E2E6EC] rounded-lg overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
            <div className={`${currentCol.coverImageUrl ? 'lg:col-span-8' : 'lg:col-span-12'} p-6 flex flex-col justify-between gap-4`}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <CollectionIcon name={currentCol.icon} className="w-5 h-5 text-[#1E4D6B] shrink-0" />
                    <h2 className="text-xl font-semibold text-[#0F172A]">{currentCol.name}</h2>
                  </div>
                  <p className="mt-1.5 text-sm text-[#475569] max-w-2xl">
                    {currentCol.description || 'Inventario personalizzato.'}
                  </p>
                  <p className="mt-2 text-xs text-[#64748B] tabular-nums">
                    {filteredItems.length} voci · {totalQty} unità totali · Valore stimato {formatCurrency(totalVal, db.settings.currency)} · {currentCol.fields.length} campi personalizzati
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditCollectionModal(currentCol)}
                    className="px-3 py-2 text-xs font-medium text-[#475569] border border-[#E2E6EC] hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    Personalizza campi
                  </button>
                  <button
                    type="button"
                    onClick={() => exportCollectionToCSV(currentCol, filteredItems, db.rooms)}
                    className="px-3 py-2 text-xs font-medium text-[#475569] border border-[#E2E6EC] hover:bg-slate-50 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Esporta CSV
                  </button>
                  <button
                    type="button"
                    onClick={openNewItemModal}
                    className="px-4 py-2 text-xs font-medium text-white bg-[#1E4D6B] hover:bg-[#163B52] rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Aggiungi elemento
                  </button>
                </div>
              </div>
            </div>

            {currentCol.coverImageUrl && (
              <div className="lg:col-span-4 min-h-[140px] bg-slate-100 border-t lg:border-t-0 lg:border-l border-[#E2E6EC]">
                <img
                  src={isSafeHref(currentCol.coverImageUrl) ? currentCol.coverImageUrl : undefined}
                  alt={currentCol.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}
          </div>

          {/* Filter bar */}
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Cerca in ${currentCol.name.toLowerCase()}...`}
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#E2E6EC] rounded-md focus:outline-none focus:border-[#1E4D6B]"
              />
            </div>
            <select
              value={roomFilter}
              onChange={(e) => setRoomFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-[#E2E6EC] rounded-md focus:outline-none focus:border-[#1E4D6B] sm:w-56"
            >
              <option value="">Tutte le stanze</option>
              {db.rooms.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </div>

          {/* Items table */}
          {filteredItems.length === 0 ? (
            <EmptyState
              icon={<CollectionIcon name={currentCol.icon} className="w-7 h-7" />}
              title="Nessun elemento trovato"
              description={
                search || roomFilter
                  ? 'Prova a rimuovere i filtri attivi.'
                  : `Aggiungi il primo elemento a "${currentCol.name}".`
              }
              actionLabel="Aggiungi elemento"
              onAction={openNewItemModal}
            />
          ) : (
            <div className="bg-white border border-[#E2E6EC] rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2E6EC] bg-slate-50/70">
                      <th className="py-3 px-4 text-xs font-semibold text-[#475569] whitespace-nowrap">Nome</th>
                      {visibleFields.map((f) => (
                        <th key={f.id} className={`py-3 px-4 text-xs font-semibold text-[#475569] whitespace-nowrap ${f.type === 'number' ? 'text-right' : ''}`}>
                          {f.label}{f.unit ? ` (${f.unit})` : ''}
                        </th>
                      ))}
                      <th className="py-3 px-4 text-xs font-semibold text-[#475569] whitespace-nowrap">Stanza</th>
                      <th className="py-3 px-4 text-xs font-semibold text-[#475569] text-right whitespace-nowrap">Q.tà</th>
                      <th className="py-3 px-4 text-xs font-semibold text-[#475569] text-right whitespace-nowrap">Azioni</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E6EC]">
                    {filteredItems.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4 min-w-[200px]">
                          <p className="text-sm font-medium text-[#0F172A]">{item.name}</p>
                          {(item.valueEur !== undefined || (item.documentIds && item.documentIds.length > 0)) && (
                            <div className="mt-0.5 text-xs text-[#64748B] flex flex-wrap items-center gap-2 tabular-nums">
                              {item.valueEur !== undefined && <span>{formatCurrency(item.valueEur, db.settings.currency)}</span>}
                              {item.documentIds?.map((docId) => {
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

                        {visibleFields.map((f) => {
                          const v = item.fields[f.key];
                          if (f.type === 'boolean') {
                            return (
                              <td key={f.id} className="py-3 px-4 text-sm text-[#475569] whitespace-nowrap">
                                {v ? 'Sì' : 'No'}
                              </td>
                            );
                          }
                          if (f.type === 'url' && typeof v === 'string' && isSafeHref(v)) {
                            return (
                              <td key={f.id} className="py-3 px-4 text-sm whitespace-nowrap">
                                <a href={v} target="_blank" rel="noopener noreferrer" className="text-[#1E4D6B] hover:underline inline-flex items-center gap-1">
                                  Apri <ExternalLink className="w-3 h-3" />
                                </a>
                              </td>
                            );
                          }
                          if (f.type === 'date' && typeof v === 'string') {
                            return (
                              <td key={f.id} className="py-3 px-4 text-sm text-[#475569] whitespace-nowrap tabular-nums">
                                {formatDateIT(v)}
                              </td>
                            );
                          }
                          return (
                            <td
                              key={f.id}
                              className={`py-3 px-4 text-sm text-[#334155] whitespace-nowrap ${
                                f.type === 'number' ? 'text-right font-mono tabular-nums' : ''
                              }`}
                            >
                              {v !== undefined && v !== '' ? `${v}${f.unit ? ` ${f.unit}` : ''}` : '—'}
                            </td>
                          );
                        })}

                        <td className="py-3 px-4 text-sm text-[#64748B] whitespace-nowrap">
                          {item.roomId ? roomMap.get(item.roomId) || '—' : '—'}
                        </td>

                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5 font-mono tabular-nums text-sm">
                            <button
                              type="button"
                              onClick={() => handleQuickQuantity(item, -1)}
                              aria-label="Riduci quantità"
                              className="w-6 h-6 rounded border border-[#E2E6EC] text-[#475569] hover:bg-slate-100 inline-flex items-center justify-center"
                            >
                              −
                            </button>
                            <span className="w-6 text-center text-[#0F172A]">{item.quantity}</span>
                            <button
                              type="button"
                              onClick={() => handleQuickQuantity(item, 1)}
                              aria-label="Aumenta quantità"
                              className="w-6 h-6 rounded border border-[#E2E6EC] text-[#475569] hover:bg-slate-100 inline-flex items-center justify-center"
                            >
                              +
                            </button>
                          </div>
                        </td>

                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditItemModal(item)}
                              aria-label={`Modifica ${item.name}`}
                              className="p-1.5 text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100 rounded-md"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(item)}
                              aria-label={`Elimina ${item.name}`}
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
        </>
      )}

      {/* Custom Collection Builder Modal */}
      <Modal
        open={colModalOpen}
        onClose={() => setColModalOpen(false)}
        title={editingCol ? `Personalizza "${editingCol.name}"` : 'Nuovo inventario personalizzato'}
        subtitle="Definisci i campi su misura per questa collezione (es. filamenti 3D, vini, attrezzi, ricambi)."
        width="xl"
      >
        <form onSubmit={handleSaveCollection} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-6">
              <label className="block text-xs font-medium text-[#475569] mb-1">Nome inventario *</label>
              <input
                type="text"
                required
                value={colForm.name}
                onChange={(e) => setColForm({ ...colForm, name: e.target.value })}
                placeholder="es. Ricambi moto, Cantina vini, Cavi e rete"
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md focus:outline-none focus:border-[#1E4D6B]"
              />
            </div>
            <div className="sm:col-span-6">
              <label className="block text-xs font-medium text-[#475569] mb-1">Icona</label>
              <select
                value={colForm.icon}
                onChange={(e) => setColForm({ ...colForm, icon: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md bg-white focus:outline-none focus:border-[#1E4D6B]"
              >
                {Object.entries(COLLECTION_ICONS).map(([key, meta]) => (
                  <option key={key} value={key}>{meta.label}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-12">
              <label className="block text-xs font-medium text-[#475569] mb-1">Descrizione</label>
              <input
                type="text"
                value={colForm.description}
                onChange={(e) => setColForm({ ...colForm, description: e.target.value })}
                placeholder="Breve descrizione di ciò che archivi in questo inventario"
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md focus:outline-none focus:border-[#1E4D6B]"
              />
            </div>
          </div>

          <div className="border-t border-[#E2E6EC] pt-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A]">Campi personalizzati</h3>
                <p className="text-xs text-[#64748B]">Ogni campo diventa automaticamente una colonna e una voce del modulo di inserimento.</p>
              </div>
              <button
                type="button"
                onClick={addBuilderField}
                className="px-3 py-1.5 text-xs font-medium text-[#1E4D6B] bg-[#ECF3F7] hover:bg-[#dceaf2] rounded-md inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Aggiungi campo
              </button>
            </div>

            <div className="space-y-3">
              {colForm.fields.map((field, index) => (
                <div key={field.id} className="p-3.5 bg-[#F8FAFC] border border-[#E2E6EC] rounded-md grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                  <div className="sm:col-span-4">
                    <label className="block text-xs text-[#64748B] mb-1">Etichetta</label>
                    <input
                      type="text"
                      required
                      value={field.label}
                      onChange={(e) => {
                        const val = e.target.value;
                        setColForm((prev) => ({
                          ...prev,
                          fields: prev.fields.map((f, i) => (i === index ? { ...f, label: val } : f)),
                        }));
                      }}
                      placeholder="es. Diametro"
                      className="w-full px-2.5 py-1.5 text-sm bg-white border border-[#E2E6EC] rounded-md"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs text-[#64748B] mb-1">Tipo</label>
                    <select
                      value={field.type}
                      onChange={(e) => {
                        const val = e.target.value as FieldType;
                        setColForm((prev) => ({
                          ...prev,
                          fields: prev.fields.map((f, i) => (i === index ? { ...f, type: val } : f)),
                        }));
                      }}
                      className="w-full px-2.5 py-1.5 text-sm bg-white border border-[#E2E6EC] rounded-md"
                    >
                      {Object.entries(FIELD_TYPE_LABELS).map(([k, l]) => (
                        <option key={k} value={k}>{l}</option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs text-[#64748B] mb-1">Unità</label>
                    <input
                      type="text"
                      value={field.unit || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setColForm((prev) => ({
                          ...prev,
                          fields: prev.fields.map((f, i) => (i === index ? { ...f, unit: val } : f)),
                        }));
                      }}
                      placeholder="g, °C, mm"
                      className="w-full px-2.5 py-1.5 text-sm bg-white border border-[#E2E6EC] rounded-md"
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-center gap-2 pb-1.5">
                    <label className="inline-flex items-center gap-1.5 text-xs text-[#475569] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={field.showInTable !== false}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setColForm((prev) => ({
                            ...prev,
                            fields: prev.fields.map((f, i) => (i === index ? { ...f, showInTable: checked } : f)),
                          }));
                        }}
                      />
                      In tabella
                    </label>
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      aria-label="Rimuovi campo"
                      onClick={() => {
                        setColForm((prev) => ({
                          ...prev,
                          fields: prev.fields.filter((_, i) => i !== index),
                        }));
                      }}
                      className="p-1.5 text-[#64748B] hover:text-[#B91C1C] hover:bg-red-50 rounded-md"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {field.type === 'select' && (
                    <div className="sm:col-span-12">
                      <label className="block text-xs text-[#64748B] mb-1">Opzioni (separate da virgola)</label>
                      <input
                        type="text"
                        value={field.optionsRaw || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setColForm((prev) => ({
                            ...prev,
                            fields: prev.fields.map((f, i) => (i === index ? { ...f, optionsRaw: val } : f)),
                          }));
                        }}
                        placeholder="PLA, PETG, ASA, TPU"
                        className="w-full px-2.5 py-1.5 text-sm bg-white border border-[#E2E6EC] rounded-md"
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E6EC]">
            <div>
              {editingCol && (
                <button
                  type="button"
                  onClick={() => handleDeleteCollection(editingCol)}
                  className="px-3 py-2 text-xs font-medium text-[#B91C1C] hover:bg-red-50 rounded-md"
                >
                  Elimina intero inventario
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setColModalOpen(false)}
                className="px-4 py-2 text-sm font-medium text-[#475569] hover:bg-slate-100 rounded-md"
              >
                Annulla
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium text-white bg-[#1E4D6B] hover:bg-[#163B52] rounded-md"
              >
                Salva inventario
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Add/Edit Item Modal */}
      {currentCol && (
        <Modal
          open={itemModalOpen}
          onClose={() => setItemModalOpen(false)}
          title={editingItem ? `Modifica ${editingItem.name}` : `Nuovo elemento in ${currentCol.name}`}
          width="lg"
        >
          <form onSubmit={handleSaveItem} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-7">
                <label className="block text-xs font-medium text-[#475569] mb-1">Nome elemento *</label>
                <input
                  type="text"
                  required
                  value={itemForm.name}
                  onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md focus:outline-none focus:border-[#1E4D6B]"
                />
              </div>
              <div className="sm:col-span-5">
                <label className="block text-xs font-medium text-[#475569] mb-1">Stanza / Posizione</label>
                <select
                  value={itemForm.roomId}
                  onChange={(e) => setItemForm({ ...itemForm, roomId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md bg-white focus:outline-none focus:border-[#1E4D6B]"
                >
                  <option value="">Nessuna stanza</option>
                  {db.rooms.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-4">
                <label className="block text-xs font-medium text-[#475569] mb-1">Quantità</label>
                <input
                  type="number"
                  min="0"
                  value={itemForm.quantity}
                  onChange={(e) => setItemForm({ ...itemForm, quantity: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md font-mono focus:outline-none focus:border-[#1E4D6B]"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-xs font-medium text-[#475569] mb-1">Valore unitario (€)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={itemForm.valueEur}
                  onChange={(e) => setItemForm({ ...itemForm, valueEur: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md font-mono focus:outline-none focus:border-[#1E4D6B]"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-xs font-medium text-[#475569] mb-1">Data acquisto</label>
                <input
                  type="date"
                  value={itemForm.purchaseDate}
                  onChange={(e) => setItemForm({ ...itemForm, purchaseDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md focus:outline-none focus:border-[#1E4D6B]"
                />
              </div>
            </div>

            {currentCol.fields.length > 0 && (
              <div className="border-t border-[#E2E6EC] pt-4">
                <h3 className="text-xs font-semibold text-[#64748B] mb-3">Dettagli {currentCol.name}</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {currentCol.fields.map((f) => {
                    const val = itemForm.fields[f.key];
                    if (f.type === 'select') {
                      return (
                        <div key={f.id}>
                          <label className="block text-xs font-medium text-[#475569] mb-1">
                            {f.label}
                          </label>
                          <select
                            required={f.required}
                            value={String(val ?? '')}
                            onChange={(e) =>
                              setItemForm((prev) => ({
                                ...prev,
                                fields: { ...prev.fields, [f.key]: e.target.value },
                              }))
                            }
                            className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md bg-white focus:outline-none focus:border-[#1E4D6B]"
                          >
                            <option value="">Seleziona...</option>
                            {(f.options || []).map((opt) => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
                        </div>
                      );
                    }
                    if (f.type === 'boolean') {
                      return (
                        <label key={f.id} className="flex items-center gap-2 pt-5 text-sm text-[#0F172A] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(val)}
                            onChange={(e) =>
                              setItemForm((prev) => ({
                                ...prev,
                                fields: { ...prev.fields, [f.key]: e.target.checked },
                              }))
                            }
                          />
                          {f.label}
                        </label>
                      );
                    }
                    return (
                      <div key={f.id}>
                        <label className="block text-xs font-medium text-[#475569] mb-1">
                          {f.label}{f.unit ? ` (${f.unit})` : ''}
                        </label>
                        <input
                          type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : f.type === 'url' ? 'url' : 'text'}
                          step={f.type === 'number' ? 'any' : undefined}
                          required={f.required}
                          value={String(val ?? '')}
                          onChange={(e) =>
                            setItemForm((prev) => ({
                              ...prev,
                              fields: { ...prev.fields, [f.key]: e.target.value },
                            }))
                          }
                          className={`w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md focus:outline-none focus:border-[#1E4D6B] ${
                            f.type === 'number' ? 'font-mono' : ''
                          }`}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {db.documents.length > 0 && (
              <div className="border-t border-[#E2E6EC] pt-4">
                <label className="block text-xs font-medium text-[#475569] mb-2">Collega manuali o documenti</label>
                <div className="max-h-28 overflow-y-auto space-y-1.5 border border-[#E2E6EC] rounded-md p-2.5 bg-[#F8FAFC]">
                  {db.documents.map((doc) => {
                    const checked = itemForm.documentIds.includes(doc.id);
                    return (
                      <label key={doc.id} className="flex items-center gap-2 text-xs text-[#334155] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setItemForm((prev) => ({
                              ...prev,
                              documentIds: e.target.checked
                                ? [...prev.documentIds, doc.id]
                                : prev.documentIds.filter((id) => id !== doc.id),
                            }));
                          }}
                        />
                        <span className="truncate">{doc.title}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">Note</label>
              <textarea
                rows={2}
                value={itemForm.notes}
                onChange={(e) => setItemForm({ ...itemForm, notes: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md focus:outline-none focus:border-[#1E4D6B]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                className="px-4 py-2 text-sm font-medium text-[#475569] hover:bg-slate-100 rounded-md"
              >
                Annulla
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium text-white bg-[#1E4D6B] hover:bg-[#163B52] rounded-md"
              >
                Salva elemento
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
