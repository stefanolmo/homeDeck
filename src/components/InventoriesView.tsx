import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  FileText,
  ImagePlus,
  Pencil,
  Plus,
  ScanBarcode,
  Search,
  Settings2,
  Trash2,
} from 'lucide-react';
import type {
  CatalogLookupKind,
  CatalogLookupResult,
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
import { BarcodeScannerModal } from './BarcodeScannerModal';

interface InventoriesViewProps {
  db: DimoraDatabase;
  initialCollectionId?: string;
  initialRoomFilter?: string;
  onOpenContainer?: (containerId: string) => void;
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

function inferDefaultLookupKind(col?: CustomCollection): CatalogLookupKind {
  if (!col) return 'auto';
  const hay = `${col.name} ${col.description}`.toLowerCase();
  if (col.icon === 'BookOpen' || /\b(libr[oi]|fumett|roman|sagg|biblioteca)\b/.test(hay)) {
    return 'book';
  }
  if (col.icon === 'Disc3' || col.icon === 'Music' || /\b(vinil|cd|disc[oi]|musica|album|lp)\b/.test(hay)) {
    return 'music';
  }
  return 'auto';
}

function matchSelectOption(options: string[] | undefined, value: string): string {
  if (!options || options.length === 0) return value;
  const low = value.toLowerCase();
  const exact = options.find((o) => o.toLowerCase() === low);
  if (exact) return exact;
  const partial = options.find((o) => o.toLowerCase().includes(low) || low.includes(o.toLowerCase()));
  return partial || '';
}

function mapCatalogResultToFields(
  result: CatalogLookupResult,
  col: CustomCollection,
): { name: string; fields: Record<string, string | number | boolean>; extraNotes: string } {
  const fields: Record<string, string | number | boolean> = {};
  const mappedKeys = new Set<string>();

  for (const f of col.fields) {
    const token = `${f.key} ${f.label}`.toLowerCase();
    let candidate: string | number | undefined;
    let sourceKey = '';

    if (/\b(isbn|barcode|ean|upc|codice_?a_?barre)\b/.test(token) && result.barcode) {
      candidate = result.barcode;
      sourceKey = 'barcode';
    } else if (/\b(autore|author|artista|artist|band|musicista|gruppo)\b/.test(token) && result.author) {
      candidate = result.author;
      sourceKey = 'author';
    } else if (/\b(editore|publisher|etichetta|label|casa_?editrice)\b/.test(token) && result.publisher) {
      candidate = result.publisher;
      sourceKey = 'publisher';
    } else if (/\b(anno|year|pubblicazione|edizione)\b/.test(token) && result.year) {
      candidate = f.type === 'number' ? Number(result.year) : f.type === 'date' ? `${result.year}-01-01` : result.year;
      sourceKey = 'year';
    } else if (/\b(pagine|pages|n_?pag)\b/.test(token) && result.pages) {
      candidate = f.type === 'number' ? result.pages : String(result.pages);
      sourceKey = 'pages';
    } else if (/\b(formato|supporto|format|media)\b/.test(token) && result.format) {
      candidate = f.type === 'select' ? matchSelectOption(f.options, result.format) : result.format;
      sourceKey = 'format';
    } else if (/\b(genere|genre|categoria)\b/.test(token) && result.genre) {
      candidate = f.type === 'select' ? matchSelectOption(f.options, result.genre) : result.genre;
      sourceKey = 'genre';
    } else if (/\b(catalogo|catalog|cat_?num)\b/.test(token) && result.catalogNumber) {
      candidate = result.catalogNumber;
      sourceKey = 'catalogNumber';
    } else if (/\b(stato|condizione)\b/.test(token) && f.type === 'select' && f.options?.[0]) {
      fields[f.key] = f.options[0];
      continue;
    }

    if (candidate !== undefined && candidate !== '') {
      fields[f.key] = candidate;
      if (sourceKey) mappedKeys.add(sourceKey);
    } else {
      fields[f.key] = f.type === 'boolean' ? false : f.type === 'select' ? f.options?.[0] || '' : '';
    }
  }

  const name =
    result.kind === 'music' && result.author && !mappedKeys.has('author')
      ? `${result.author} – ${result.title}`
      : result.subtitle
        ? `${result.title} — ${result.subtitle}`
        : result.title;

  const extraParts: string[] = [];
  if (result.author && !mappedKeys.has('author') && result.kind === 'book') {
    extraParts.push(`Autore: ${result.author}`);
  }
  if (result.publisher && !mappedKeys.has('publisher')) {
    extraParts.push(`${result.kind === 'music' ? 'Etichetta' : 'Editore'}: ${result.publisher}`);
  }
  if (result.year && !mappedKeys.has('year')) {
    extraParts.push(`Anno: ${result.year}`);
  }
  if (result.format && !mappedKeys.has('format')) {
    extraParts.push(`Formato: ${result.format}`);
  }
  if (result.pages && !mappedKeys.has('pages')) {
    extraParts.push(`Pagine: ${result.pages}`);
  }
  if (result.barcode && !mappedKeys.has('barcode')) {
    extraParts.push(`${result.kind === 'book' ? 'ISBN' : 'EAN/UPC'}: ${result.barcode}`);
  }
  if (result.catalogNumber && !mappedKeys.has('catalogNumber')) {
    extraParts.push(`Cat.: ${result.catalogNumber}`);
  }
  if (result.country) {
    extraParts.push(`Paese: ${result.country}`);
  }
  if (result.trackCount) {
    extraParts.push(`Tracce: ${result.trackCount}`);
  }
  if (result.genre && !mappedKeys.has('genre')) {
    extraParts.push(`Genere: ${result.genre}`);
  }

  return {
    name: name.slice(0, 180),
    fields,
    extraNotes: extraParts.join(' · '),
  };
}

export function InventoriesView({
  db,
  initialCollectionId,
  initialRoomFilter,
  onOpenContainer,
  onRefresh,
  onToast,
}: InventoriesViewProps) {
  const [selectedColId, setSelectedColId] = useState<string>(
    initialCollectionId || db.collections[0]?.id || '',
  );
  const [search, setSearch] = useState('');
  const [roomFilter, setRoomFilter] = useState(initialRoomFilter || '');

  // Collection builder modal
  const [colModalOpen, setColModalOpen] = useState(false);
  const [editingCol, setEditingCol] = useState<CustomCollection | null>(null);
  const [coverFilePending, setCoverFilePending] = useState<File | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [deleteColTarget, setDeleteColTarget] = useState<CustomCollection | null>(null);
  const [deletingCol, setDeletingCol] = useState(false);
  const coverInputRef = useRef<HTMLInputElement>(null);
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

  // Barcode scanner modal
  const [scannerOpen, setScannerOpen] = useState(false);

  // Item modal
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [itemImagePending, setItemImagePending] = useState<File | null>(null);
  const [itemImageRemoved, setItemImageRemoved] = useState(false);
  const [itemForm, setItemForm] = useState<{
    name: string;
    roomId: string;
    storageContainerId: string;
    storagePosition: string;
    quantity: string;
    valueEur: string;
    purchaseDate: string;
    notes: string;
    imageUrl?: string;
    documentIds: string[];
    fields: Record<string, string | number | boolean>;
  }>({
    name: '',
    roomId: '',
    storageContainerId: '',
    storagePosition: '',
    quantity: '1',
    valueEur: '',
    purchaseDate: '',
    notes: '',
    imageUrl: undefined,
    documentIds: [],
    fields: {},
  });

  useEffect(() => {
    if (initialCollectionId && db.collections.some((c) => c.id === initialCollectionId)) {
      setSelectedColId(initialCollectionId);
    }
  }, [initialCollectionId, db.collections]);

  useEffect(() => {
    if (initialRoomFilter !== undefined) {
      setRoomFilter(initialRoomFilter);
    }
  }, [initialRoomFilter]);

  const currentCol = db.collections.find((c) => c.id === selectedColId) || db.collections[0];
  const roomMap = useMemo(() => new Map(db.rooms.map((r) => [r.id, r.name])), [db.rooms]);
  const containers = useMemo(() => db.storageContainers || [], [db.storageContainers]);
  const containerMap = useMemo(() => new Map(containers.map((c) => [c.id, c])), [containers]);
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
        if (item.storageContainerId && containerMap.get(item.storageContainerId)?.name.toLowerCase().includes(q)) return true;
        if (item.storagePosition?.toLowerCase().includes(q)) return true;
        return Object.values(item.fields).some((v) => String(v).toLowerCase().includes(q));
      });
  }, [db.items, currentCol, roomFilter, search, roomMap, containerMap]);

  const totalQty = filteredItems.reduce((acc, i) => acc + i.quantity, 0);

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
      let targetId = editingCol?.id;
      if (editingCol) {
        await api.updateCollection(editingCol.id, payload);
        onToast('Struttura inventario aggiornata');
      } else {
        const created = await api.createCollection(payload);
        targetId = created.id;
        setSelectedColId(created.id);
        onToast(`Inventario "${created.name}" creato`);
      }
      if (coverFilePending && targetId) {
        const fd = new FormData();
        fd.append('image', coverFilePending);
        await api.uploadCollectionCover(targetId, fd);
      }
      setCoverFilePending(null);
      await onRefresh();
      setColModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio inventario', 'err');
    }
  };

  const handleUploadCoverDirect = async (colId: string, file?: File) => {
    if (!file) return;
    setUploadingCover(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      await api.uploadCollectionCover(colId, fd);
      await onRefresh();
      onToast('Immagine inventario aggiornata');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore caricamento immagine', 'err');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleRemoveCoverDirect = async (colId: string) => {
    setUploadingCover(true);
    try {
      await api.deleteCollectionCover(colId);
      await onRefresh();
      setEditingCol((prev) => (prev && prev.id === colId ? { ...prev, coverImageUrl: undefined } : prev));
      onToast('Immagine inventario rimossa');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore rimozione immagine', 'err');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleDeleteCollection = async (col: CustomCollection) => {
    setDeletingCol(true);
    try {
      await api.deleteCollection(col.id);
      const remaining = db.collections.filter((c) => c.id !== col.id);
      setSelectedColId(remaining[0]?.id || '');
      setDeleteColTarget(null);
      setColModalOpen(false);
      await onRefresh();
      onToast(`Inventario "${col.name}" eliminato`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione inventario', 'err');
    } finally {
      setDeletingCol(false);
    }
  };

  // Item handlers
  const openNewItemModal = () => {
    if (!currentCol) return;
    setEditingItem(null);
    setItemImagePending(null);
    setItemImageRemoved(false);
    const initialFields: Record<string, string | number | boolean> = {};
    for (const f of currentCol.fields) {
      initialFields[f.key] = f.type === 'boolean' ? false : f.type === 'select' ? f.options?.[0] || '' : '';
    }
    setItemForm({
      name: '',
      roomId: '',
      storageContainerId: '',
      storagePosition: '',
      quantity: '1',
      valueEur: '',
      purchaseDate: '',
      notes: '',
      imageUrl: undefined,
      documentIds: [],
      fields: initialFields,
    });
    setItemModalOpen(true);
  };

  const handleBarcodeResultSelected = (result: CatalogLookupResult, localCoverUrl?: string) => {
    if (!currentCol) return;
    const mapped = mapCatalogResultToFields(result, currentCol);
    setEditingItem(null);
    setItemImagePending(null);
    setItemImageRemoved(false);
    setItemForm({
      name: mapped.name,
      roomId: roomFilter || '',
      storageContainerId: '',
      storagePosition: '',
      quantity: '1',
      valueEur: '',
      purchaseDate: '',
      notes: mapped.extraNotes,
      imageUrl: localCoverUrl,
      documentIds: [],
      fields: mapped.fields,
    });
    setScannerOpen(false);
    setItemModalOpen(true);
    onToast(`Dati importati da ${result.source}: verifica e salva`);
  };

  const openEditItemModal = (item: InventoryItem) => {
    setEditingItem(item);
    setItemImagePending(null);
    setItemImageRemoved(false);
    setItemForm({
      name: item.name,
      roomId: item.roomId || '',
      storageContainerId: item.storageContainerId || '',
      storagePosition: item.storagePosition || '',
      quantity: String(item.quantity),
      valueEur: item.valueEur !== undefined ? String(item.valueEur) : '',
      purchaseDate: item.purchaseDate || '',
      notes: item.notes || '',
      imageUrl: item.imageUrl,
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
      const basePayload = {
        collectionId: currentCol.id,
        name: itemForm.name.trim(),
        roomId: itemForm.roomId || undefined,
        storageContainerId: itemForm.storageContainerId || undefined,
        storagePosition: itemForm.storagePosition.trim() || undefined,
        quantity: Math.max(0, Number(itemForm.quantity || 1)),
        valueEur: itemForm.valueEur !== '' ? Number(itemForm.valueEur) : undefined,
        purchaseDate: itemForm.purchaseDate || undefined,
        notes: itemForm.notes.trim() || undefined,
        documentIds: itemForm.documentIds,
        fields: normalizedFields,
      };
      let savedId: string;
      if (editingItem) {
        await api.updateItem(editingItem.id, {
          ...basePayload,
          imageUrl: itemImageRemoved ? null : itemForm.imageUrl,
        });
        savedId = editingItem.id;
        onToast('Elemento aggiornato');
      } else {
        const created = await api.createItem({
          ...basePayload,
          imageUrl: itemImageRemoved ? undefined : itemForm.imageUrl,
        });
        savedId = created.id;
        onToast('Elemento aggiunto all’inventario');
      }
      if (itemImagePending) {
        const fd = new FormData();
        fd.append('image', itemImagePending);
        await api.uploadItemImage(savedId, fd);
      }
      setItemImagePending(null);
      setItemImageRemoved(false);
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
      <div className="flex flex-wrap items-center justify-between gap-4 border-b ui-border pb-3">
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
                    ? 'ui-accent-btn'
                    : 'ui-muted hover:text-[var(--ink)] hover:ui-surface-muted'
                }`}
              >
                <CollectionIcon name={col.icon} className="w-4 h-4 shrink-0" />
                <span>{col.name}</span>
                <span className={`font-mono text-xs tabular-nums ${active ? 'text-white/70' : 'ui-subtle'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={openNewCollectionModal}
          className="px-3.5 py-2 text-sm font-medium ui-accent-text hover:ui-accent-soft rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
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
          <div className="ui-surface border rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
            <div className={`${currentCol.coverImageUrl ? 'lg:col-span-8' : 'lg:col-span-12'} p-6 flex flex-col justify-between gap-4`}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <CollectionIcon name={currentCol.icon} className="w-5 h-5 ui-accent-text shrink-0" />
                    <h2 className="text-xl font-semibold ui-ink">{currentCol.name}</h2>
                  </div>
                  <p className="mt-1.5 text-sm ui-muted max-w-2xl">
                    {currentCol.description || 'Inventario personalizzato.'}
                  </p>
                  <p className="mt-2 text-xs ui-subtle tabular-nums">
                    {filteredItems.length} voci · {totalQty} unità totali · {currentCol.fields.length} campi personalizzati
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const picked = e.target.files?.[0];
                      if (picked) handleUploadCoverDirect(currentCol.id, picked);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingCover}
                    onClick={() => coverInputRef.current?.click()}
                    className="px-3 py-2 text-xs font-medium ui-muted border ui-border ui-row-hover rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    {uploadingCover ? 'Caricamento...' : currentCol.coverImageUrl ? 'Cambia immagine' : 'Carica immagine'}
                  </button>
                  {currentCol.coverImageUrl && (
                    <button
                      type="button"
                      disabled={uploadingCover}
                      onClick={() => handleRemoveCoverDirect(currentCol.id)}
                      className="px-3 py-2 text-xs font-medium ui-danger border border-red-500/30 hover:bg-red-500/10 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Rimuovi immagine
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditCollectionModal(currentCol)}
                    className="px-3 py-2 text-xs font-medium ui-muted border ui-border ui-row-hover rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    Personalizza campi
                  </button>
                  <button
                    type="button"
                    onClick={() => exportCollectionToCSV(currentCol, filteredItems, db.rooms)}
                    className="px-3 py-2 text-xs font-medium ui-muted border ui-border ui-row-hover rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Esporta CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteColTarget(currentCol)}
                    aria-label={`Elimina inventario ${currentCol.name}`}
                    title="Elimina inventario"
                    className="px-3 py-2 text-xs font-medium ui-danger border border-red-500/30 hover:bg-red-500/10 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Elimina
                  </button>
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    className="px-3 py-2 text-xs font-medium ui-muted border ui-border ui-row-hover rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <ScanBarcode className="w-3.5 h-3.5" />
                    Scansiona barcode
                  </button>
                  <button
                    type="button"
                    onClick={openNewItemModal}
                    className="px-4 py-2 text-xs font-medium ui-accent-btn rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Aggiungi elemento
                  </button>
                </div>
              </div>
            </div>

            {currentCol.coverImageUrl && (
              <div className="lg:col-span-4 relative min-h-[150px] ui-surface-muted border-t lg:border-t-0 lg:border-l ui-border group">
                <img
                  src={isSafeHref(currentCol.coverImageUrl) ? currentCol.coverImageUrl : undefined}
                  alt={currentCol.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  disabled={uploadingCover}
                  onClick={() => handleRemoveCoverDirect(currentCol.id)}
                  aria-label="Rimuovi immagine di copertina"
                  title="Rimuovi immagine di copertina"
                  className="transition-colors absolute top-2.5 right-2.5 p-1.5 rounded-md bg-[#151311]/70 text-white hover:bg-[#9E2A2B] disabled:opacity-60"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Filter bar */}
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 ui-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Cerca in ${currentCol.name.toLowerCase()}...`}
                className="w-full pl-9 pr-3 py-2 text-sm ui-surface border rounded-lg focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <select
              value={roomFilter}
              onChange={(e) => setRoomFilter(e.target.value)}
              className="px-3 py-2 text-sm ui-surface border rounded-lg focus:outline-none focus:border-[var(--accent)] sm:w-56"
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
            <div className="ui-surface border rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b ui-border ui-surface-muted">
                      <th className="py-3 px-4 text-xs font-semibold ui-muted whitespace-nowrap">Nome</th>
                      {visibleFields.map((f) => (
                        <th key={f.id} className={`py-3 px-4 text-xs font-semibold ui-muted whitespace-nowrap ${f.type === 'number' ? 'text-right' : ''}`}>
                          {f.label}{f.unit ? ` (${f.unit})` : ''}
                        </th>
                      ))}
                      <th className="py-3 px-4 text-xs font-semibold ui-muted whitespace-nowrap">Posizione</th>
                      <th className="py-3 px-4 text-xs font-semibold ui-muted text-right whitespace-nowrap">Q.tà</th>
                      <th className="py-3 px-4 text-xs font-semibold ui-muted text-right whitespace-nowrap">Azioni</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y ui-divider">
                    {filteredItems.map((item) => (
                      <tr key={item.id} className="hover:ui-surface-muted transition-colors">
                        <td className="py-3 px-4 min-w-[220px]">
                          <div className="flex items-start gap-3">
                            {item.imageUrl && isSafeHref(item.imageUrl) && (
                              <img
                                src={item.imageUrl}
                                alt={item.name}
                                referrerPolicy="no-referrer"
                                className="w-9 h-12 rounded object-cover border ui-border shrink-0 ui-surface-muted"
                              />
                            )}
                            <div className="min-w-0">
                              <p className="text-sm font-medium ui-ink">{item.name}</p>
                              {(item.valueEur !== undefined || (item.documentIds && item.documentIds.length > 0)) && (
                                <div className="mt-0.5 text-xs ui-subtle flex flex-wrap items-center gap-2 tabular-nums">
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
                                        className="inline-flex items-center gap-1 ui-accent-text hover:underline"
                                      >
                                        <FileText className="w-3 h-3" />
                                        {doc.title}
                                      </a>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                        {visibleFields.map((f) => {
                          const v = item.fields[f.key];
                          if (f.type === 'boolean') {
                            return (
                              <td key={f.id} className="py-3 px-4 text-sm ui-muted whitespace-nowrap">
                                {v ? 'Sì' : 'No'}
                              </td>
                            );
                          }
                          if (f.type === 'url' && typeof v === 'string' && isSafeHref(v)) {
                            return (
                              <td key={f.id} className="py-3 px-4 text-sm whitespace-nowrap">
                                <a href={v} target="_blank" rel="noopener noreferrer" className="ui-accent-text hover:underline inline-flex items-center gap-1">
                                  Apri <ExternalLink className="w-3 h-3" />
                                </a>
                              </td>
                            );
                          }
                          if (f.type === 'date' && typeof v === 'string') {
                            return (
                              <td key={f.id} className="py-3 px-4 text-sm ui-muted whitespace-nowrap tabular-nums">
                                {formatDateIT(v)}
                              </td>
                            );
                          }
                          return (
                            <td
                              key={f.id}
                              className={`py-3 px-4 text-sm ui-muted whitespace-nowrap ${
                                f.type === 'number' ? 'text-right font-mono tabular-nums' : ''
                              }`}
                            >
                              {v !== undefined && v !== '' ? `${v}${f.unit ? ` ${f.unit}` : ''}` : '—'}
                            </td>
                          );
                        })}

                        <td className="py-3 px-4 text-xs ui-subtle whitespace-nowrap">
                          {(() => {
                            const rName = item.roomId ? roomMap.get(item.roomId) : undefined;
                            const cnt = item.storageContainerId ? containerMap.get(item.storageContainerId) : undefined;
                            if (!rName && !cnt && !item.storagePosition) return '—';
                            return (
                              <div className="space-y-0.5">
                                {rName && <p className="text-sm ui-muted">{rName}</p>}
                                {(cnt || item.storagePosition) && (
                                  <p className="text-xs ui-subtle flex items-center gap-1">
                                    {cnt && onOpenContainer ? (
                                      <button
                                        type="button"
                                        onClick={() => onOpenContainer(cnt.id)}
                                        className="ui-accent-text hover:underline font-medium"
                                      >
                                        {cnt.name}
                                      </button>
                                    ) : cnt ? (
                                      <span className="ui-muted">{cnt.name}</span>
                                    ) : null}
                                    {cnt && item.storagePosition && <span aria-hidden="true">·</span>}
                                    {item.storagePosition && <span>{item.storagePosition}</span>}
                                  </p>
                                )}
                              </div>
                            );
                          })()}
                        </td>

                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5 font-mono tabular-nums text-sm">
                            <button
                              type="button"
                              onClick={() => handleQuickQuantity(item, -1)}
                              aria-label="Riduci quantità"
                              className="w-6 h-6 rounded border ui-border ui-muted ui-row-hover inline-flex items-center justify-center"
                            >
                              −
                            </button>
                            <span className="w-6 text-center ui-ink">{item.quantity}</span>
                            <button
                              type="button"
                              onClick={() => handleQuickQuantity(item, 1)}
                              aria-label="Aumenta quantità"
                              className="w-6 h-6 rounded border ui-border ui-muted ui-row-hover inline-flex items-center justify-center"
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
                              className="p-1.5 ui-subtle hover:text-[var(--ink)] ui-row-hover rounded-md"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(item)}
                              aria-label={`Elimina ${item.name}`}
                              className="p-1.5 ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/15 rounded-md"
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
              <label className="block text-xs font-medium ui-muted mb-1">Nome inventario *</label>
              <input
                type="text"
                required
                value={colForm.name}
                onChange={(e) => setColForm({ ...colForm, name: e.target.value })}
                placeholder="es. Ricambi moto, Cantina vini, Cavi e rete"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div className="sm:col-span-6">
              <label className="block text-xs font-medium ui-muted mb-1">Icona</label>
              <select
                value={colForm.icon}
                onChange={(e) => setColForm({ ...colForm, icon: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)] focus:outline-none focus:border-[var(--accent)]"
              >
                {Object.entries(COLLECTION_ICONS).map(([key, meta]) => (
                  <option key={key} value={key}>{meta.label}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-12">
              <label className="block text-xs font-medium ui-muted mb-1">Descrizione</label>
              <input
                type="text"
                value={colForm.description}
                onChange={(e) => setColForm({ ...colForm, description: e.target.value })}
                placeholder="Breve descrizione di ciò che archivi in questo inventario"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div className="sm:col-span-12">
              <label className="block text-xs font-medium ui-muted mb-1.5">Immagine di copertina (opzionale)</label>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={(e) => setCoverFilePending(e.target.files?.[0] || null)}
                  className="text-xs ui-muted file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-[var(--accent-soft)] file:text-[var(--accent-ink)]"
                />
                {coverFilePending && (
                  <button
                    type="button"
                    onClick={() => setCoverFilePending(null)}
                    className="text-xs ui-subtle hover:ui-ink hover:underline"
                  >
                    Annulla selezione
                  </button>
                )}
                {editingCol?.coverImageUrl && !coverFilePending && (
                  <button
                    type="button"
                    disabled={uploadingCover}
                    onClick={() => handleRemoveCoverDirect(editingCol.id)}
                    className="text-xs ui-danger hover:underline disabled:opacity-60"
                  >
                    Rimuovi immagine attuale
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="border-t ui-border pt-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-semibold ui-ink">Campi personalizzati</h3>
                <p className="text-xs ui-subtle">Ogni campo diventa automaticamente una colonna e una voce del modulo di inserimento.</p>
              </div>
              <button
                type="button"
                onClick={addBuilderField}
                className="px-3 py-1.5 text-xs font-medium ui-accent-soft hover:opacity-90 rounded-md inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Aggiungi campo
              </button>
            </div>

            <div className="space-y-3">
              {colForm.fields.map((field, index) => (
                <div key={field.id} className="p-3.5 ui-surface-muted border ui-border rounded-md grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                  <div className="sm:col-span-4">
                    <label className="block text-xs ui-subtle mb-1">Etichetta</label>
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
                      className="w-full px-2.5 py-1.5 text-sm ui-surface border rounded-lg"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs ui-subtle mb-1">Tipo</label>
                    <select
                      value={field.type}
                      onChange={(e) => {
                        const val = e.target.value as FieldType;
                        setColForm((prev) => ({
                          ...prev,
                          fields: prev.fields.map((f, i) => (i === index ? { ...f, type: val } : f)),
                        }));
                      }}
                      className="w-full px-2.5 py-1.5 text-sm ui-surface border rounded-lg"
                    >
                      {Object.entries(FIELD_TYPE_LABELS).map(([k, l]) => (
                        <option key={k} value={k}>{l}</option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs ui-subtle mb-1">Unità</label>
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
                      className="w-full px-2.5 py-1.5 text-sm ui-surface border rounded-lg"
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-center gap-2 pb-1.5">
                    <label className="inline-flex items-center gap-1.5 text-xs ui-muted cursor-pointer">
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
                      className="p-1.5 ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/15 rounded-md"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {field.type === 'select' && (
                    <div className="sm:col-span-12">
                      <label className="block text-xs ui-subtle mb-1">Opzioni (separate da virgola)</label>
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
                        className="w-full px-2.5 py-1.5 text-sm ui-surface border rounded-lg"
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t ui-border">
            <div>
              {editingCol && (
                <button
                  type="button"
                  onClick={() => setDeleteColTarget(editingCol)}
                  className="px-3 py-2 text-xs font-medium ui-danger hover:bg-red-500/15 rounded-md inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Elimina intero inventario
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setColModalOpen(false)}
                className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
              >
                Annulla
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md"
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
              <div className="sm:col-span-6">
                <label className="block text-xs font-medium ui-muted mb-1">Nome elemento *</label>
                <input
                  type="text"
                  required
                  value={itemForm.name}
                  onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="sm:col-span-6">
                <label className="block text-xs font-medium ui-muted mb-1">Stanza</label>
                <select
                  value={itemForm.roomId}
                  onChange={(e) => {
                    const nextRoom = e.target.value;
                    const currCnt = itemForm.storageContainerId ? containerMap.get(itemForm.storageContainerId) : undefined;
                    setItemForm((prev) => ({
                      ...prev,
                      roomId: nextRoom,
                      storageContainerId:
                        nextRoom && currCnt?.roomId && currCnt.roomId !== nextRoom ? '' : prev.storageContainerId,
                    }));
                  }}
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)] focus:outline-none focus:border-[var(--accent)]"
                >
                  <option value="">Nessuna stanza</option>
                  {db.rooms.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-7">
                <label className="block text-xs font-medium ui-muted mb-1">Contenitore / Mobile (armadio, libreria, scaffale...)</label>
                <select
                  value={itemForm.storageContainerId}
                  onChange={(e) => {
                    const nextCntId = e.target.value;
                    const cntObj = nextCntId ? containerMap.get(nextCntId) : undefined;
                    setItemForm((prev) => ({
                      ...prev,
                      storageContainerId: nextCntId,
                      roomId: cntObj?.roomId || prev.roomId,
                    }));
                  }}
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)] focus:outline-none focus:border-[var(--accent)]"
                >
                  <option value="">Nessun contenitore</option>
                  {containers
                    .filter((c) => !itemForm.roomId || !c.roomId || c.roomId === itemForm.roomId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.type}{c.roomId ? ` · ${roomMap.get(c.roomId) || ''}` : ''})
                      </option>
                    ))}
                </select>
              </div>
              <div className="sm:col-span-5">
                <label className="block text-xs font-medium ui-muted mb-1">Ripiano / Posizione esatta</label>
                <input
                  type="text"
                  value={itemForm.storagePosition}
                  onChange={(e) => setItemForm({ ...itemForm, storagePosition: e.target.value })}
                  placeholder="es. Ripiano 2, Anta destra"
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-xs font-medium ui-muted mb-1">Quantità</label>
                <input
                  type="number"
                  min="0"
                  value={itemForm.quantity}
                  onChange={(e) => setItemForm({ ...itemForm, quantity: e.target.value })}
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-xs font-medium ui-muted mb-1">Valore unitario (€)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={itemForm.valueEur}
                  onChange={(e) => setItemForm({ ...itemForm, valueEur: e.target.value })}
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-xs font-medium ui-muted mb-1">Data acquisto</label>
                <input
                  type="date"
                  value={itemForm.purchaseDate}
                  onChange={(e) => setItemForm({ ...itemForm, purchaseDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            {currentCol.fields.length > 0 && (
              <div className="border-t ui-border pt-4">
                <h3 className="text-xs font-semibold ui-subtle mb-3">Dettagli {currentCol.name}</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {currentCol.fields.map((f) => {
                    const val = itemForm.fields[f.key];
                    if (f.type === 'select') {
                      return (
                        <div key={f.id}>
                          <label className="block text-xs font-medium ui-muted mb-1">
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
                            className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)] focus:outline-none focus:border-[var(--accent)]"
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
                        <label key={f.id} className="flex items-center gap-2 pt-5 text-sm ui-ink cursor-pointer">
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
                        <label className="block text-xs font-medium ui-muted mb-1">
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
                          className={`w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)] ${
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
              <div className="border-t ui-border pt-4">
                <label className="block text-xs font-medium ui-muted mb-2">Collega manuali o documenti</label>
                <div className="max-h-28 overflow-y-auto space-y-1.5 border ui-border rounded-md p-2.5 ui-surface-muted">
                  {db.documents.map((doc) => {
                    const checked = itemForm.documentIds.includes(doc.id);
                    return (
                      <label key={doc.id} className="flex items-center gap-2 text-xs ui-muted cursor-pointer">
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

            <div className="border-t ui-border pt-4">
              <label className="block text-xs font-medium ui-muted mb-1.5">Copertina / immagine elemento (opzionale)</label>
              <div className="flex flex-wrap items-center gap-3">
                {!itemImageRemoved && !itemImagePending && itemForm.imageUrl && isSafeHref(itemForm.imageUrl) && (
                  <img
                    src={itemForm.imageUrl}
                    alt={itemForm.name || 'Copertina'}
                    referrerPolicy="no-referrer"
                    className="w-10 h-14 rounded object-cover border ui-border ui-surface-muted shrink-0"
                  />
                )}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={(e) => {
                    const picked = e.target.files?.[0] || null;
                    setItemImagePending(picked);
                    if (picked) setItemImageRemoved(false);
                  }}
                  className="text-xs ui-muted file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-[var(--accent-soft)] file:text-[var(--accent-ink)]"
                />
                {(itemImagePending || (itemForm.imageUrl && !itemImageRemoved)) && (
                  <button
                    type="button"
                    onClick={() => {
                      setItemImagePending(null);
                      setItemImageRemoved(true);
                    }}
                    className="text-xs ui-danger hover:underline"
                  >
                    Rimuovi immagine
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Note</label>
              <textarea
                rows={2}
                value={itemForm.notes}
                onChange={(e) => setItemForm({ ...itemForm, notes: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
              >
                Annulla
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md"
              >
                Salva elemento
              </button>
            </div>
          </form>
        </Modal>
      )}

      {currentCol && (
        <BarcodeScannerModal
          open={scannerOpen}
          collectionName={currentCol.name}
          defaultKind={inferDefaultLookupKind(currentCol)}
          onClose={() => setScannerOpen(false)}
          onSelect={handleBarcodeResultSelected}
          onToast={onToast}
        />
      )}

      {/* Delete Collection Confirmation Modal */}
      <Modal
        open={Boolean(deleteColTarget)}
        onClose={() => {
          if (!deletingCol) setDeleteColTarget(null);
        }}
        title="Elimina inventario"
        subtitle={
          deleteColTarget
            ? `Stai per eliminare l'inventario “${deleteColTarget.name}”.`
            : undefined
        }
        width="md"
      >
        {deleteColTarget && (() => {
          const count = db.items.filter((i) => i.collectionId === deleteColTarget.id).length;
          return (
            <div className="space-y-4">
              {count > 0 ? (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-sm ui-danger">
                  Verranno eliminate anche{' '}
                  <span className="font-semibold">
                    {count} {count === 1 ? 'voce' : 'voci'}
                  </span>{' '}
                  contenute in questo inventario. Eventuali documenti collegati resteranno in archivio (solo scollegati).
                </div>
              ) : (
                <p className="text-sm ui-muted">
                  Questo inventario non contiene voci. Verrà rimossa anche l’eventuale immagine di copertina caricata.
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t ui-border">
                <button
                  type="button"
                  disabled={deletingCol}
                  onClick={() => setDeleteColTarget(null)}
                  className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
                >
                  Annulla
                </button>
                <button
                  type="button"
                  disabled={deletingCol}
                  onClick={() => handleDeleteCollection(deleteColTarget)}
                  className="px-4 py-2 text-sm font-medium bg-[#9E2A2B] hover:bg-[#822223] text-white rounded-md disabled:opacity-60 inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-4 h-4" />
                  {deletingCol ? 'Eliminazione...' : 'Elimina inventario'}
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}
