import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowRight,
  BookOpen,
  Box,
  CornerDownRight,
  ImagePlus,
  Layers,
  LayoutGrid,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { DimoraDatabase, InventoryItem, StorageContainer, StorageContainerType } from '../types';
import { api } from '../lib/api';
import { isSafeHref } from '../lib/format';
import { Drawer, Modal } from './ui/Modal';
import { EmptyState } from './ui/EmptyState';

export const CONTAINER_TYPES: StorageContainerType[] = [
  'Armadio',
  'Libreria',
  'Scaffale',
  'Mensola',
  'Cassettiera',
  'Box / Scatola',
  'Credenza',
  'Ripostiglio',
  'Altro',
];

function getContainerIcon(type: StorageContainerType) {
  switch (type) {
    case 'Libreria':
      return BookOpen;
    case 'Scaffale':
    case 'Mensola':
      return Layers;
    case 'Cassettiera':
      return LayoutGrid;
    case 'Box / Scatola':
      return Box;
    case 'Armadio':
    case 'Credenza':
    case 'Ripostiglio':
      return Archive;
    default:
      return Package;
  }
}

interface ContainersPanelProps {
  db: DimoraDatabase;
  initialContainerId?: string;
  initialCreateRoomId?: string | null;
  onClearInitialCreate?: () => void;
  onNavigateToInventory?: (collectionId: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

export function ContainersPanel({
  db,
  initialContainerId,
  initialCreateRoomId,
  onClearInitialCreate,
  onNavigateToInventory,
  onRefresh,
  onToast,
}: ContainersPanelProps) {
  const [search, setSearch] = useState('');
  const [roomFilter, setRoomFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [activeContainerId, setActiveContainerId] = useState<string | null>(initialContainerId || null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StorageContainer | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [pendingImage, setPendingImage] = useState<File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const cardUploadRef = useRef<HTMLInputElement>(null);
  const cardUploadTargetRef = useRef<string | null>(null);

  const [form, setForm] = useState<{
    name: string;
    type: StorageContainerType;
    roomId: string;
    parentContainerId: string;
    dimensions: string;
    notes: string;
  }>({
    name: '',
    type: 'Armadio',
    roomId: '',
    parentContainerId: '',
    dimensions: '',
    notes: '',
  });

  const containers = useMemo(() => db.storageContainers || [], [db.storageContainers]);
  const roomMap = useMemo(() => new Map(db.rooms.map((r) => [r.id, r.name])), [db.rooms]);
  const containerMap = useMemo(() => new Map(containers.map((c) => [c.id, c])), [containers]);
  const collectionMap = useMemo(() => new Map(db.collections.map((c) => [c.id, c])), [db.collections]);

  useEffect(() => {
    if (initialContainerId && containerMap.has(initialContainerId)) {
      setActiveContainerId(initialContainerId);
    }
  }, [initialContainerId, containerMap]);

  useEffect(() => {
    if (initialCreateRoomId !== undefined && initialCreateRoomId !== null) {
      openNewModal(initialCreateRoomId);
      onClearInitialCreate?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCreateRoomId]);

  useEffect(() => {
    if (!pendingImage) {
      setPendingPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(pendingImage);
    setPendingPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [pendingImage]);

  const getDescendantIds = (rootId: string): Set<string> => {
    const result = new Set<string>();
    const stack = [rootId];
    while (stack.length > 0) {
      const curr = stack.pop()!;
      for (const c of containers) {
        if (c.parentContainerId === curr && !result.has(c.id)) {
          result.add(c.id);
          stack.push(c.id);
        }
      }
    }
    return result;
  };

  const getContainerItems = (containerId: string, includeChildren: boolean): Array<{ item: InventoryItem; viaChild?: string }> => {
    const direct = db.items
      .filter((i) => i.storageContainerId === containerId)
      .map((item) => ({ item }));
    if (!includeChildren) return direct;
    const descIds = getDescendantIds(containerId);
    const nested = db.items
      .filter((i) => i.storageContainerId && descIds.has(i.storageContainerId))
      .map((item) => ({
        item,
        viaChild: item.storageContainerId ? containerMap.get(item.storageContainerId)?.name : undefined,
      }));
    return [...direct, ...nested];
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return containers.filter((c) => {
      if (roomFilter && c.roomId !== roomFilter) return false;
      if (typeFilter && c.type !== typeFilter) return false;
      if (!q) return true;
      const roomName = c.roomId ? roomMap.get(c.roomId) || '' : '';
      const parentName = c.parentContainerId ? containerMap.get(c.parentContainerId)?.name || '' : '';
      return `${c.name} ${c.type} ${roomName} ${parentName} ${c.dimensions || ''} ${c.notes || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [containers, roomFilter, typeFilter, search, roomMap, containerMap]);

  const activeContainer = activeContainerId ? containerMap.get(activeContainerId) || null : null;
  const activeChildren = activeContainer
    ? containers.filter((c) => c.parentContainerId === activeContainer.id)
    : [];
  const activeItems = activeContainer ? getContainerItems(activeContainer.id, true) : [];

  const availableParents = useMemo(() => {
    if (!editing) return containers;
    const blocked = getDescendantIds(editing.id);
    blocked.add(editing.id);
    return containers.filter((c) => !blocked.has(c.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containers, editing]);

  const openNewModal = (presetRoomId?: string) => {
    setEditing(null);
    setPendingImage(null);
    setForm({
      name: '',
      type: 'Armadio',
      roomId: presetRoomId || roomFilter || '',
      parentContainerId: '',
      dimensions: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (c: StorageContainer) => {
    setEditing(c);
    setPendingImage(null);
    setForm({
      name: c.name,
      type: c.type,
      roomId: c.roomId || '',
      parentContainerId: c.parentContainerId || '',
      dimensions: c.dimensions || '',
      notes: c.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        type: form.type,
        roomId: form.roomId || undefined,
        parentContainerId: form.parentContainerId || undefined,
        dimensions: form.dimensions.trim() || undefined,
        notes: form.notes.trim() || undefined,
        imageUrl: editing?.imageUrl,
      };
      let targetId = editing?.id;
      if (editing) {
        await api.updateStorageContainer(editing.id, payload);
        onToast('Contenitore aggiornato');
      } else {
        const created = await api.createStorageContainer(payload);
        targetId = created.id;
        onToast(`"${created.name}" aggiunto`);
      }
      if (pendingImage && targetId) {
        const fd = new FormData();
        fd.append('image', pendingImage);
        await api.uploadStorageContainerImage(targetId, fd);
      }
      setPendingImage(null);
      await onRefresh();
      setModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio contenitore', 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleDirectUpload = async (containerId: string, file?: File) => {
    if (!file) return;
    setUploadingId(containerId);
    try {
      const fd = new FormData();
      fd.append('image', file);
      await api.uploadStorageContainerImage(containerId, fd);
      await onRefresh();
      onToast('Immagine aggiornata');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore caricamento immagine', 'err');
    } finally {
      setUploadingId(null);
    }
  };

  const handleRemoveImage = async (containerId: string) => {
    setUploadingId(containerId);
    try {
      await api.deleteStorageContainerImage(containerId);
      await onRefresh();
      setEditing((prev) => (prev && prev.id === containerId ? { ...prev, imageUrl: undefined } : prev));
      onToast('Immagine rimossa');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore rimozione immagine', 'err');
    } finally {
      setUploadingId(null);
    }
  };

  const handleDelete = async (c: StorageContainer) => {
    try {
      await api.deleteStorageContainer(c.id);
      if (activeContainerId === c.id) setActiveContainerId(null);
      await onRefresh();
      onToast(`"${c.name}" eliminato`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione contenitore', 'err');
    }
  };

  const modalImagePreview = pendingPreviewUrl || (editing?.imageUrl && isSafeHref(editing.imageUrl) ? editing.imageUrl : null);

  return (
    <div className="space-y-6">
      {/* Shared hidden file picker for quick image uploads from cards/drawer */}
      <input
        ref={cardUploadRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          const targetId = cardUploadTargetRef.current;
          if (picked && targetId) handleDirectUpload(targetId, picked);
          e.target.value = '';
          cardUploadTargetRef.current = null;
        }}
      />

      {/* Filter & Action Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row flex-1 gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 ui-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cerca armadio, libreria, mensola o stanza..."
              className="w-full pl-9 pr-3 py-2 text-sm ui-surface border rounded-lg focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
          <select
            value={roomFilter}
            onChange={(e) => setRoomFilter(e.target.value)}
            className="px-3 py-2 text-sm ui-surface border rounded-lg sm:w-52"
          >
            <option value="">Tutte le stanze</option>
            {db.rooms.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 text-sm ui-surface border rounded-lg sm:w-48"
          >
            <option value="">Tutte le tipologie</option>
            {CONTAINER_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => openNewModal()}
          className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start lg:self-auto"
        >
          <Plus className="w-4 h-4" />
          Nuovo contenitore
        </button>
      </div>

      {/* Cards Grid */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<Archive className="w-8 h-8" />}
          title="Nessun contenitore o arredo trovato"
          description="Registra armadi, librerie, scaffali, mensole o box con foto per sapere sempre dove sono conservati gli oggetti delle collezioni."
          actionLabel="Aggiungi contenitore"
          onAction={() => openNewModal()}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-5">
          {filtered.map((c) => {
            const Icon = getContainerIcon(c.type);
            const roomName = c.roomId ? roomMap.get(c.roomId) : undefined;
            const parent = c.parentContainerId ? containerMap.get(c.parentContainerId) : undefined;
            const childrenCount = containers.filter((ch) => ch.parentContainerId === c.id).length;
            const allStored = getContainerItems(c.id, true);
            const totalUnits = allStored.reduce((sum, entry) => sum + entry.item.quantity, 0);
            const safeImg = c.imageUrl && isSafeHref(c.imageUrl) ? c.imageUrl : undefined;
            const isUploading = uploadingId === c.id;

            return (
              <article
                key={c.id}
                className="ui-surface border rounded-xl overflow-hidden flex flex-col group transition-shadow hover:shadow-md"
              >
                {/* Photo / Placeholder Header */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setActiveContainerId(c.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveContainerId(c.id);
                    }
                  }}
                  className="relative aspect-[16/10] ui-surface-muted border-b ui-border overflow-hidden cursor-pointer flex items-center justify-center"
                >
                  {safeImg ? (
                    <img
                      src={safeImg}
                      alt={c.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1.5 ui-subtle">
                      <Icon className="w-8 h-8 opacity-65" />
                      <span className="text-[11px]">Nessuna foto</span>
                    </div>
                  )}

                  {/* Hover quick upload/remove controls */}
                  <div
                    className="absolute top-2.5 right-2.5 flex items-center gap-1.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      disabled={isUploading}
                      aria-label={safeImg ? `Cambia immagine di ${c.name}` : `Carica immagine di ${c.name}`}
                      onClick={() => {
                        cardUploadTargetRef.current = c.id;
                        cardUploadRef.current?.click();
                      }}
                      className="px-2 py-1 rounded-md text-[11px] font-medium bg-[#151311]/75 text-white hover:bg-[#151311]/90 inline-flex items-center gap-1"
                    >
                      <ImagePlus className="w-3 h-3" />
                      {isUploading ? '...' : safeImg ? 'Cambia' : 'Foto'}
                    </button>
                    {safeImg && (
                      <button
                        type="button"
                        disabled={isUploading}
                        aria-label={`Rimuovi immagine di ${c.name}`}
                        onClick={() => handleRemoveImage(c.id)}
                        className="p-1.5 rounded-md bg-[#151311]/75 text-white hover:bg-[#9E2A2B]"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Card Body */}
                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium ui-accent-text">{c.type}</p>
                        <button
                          type="button"
                          onClick={() => setActiveContainerId(c.id)}
                          className="mt-0.5 text-base font-semibold ui-ink hover:text-[var(--accent-ink)] text-left truncate block w-full"
                        >
                          {c.name}
                        </button>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditModal(c)}
                          aria-label={`Modifica ${c.name}`}
                          className="p-1.5 ui-subtle hover:text-[var(--ink)] ui-row-hover rounded-md"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(c)}
                          aria-label={`Elimina ${c.name}`}
                          className="p-1.5 ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/15 rounded-md"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs ui-subtle flex flex-wrap items-center gap-1">
                      <span>{roomName || 'Senza stanza'}</span>
                      {parent && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <CornerDownRight className="w-3 h-3" />
                            {parent.name}
                          </span>
                        </>
                      )}
                    </p>

                    {c.dimensions && (
                      <p className="text-[11px] font-mono ui-subtle">{c.dimensions}</p>
                    )}

                    {c.notes && (
                      <p className="text-xs ui-muted line-clamp-2 pt-1 leading-relaxed">{c.notes}</p>
                    )}
                  </div>

                  <div className="pt-3 border-t ui-border flex items-center justify-between text-xs ui-subtle tabular-nums">
                    <span>
                      {allStored.length} {allStored.length === 1 ? 'voce' : 'voci'}
                      {totalUnits !== allStored.length ? ` (${totalUnits} unità)` : ''}
                      {childrenCount > 0 ? ` · ${childrenCount} interni` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveContainerId(c.id)}
                      className="font-medium ui-accent-text hover:underline inline-flex items-center gap-1"
                    >
                      Apri
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Container Detail Drawer */}
      <Drawer
        open={Boolean(activeContainer)}
        onClose={() => setActiveContainerId(null)}
        title={activeContainer?.name || ''}
        subtitle={
          activeContainer
            ? [
                activeContainer.type,
                activeContainer.roomId ? roomMap.get(activeContainer.roomId) : 'Senza stanza',
                activeContainer.dimensions,
              ]
                .filter(Boolean)
                .join(' · ')
            : ''
        }
      >
        {activeContainer && (
          <div className="space-y-6">
            {/* Image preview with upload / remove */}
            <div className="space-y-2">
              <div className="relative rounded-xl overflow-hidden border ui-border ui-surface-muted aspect-[16/10] flex items-center justify-center">
                {activeContainer.imageUrl && isSafeHref(activeContainer.imageUrl) ? (
                  <img
                    src={activeContainer.imageUrl}
                    alt={activeContainer.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1.5 ui-subtle">
                    <ImagePlus className="w-7 h-7 opacity-60" />
                    <span className="text-xs">Nessuna foto caricata</span>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={uploadingId === activeContainer.id}
                  onClick={() => {
                    cardUploadTargetRef.current = activeContainer.id;
                    cardUploadRef.current?.click();
                  }}
                  className="px-3 py-1.5 text-xs font-medium ui-accent-btn rounded-md inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  {activeContainer.imageUrl ? 'Sostituisci immagine' : 'Carica immagine'}
                </button>
                {activeContainer.imageUrl && (
                  <button
                    type="button"
                    disabled={uploadingId === activeContainer.id}
                    onClick={() => handleRemoveImage(activeContainer.id)}
                    className="px-3 py-1.5 text-xs font-medium ui-danger border ui-border hover:bg-red-500/10 rounded-md"
                  >
                    Rimuovi
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openEditModal(activeContainer)}
                  className="px-3 py-1.5 text-xs font-medium ui-muted border ui-border ui-row-hover rounded-md ml-auto"
                >
                  Modifica dettagli
                </button>
              </div>
            </div>

            {activeContainer.parentContainerId && (
              <div className="text-xs ui-subtle flex items-center gap-1.5">
                <CornerDownRight className="w-3.5 h-3.5" />
                <span>Contenuto in</span>
                <button
                  type="button"
                  onClick={() => setActiveContainerId(activeContainer.parentContainerId || null)}
                  className="font-medium ui-accent-text hover:underline"
                >
                  {containerMap.get(activeContainer.parentContainerId)?.name || 'Contenitore'}
                </button>
              </div>
            )}

            {activeContainer.notes && (
              <p className="text-sm ui-muted leading-relaxed">{activeContainer.notes}</p>
            )}

            {/* Nested child containers */}
            {activeChildren.length > 0 && (
              <div className="border-t ui-border pt-4">
                <h3 className="text-xs font-semibold ui-subtle mb-3">
                  Contenitori interni ({activeChildren.length})
                </h3>
                <div className="space-y-2">
                  {activeChildren.map((child) => {
                    const ChildIcon = getContainerIcon(child.type);
                    const count = getContainerItems(child.id, true).length;
                    return (
                      <button
                        key={child.id}
                        type="button"
                        onClick={() => setActiveContainerId(child.id)}
                        className="w-full p-2.5 ui-surface-muted border ui-border rounded-lg flex items-center justify-between gap-2 text-left hover:border-[var(--accent)]/50 transition-colors"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <ChildIcon className="w-4 h-4 ui-accent-text shrink-0" />
                          <span className="min-w-0">
                            <span className="text-sm font-medium ui-ink block truncate">{child.name}</span>
                            <span className="text-xs ui-subtle">{child.type}</span>
                          </span>
                        </span>
                        <span className="text-xs font-mono tabular-nums ui-subtle shrink-0">
                          {count} {count === 1 ? 'voce' : 'voci'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Stored Inventory Items */}
            <div className="border-t ui-border pt-4">
              <h3 className="text-xs font-semibold ui-subtle mb-3">
                Oggetti conservati qui ({activeItems.length})
              </h3>
              {activeItems.length === 0 ? (
                <p className="text-xs ui-subtle">
                  Nessun oggetto assegnato a questo contenitore. Puoi collegarli modificando un elemento nella sezione <strong>Inventari</strong>.
                </p>
              ) : (
                <div className="divide-y ui-divider">
                  {activeItems.map(({ item, viaChild }) => {
                    const col = collectionMap.get(item.collectionId);
                    return (
                      <div key={item.id} className="py-2.5 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium ui-ink truncate">{item.name}</p>
                          <p className="text-xs ui-subtle mt-0.5 flex flex-wrap items-center gap-1.5">
                            {col && onNavigateToInventory ? (
                              <button
                                type="button"
                                onClick={() => onNavigateToInventory(col.id)}
                                className="ui-accent-text hover:underline font-medium"
                              >
                                {col.name}
                              </button>
                            ) : (
                              <span>{col?.name || 'Inventario'}</span>
                            )}
                            {viaChild && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{viaChild}</span>
                              </>
                            )}
                            {item.storagePosition && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="ui-muted">{item.storagePosition}</span>
                              </>
                            )}
                          </p>
                        </div>
                        <span className="text-xs font-mono tabular-nums ui-subtle shrink-0">
                          x{item.quantity}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {/* Add / Edit Container Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Modifica "${editing.name}"` : 'Nuovo contenitore o arredo'}
        subtitle="Aggiungi armadi, librerie, scaffali, mensole o scatole e carica una foto per riconoscerli subito."
        width="md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Nome *</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="es. Libreria Billy, Armadio ingresso"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Tipologia *</label>
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value as StorageContainerType })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)] focus:outline-none focus:border-[var(--accent)]"
              >
                {CONTAINER_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Stanza</label>
              <select
                value={form.roomId}
                onChange={(e) => setForm({ ...form, roomId: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)] focus:outline-none focus:border-[var(--accent)]"
              >
                <option value="">Nessuna stanza</option>
                {db.rooms.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Dentro un altro contenitore</label>
              <select
                value={form.parentContainerId}
                onChange={(e) => {
                  const nextParent = e.target.value;
                  const parentObj = containerMap.get(nextParent);
                  setForm((prev) => ({
                    ...prev,
                    parentContainerId: nextParent,
                    roomId: prev.roomId || parentObj?.roomId || '',
                  }));
                }}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)] focus:outline-none focus:border-[var(--accent)]"
              >
                <option value="">Nessuno (principale)</option>
                {availableParents.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}{c.roomId ? ` (${roomMap.get(c.roomId) || ''})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Dimensioni (opzionale)</label>
            <input
              type="text"
              value={form.dimensions}
              onChange={(e) => setForm({ ...form, dimensions: e.target.value })}
              placeholder="es. 80 × 35 × 180 cm"
              className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1.5">Foto (opzionale, JPG/PNG/WebP/GIF, max 15 MB)</label>
            {modalImagePreview && (
              <div className="mb-2.5 relative rounded-lg overflow-hidden border ui-border ui-surface-muted aspect-[16/9] max-h-[180px]">
                <img
                  src={modalImagePreview}
                  alt="Anteprima immagine"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => setPendingImage(e.target.files?.[0] || null)}
                className="text-xs ui-muted file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-[var(--accent-soft)] file:text-[var(--accent-ink)]"
              />
              {editing?.imageUrl && !pendingImage && (
                <button
                  type="button"
                  onClick={() => handleRemoveImage(editing.id)}
                  className="text-xs ui-danger hover:underline"
                >
                  Rimuovi immagine attuale
                </button>
              )}
              {pendingImage && (
                <button
                  type="button"
                  onClick={() => setPendingImage(null)}
                  className="text-xs ui-subtle hover:underline"
                >
                  Annulla foto selezionata
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Note</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Numero di ripiani, capacità, dove si trovano le chiavi..."
              className="w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md disabled:opacity-60"
            >
              {saving ? 'Salvataggio...' : editing ? 'Salva modifiche' : 'Salva contenitore'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
