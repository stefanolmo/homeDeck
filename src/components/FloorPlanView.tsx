import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowRight,
  FileText,
  MapPin,
  Move,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut,
  Pencil,
} from 'lucide-react';
import type { DimoraDatabase, FloorPlan, Room } from '../types';
import { api } from '../lib/api';
import { formatDateIT, getWarrantyInfo, isSafeHref } from '../lib/format';
import { Drawer, Modal } from './ui/Modal';
import { EmptyState } from './ui/EmptyState';
import { CollectionIcon } from './ui/CollectionIcon';
import { ContainersPanel } from './ContainersPanel';

interface FloorPlanViewProps {
  db: DimoraDatabase;
  initialRoomId?: string;
  initialTab?: 'plan' | 'containers';
  initialContainerId?: string;
  onNavigateToInventory?: (collectionId: string, roomId?: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

export function FloorPlanView({
  db,
  initialRoomId,
  initialTab,
  initialContainerId,
  onNavigateToInventory,
  onRefresh,
  onToast,
}: FloorPlanViewProps) {
  const [activeTab, setActiveTab] = useState<'plan' | 'containers'>(initialTab || 'plan');
  const [focusedContainerId, setFocusedContainerId] = useState<string | undefined>(initialContainerId);
  const [presetCreateRoomId, setPresetCreateRoomId] = useState<string | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string>(db.floorPlans[0]?.id || '');
  const [activeRoomId, setActiveRoomId] = useState<string | null>(initialRoomId || null);
  const [editPinsMode, setEditPinsMode] = useState(false);
  const [placingRoomId, setPlacingRoomId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialContainerId) {
      setActiveTab('containers');
      setFocusedContainerId(initialContainerId);
    }
  }, [initialContainerId]);

  useEffect(() => {
    if (initialRoomId) {
      setActiveTab('plan');
      setActiveRoomId(initialRoomId);
      const targetRoom = db.rooms.find((r) => r.id === initialRoomId);
      if (targetRoom?.floorPlanId) {
        setSelectedPlanId(targetRoom.floorPlanId);
      }
    }
  }, [initialRoomId, db.rooms]);

  // Modals
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<Room | null>(null);
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [deletePlanTarget, setDeletePlanTarget] = useState<FloorPlan | null>(null);
  const [moveRoomsTargetId, setMoveRoomsTargetId] = useState<string>('');
  const [deletingPlan, setDeletingPlan] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Room form state
  const [roomForm, setRoomForm] = useState({
    name: '',
    type: 'Zona giorno',
    areaSqm: '',
    floor: '',
    notes: '',
  });

  // Floor plan upload form state
  const [planForm, setPlanForm] = useState({ name: '', level: 'Piano 1', notes: '' });
  const [planFile, setPlanFile] = useState<File | null>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  const currentPlan: FloorPlan | undefined =
    db.floorPlans.find((p) => p.id === selectedPlanId) || db.floorPlans[0];

  const planRooms = useMemo(
    () => db.rooms.filter((r) => (currentPlan ? r.floorPlanId === currentPlan.id : true)),
    [db.rooms, currentPlan],
  );

  const activeRoom = db.rooms.find((r) => r.id === activeRoomId) || null;
  const isPdfPlan = currentPlan?.imageUrl.toLowerCase().endsWith('.pdf');

  const openNewRoomModal = () => {
    setEditingRoom(null);
    setRoomForm({
      name: '',
      type: 'Zona giorno',
      areaSqm: '',
      floor: currentPlan?.level || 'Piano terra',
      notes: '',
    });
    setRoomModalOpen(true);
  };

  const openEditRoomModal = (room: Room) => {
    setEditingRoom(room);
    setRoomForm({
      name: room.name,
      type: room.type,
      areaSqm: room.areaSqm ? String(room.areaSqm) : '',
      floor: room.floor,
      notes: room.notes || '',
    });
    setRoomModalOpen(true);
  };

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPlan) return;
    if (!roomForm.name.trim()) return;
    try {
      const payload = {
        floorPlanId: currentPlan.id,
        name: roomForm.name.trim(),
        type: roomForm.type.trim() || 'Altro',
        areaSqm: roomForm.areaSqm ? Number(roomForm.areaSqm) : undefined,
        floor: roomForm.floor.trim() || currentPlan.level,
        notes: roomForm.notes.trim() || undefined,
      };
      if (editingRoom) {
        await api.updateRoom(editingRoom.id, payload);
        onToast('Stanza aggiornata');
      } else {
        const created = await api.createRoom({ ...payload, pinX: null, pinY: null });
        onToast(`Stanza "${created.name}" aggiunta. Posizionala sulla planimetria.`);
        setEditPinsMode(true);
        setPlacingRoomId(created.id);
      }
      await onRefresh();
      setRoomModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio stanza', 'err');
    }
  };

  const handleDeleteRoom = async (room: Room) => {
    try {
      await api.deleteRoom(room.id);
      if (activeRoomId === room.id) setActiveRoomId(null);
      await onRefresh();
      onToast(`Stanza "${room.name}" eliminata`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione stanza', 'err');
    }
  };

  const handleCanvasClick = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!editPinsMode || !placingRoomId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(2, Math.min(98, Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 10));
    const y = Math.max(2, Math.min(98, Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 10));
    try {
      await api.updateRoom(placingRoomId, { pinX: x, pinY: y });
      await onRefresh();
      const room = db.rooms.find((r) => r.id === placingRoomId);
      onToast(`Segnaposto aggiornato per ${room?.name || 'stanza'}`);
      setPlacingRoomId(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore posizionamento segnaposto', 'err');
    }
  };

  const handleCreateFloorPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planFile || !planForm.name.trim()) {
      onToast('Inserisci il nome e seleziona un file immagine o PDF', 'err');
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('name', planForm.name.trim());
      fd.append('level', planForm.level.trim() || 'Piano terra');
      fd.append('notes', planForm.notes.trim());
      fd.append('image', planFile);
      const res = await api.createFloorPlan(fd);
      await onRefresh();
      setSelectedPlanId(res.floorPlan.id);
      setPlanModalOpen(false);
      setPlanForm({ name: '', level: 'Piano 1', notes: '' });
      setPlanFile(null);
      onToast('Planimetria caricata e salvata in archivio');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore caricamento planimetria', 'err');
    } finally {
      setUploading(false);
    }
  };

  const handleReplacePlanImage = async (file?: File) => {
    if (!file || !currentPlan) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      await api.replaceFloorPlanImage(currentPlan.id, fd);
      await onRefresh();
      onToast('Immagine planimetria aggiornata');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore sostituzione immagine', 'err');
    } finally {
      setUploading(false);
    }
  };

  const openDeletePlanModal = (plan: FloorPlan) => {
    const others = db.floorPlans.filter((p) => p.id !== plan.id);
    setDeletePlanTarget(plan);
    setMoveRoomsTargetId(others[0]?.id || '');
  };

  const handleConfirmDeletePlan = async () => {
    if (!deletePlanTarget) return;
    setDeletingPlan(true);
    try {
      const targetRooms = db.rooms.filter((r) => r.floorPlanId === deletePlanTarget.id);
      const reassignTo = targetRooms.length > 0 && moveRoomsTargetId ? moveRoomsTargetId : undefined;
      await api.deleteFloorPlan(deletePlanTarget.id, reassignTo);
      const remaining = db.floorPlans.filter((p) => p.id !== deletePlanTarget.id);
      if (selectedPlanId === deletePlanTarget.id) {
        setSelectedPlanId(reassignTo || remaining[0]?.id || '');
      }
      if (!reassignTo && activeRoomId && targetRooms.some((r) => r.id === activeRoomId)) {
        setActiveRoomId(null);
      }
      setPlacingRoomId(null);
      const deletedName = deletePlanTarget.name;
      setDeletePlanTarget(null);
      await onRefresh();
      onToast(
        reassignTo
          ? `Planimetria "${deletedName}" eliminata (stanze spostate)`
          : `Planimetria "${deletedName}" eliminata`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione planimetria', 'err');
    } finally {
      setDeletingPlan(false);
    }
  };

  const containers = db.storageContainers || [];
  const containerMap = new Map(containers.map((c) => [c.id, c]));
  const roomLinkedContainers = activeRoom ? containers.filter((c) => c.roomId === activeRoom.id) : [];
  const roomLinkedItems = activeRoom ? db.items.filter((i) => i.roomId === activeRoom.id) : [];
  const roomLinkedAssets = activeRoom ? db.assets.filter((a) => a.roomId === activeRoom.id) : [];
  const roomLinkedTasks = activeRoom ? db.maintenanceTasks.filter((t) => t.roomId === activeRoom.id) : [];
  const roomLinkedDocs = activeRoom ? db.documents.filter((d) => d.roomId === activeRoom.id) : [];
  const roomCollectionSummary = useMemo(() => {
    if (!activeRoom) return [];
    const grouped = new Map<string, { entries: number; units: number; unassigned: number }>();
    for (const item of roomLinkedItems) {
      const prev = grouped.get(item.collectionId) || { entries: 0, units: 0, unassigned: 0 };
      prev.entries += 1;
      prev.units += item.quantity;
      if (!item.storageContainerId) prev.unassigned += 1;
      grouped.set(item.collectionId, prev);
    }
    return Array.from(grouped.entries())
      .map(([collectionId, stats]) => ({
        collection: db.collections.find((c) => c.id === collectionId),
        ...stats,
      }))
      .filter((row) => Boolean(row.collection))
      .sort((a, b) => b.entries - a.entries);
  }, [activeRoom, roomLinkedItems, db.collections]);

  if (!currentPlan && activeTab === 'plan') {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-2 border-b ui-border pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('plan')}
            className="px-3.5 py-2 text-sm font-medium rounded-md inline-flex items-center gap-2 ui-accent-btn"
          >
            <MapPin className="w-4 h-4" />
            Planimetria
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('containers')}
            className="px-3.5 py-2 text-sm font-medium rounded-md inline-flex items-center gap-2 ui-muted hover:text-[var(--ink)] hover:ui-surface-muted"
          >
            <Archive className="w-4 h-4" />
            Contenitori e arredi
            <span className="font-mono text-xs tabular-nums ui-subtle">{containers.length}</span>
          </button>
        </div>
        <EmptyState
          icon={<MapPin className="w-8 h-8" />}
          title="Nessuna planimetria configurata"
          description="Carica un'immagine o un PDF della planimetria di casa per organizzare stanze, oggetti e impianti."
          actionLabel="Carica planimetria"
          onAction={() => setPlanModalOpen(true)}
        />
        <Modal
          open={planModalOpen}
          onClose={() => setPlanModalOpen(false)}
          title="Carica nuova planimetria"
          subtitle="Supporta PNG, JPG, WebP o PDF (max 25 MB). Salvata nel volume persistente /data."
          width="md"
        >
          <form onSubmit={handleCreateFloorPlan} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Nome planimetria *</label>
                <input
                  type="text"
                  required
                  value={planForm.name}
                  onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                  placeholder="es. Piano Terra"
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Piano *</label>
                <input
                  type="text"
                  required
                  value={planForm.level}
                  onChange={(e) => setPlanForm({ ...planForm, level: e.target.value })}
                  placeholder="es. Piano 0"
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">File planimetria *</label>
              <input
                type="file"
                required
                accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
                onChange={(e) => setPlanFile(e.target.files?.[0] || null)}
                className="w-full text-sm ui-muted file:mr-3 file:py-2 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-[var(--accent-soft)] file:text-[var(--accent-ink)] hover:file:opacity-90"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Note</label>
              <textarea
                rows={2}
                value={planForm.notes}
                onChange={(e) => setPlanForm({ ...planForm, notes: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPlanModalOpen(false)}
                className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
              >
                Annulla
              </button>
              <button
                type="submit"
                disabled={uploading}
                className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md disabled:opacity-60"
              >
                {uploading ? 'Caricamento...' : 'Carica planimetria'}
              </button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Section Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b ui-border pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('plan')}
          className={`px-3.5 py-2 text-sm font-medium rounded-md inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'plan'
              ? 'ui-accent-btn'
              : 'ui-muted hover:text-[var(--ink)] hover:ui-surface-muted'
          }`}
        >
          <MapPin className="w-4 h-4 shrink-0" />
          <span>Planimetria</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('containers')}
          className={`px-3.5 py-2 text-sm font-medium rounded-md inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'containers'
              ? 'ui-accent-btn'
              : 'ui-muted hover:text-[var(--ink)] hover:ui-surface-muted'
          }`}
        >
          <Archive className="w-4 h-4 shrink-0" />
          <span>Contenitori e arredi</span>
          <span className={`font-mono text-xs tabular-nums ${activeTab === 'containers' ? 'text-white/70' : 'ui-subtle'}`}>
            {containers.length}
          </span>
        </button>
      </div>

      {activeTab === 'containers' ? (
        <ContainersPanel
          db={db}
          initialContainerId={focusedContainerId}
          initialCreateRoomId={presetCreateRoomId}
          onClearInitialCreate={() => setPresetCreateRoomId(null)}
          onNavigateToInventory={onNavigateToInventory}
          onRefresh={onRefresh}
          onToast={onToast}
        />
      ) : currentPlan && (
        <>
          {/* Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {db.floorPlans.map((fp) => (
            <button
              key={fp.id}
              type="button"
              onClick={() => {
                setSelectedPlanId(fp.id);
                setPlacingRoomId(null);
              }}
              className={`px-3.5 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 border ${
                fp.id === currentPlan.id
                  ? 'ui-accent-btn border-transparent'
                  : 'bg-[var(--surface)] ui-muted ui-border hover:text-[var(--ink)]'
              }`}
            >
              {fp.name} · {fp.level}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setPlanModalOpen(true)}
            className="px-3 py-2 text-sm font-medium ui-accent-text hover:ui-accent-soft rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Upload className="w-4 h-4" />
            Nuova planimetria
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setEditPinsMode((prev) => !prev);
              setPlacingRoomId(null);
            }}
            className={`px-3.5 py-2 text-sm font-medium rounded-md border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              editPinsMode
                ? 'ui-accent-soft border-[var(--accent)]/40'
                : 'bg-[var(--surface)] ui-muted ui-border hover:text-[var(--ink)]'
            }`}
          >
            <Move className="w-4 h-4" />
            {editPinsMode ? 'Fine posizionamento' : 'Posiziona stanze'}
          </button>

          <button
            type="button"
            onClick={openNewRoomModal}
            className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Aggiungi stanza
          </button>
        </div>
      </div>

      {/* Main Split: Floor Plan + Rooms List */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 ui-surface border rounded-xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b ui-border">
            <div className="min-w-0">
              <p className="text-sm font-semibold ui-ink truncate">
                {currentPlan.name}
                <span className="ml-2 text-xs font-normal ui-subtle">{currentPlan.level}</span>
              </p>
              {editPinsMode && (
                <p className="text-xs ui-accent-text mt-0.5">
                  {placingRoomId
                    ? `Clicca sulla planimetria per posizionare "${db.rooms.find((r) => r.id === placingRoomId)?.name || ''}"`
                    : 'Seleziona una stanza dall’elenco a destra per posizionarla o spostarla.'}
                </p>
              )}
            </div>

            <div className="flex items-center gap-1">
              <input
                ref={replaceInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
                className="hidden"
                onChange={(e) => {
                  handleReplacePlanImage(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => replaceInputRef.current?.click()}
                disabled={uploading}
                className="px-2.5 py-1.5 text-xs font-medium ui-muted hover:text-[var(--ink)] ui-row-hover rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                Sostituisci file
              </button>
              <button
                type="button"
                onClick={() => openDeletePlanModal(currentPlan)}
                aria-label={`Elimina planimetria ${currentPlan.name}`}
                title="Elimina planimetria"
                className="p-1.5 ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/10 rounded-md transition-colors shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.15).toFixed(2)))}
                aria-label="Riduci zoom"
                className="p-1.5 ui-muted hover:text-[var(--ink)] ui-row-hover rounded-md"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono tabular-nums ui-subtle w-11 text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
                aria-label="Aumenta zoom"
                className="p-1.5 ui-muted hover:text-[var(--ink)] ui-row-hover rounded-md"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                aria-label="Ripristina zoom"
                className="p-1.5 ui-muted hover:text-[var(--ink)] ui-row-hover rounded-md"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="overflow-auto ui-surface-muted p-4 max-h-[620px]">
            {isPdfPlan ? (
              <div className="w-full h-[540px] border ui-border rounded-md overflow-hidden bg-[var(--surface)]">
                <iframe
                  title={currentPlan.name}
                  src={isSafeHref(currentPlan.imageUrl) ? currentPlan.imageUrl : undefined}
                  className="w-full h-full"
                />
              </div>
            ) : (
              <div
                className={`relative mx-auto select-none origin-top-left transition-transform ${
                  editPinsMode && placingRoomId ? 'cursor-crosshair' : 'cursor-default'
                }`}
                style={{ width: `${zoom * 100}%`, maxWidth: zoom === 1 ? '100%' : 'none' }}
                onClick={handleCanvasClick}
              >
                <img
                  src={isSafeHref(currentPlan.imageUrl) ? currentPlan.imageUrl : undefined}
                  alt={`Planimetria ${currentPlan.name}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-auto block rounded-md border ui-border bg-[var(--surface)]"
                  draggable={false}
                />

                {planRooms
                  .filter((r) => r.pinX !== null && r.pinY !== null)
                  .map((room) => {
                    const count =
                      db.items.filter((i) => i.roomId === room.id).length +
                      db.assets.filter((a) => a.roomId === room.id).length;
                    const isSelected = activeRoomId === room.id || placingRoomId === room.id;

                    return (
                      <button
                        key={room.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (editPinsMode) {
                            setPlacingRoomId(room.id);
                          } else {
                            setActiveRoomId(room.id);
                          }
                        }}
                        style={{ left: `${room.pinX}%`, top: `${room.pinY}%` }}
                        className={`absolute -translate-x-1/2 -translate-y-1/2 px-2.5 py-1 rounded-md text-xs font-medium shadow-sm transition-transform hover:scale-105 whitespace-nowrap border ${
                          isSelected
                            ? 'ui-accent-btn border-[var(--accent)] z-20'
                            : 'bg-[var(--surface)]/95 ui-ink ui-border z-10'
                        }`}
                      >
                        <span>{room.name}</span>
                        {count > 0 && (
                          <span className={`ml-1.5 font-mono tabular-nums ${isSelected ? 'text-white/80' : 'ui-subtle'}`}>
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            )}
          </div>
          {currentPlan.notes && (
            <div className="px-5 py-3 border-t ui-border text-xs ui-subtle">
              {currentPlan.notes}
            </div>
          )}
        </div>

        {/* Rooms list */}
        <div className="xl:col-span-4 ui-surface border rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b ui-border flex items-center justify-between">
            <h2 className="text-sm font-semibold ui-ink">Stanze del piano</h2>
            <span className="text-xs font-mono tabular-nums ui-subtle">
              {planRooms.reduce((s, r) => s + (r.areaSqm || 0), 0)} m²
            </span>
          </div>

          {planRooms.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <p className="text-sm ui-subtle">Nessuna stanza ancora registrata per questa planimetria.</p>
            </div>
          ) : (
            <div className="divide-y ui-divider">
              {planRooms.map((room) => {
                const itemsCount = db.items.filter((i) => i.roomId === room.id).length;
                const assetsCount = db.assets.filter((a) => a.roomId === room.id).length;
                const isPlacing = placingRoomId === room.id;

                return (
                  <div
                    key={room.id}
                    className={`px-5 py-3.5 flex items-center justify-between gap-3 transition-colors ${
                      isPlacing ? 'ui-accent-soft' : 'hover:ui-surface-muted'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (editPinsMode) {
                          setPlacingRoomId(room.id);
                        } else {
                          setActiveRoomId(room.id);
                        }
                      }}
                      className="text-left min-w-0 flex-1"
                    >
                      <p className="text-sm font-medium ui-ink truncate">{room.name}</p>
                      <p className="mt-0.5 text-xs ui-subtle tabular-nums">
                        {room.type}
                        {room.areaSqm ? ` · ${room.areaSqm} m²` : ''}
                        {` · ${itemsCount + assetsCount} elementi`}
                        {room.pinX === null ? ' · non posizionata' : ''}
                      </p>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditRoomModal(room)}
                        aria-label={`Modifica ${room.name}`}
                        className="p-1.5 ui-subtle hover:text-[var(--ink)] ui-row-hover rounded-md"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteRoom(room)}
                        aria-label={`Elimina ${room.name}`}
                        className="p-1.5 ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/15 rounded-md"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Room Detail Drawer */}
      <Drawer
        open={Boolean(activeRoom)}
        onClose={() => setActiveRoomId(null)}
        title={activeRoom?.name || ''}
        subtitle={
          activeRoom
            ? `${activeRoom.type} · ${activeRoom.floor}${activeRoom.areaSqm ? ` · ${activeRoom.areaSqm} m²` : ''}`
            : ''
        }
      >
        {activeRoom && (
          <div className="space-y-6">
            {activeRoom.notes && (
              <p className="text-sm ui-muted leading-relaxed">{activeRoom.notes}</p>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditPinsMode(true);
                  setPlacingRoomId(activeRoom.id);
                  setActiveRoomId(null);
                }}
                className="px-3 py-1.5 text-xs font-medium ui-accent-text border ui-border hover:ui-accent-soft rounded-md whitespace-nowrap"
              >
                Sposta segnaposto
              </button>
              <button
                type="button"
                onClick={() => openEditRoomModal(activeRoom)}
                className="px-3 py-1.5 text-xs font-medium ui-muted border ui-border ui-row-hover rounded-md whitespace-nowrap"
              >
                Modifica dettagli
              </button>
            </div>

            <div className="border-t ui-border pt-4">
              <h3 className="text-xs font-semibold ui-subtle mb-3">
                Impianti ed elettrodomestici ({roomLinkedAssets.length})
              </h3>
              {roomLinkedAssets.length === 0 ? (
                <p className="text-xs ui-subtle">Nessun apparato assegnato a questa stanza.</p>
              ) : (
                <div className="divide-y ui-divider">
                  {roomLinkedAssets.map((asset) => {
                    const info = getWarrantyInfo(asset, db.settings.warningDaysAhead);
                    return (
                      <div key={asset.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium ui-ink truncate">{asset.name}</p>
                          <p className="text-xs ui-subtle truncate">{asset.brand} {asset.model}</p>
                        </div>
                        <span className={`text-xs font-medium shrink-0 ${info.status === 'scaduta' ? 'ui-danger' : info.status === 'scadenza' ? 'ui-warn' : 'ui-ok'}`}>
                          {info.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="border-t ui-border pt-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-semibold ui-subtle">
                  Contenitori e arredi ({roomLinkedContainers.length})
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    const targetRoomId = activeRoom.id;
                    setActiveRoomId(null);
                    setPresetCreateRoomId(targetRoomId);
                    setActiveTab('containers');
                  }}
                  className="text-xs font-medium ui-accent-text hover:underline inline-flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  Aggiungi
                </button>
              </div>
              {roomLinkedContainers.length === 0 ? (
                <p className="text-xs ui-subtle">Nessun armadio, libreria o mensola registrata in questa stanza.</p>
              ) : (
                <div className="space-y-2">
                  {roomLinkedContainers.map((cnt) => {
                    const insideCount = db.items.filter((i) => i.storageContainerId === cnt.id).length;
                    return (
                      <button
                        key={cnt.id}
                        type="button"
                        onClick={() => {
                          setActiveRoomId(null);
                          setFocusedContainerId(cnt.id);
                          setActiveTab('containers');
                        }}
                        className="w-full p-2 ui-surface-muted border ui-border rounded-lg flex items-center gap-3 text-left hover:border-[var(--accent)]/50 transition-colors"
                      >
                        <div className="w-11 h-11 rounded-md overflow-hidden ui-surface border ui-border shrink-0 flex items-center justify-center">
                          {cnt.imageUrl && isSafeHref(cnt.imageUrl) ? (
                            <img
                              src={cnt.imageUrl}
                              alt={cnt.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Archive className="w-4 h-4 ui-subtle" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium ui-ink truncate">{cnt.name}</p>
                          <p className="text-xs ui-subtle truncate">
                            {cnt.type} · {insideCount} {insideCount === 1 ? 'voce' : 'voci'}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="border-t ui-border pt-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-semibold ui-subtle">
                  Oggetti per collezione ({roomLinkedItems.length})
                </h3>
                {roomLinkedItems.length > 0 && (
                  <span className="text-[11px] ui-subtle">
                    Clicca per aprire filtrato
                  </span>
                )}
              </div>
              {roomCollectionSummary.length === 0 ? (
                <p className="text-xs ui-subtle">Nessun elemento catalogato in questa stanza.</p>
              ) : (
                <div className="space-y-2">
                  {roomCollectionSummary.map(({ collection, entries, units, unassigned }) => {
                    if (!collection) return null;
                    return (
                      <button
                        key={collection.id}
                        type="button"
                        onClick={() => {
                          const targetRoomId = activeRoom.id;
                          setActiveRoomId(null);
                          onNavigateToInventory?.(collection.id, targetRoomId);
                        }}
                        className="w-full p-2.5 ui-surface-muted border ui-border rounded-lg flex items-center justify-between gap-3 text-left hover:border-[var(--accent)]/50 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="p-1.5 rounded-md ui-accent-soft shrink-0">
                            <CollectionIcon name={collection.icon} className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-medium ui-ink truncate">{collection.name}</p>
                            <p className="text-xs ui-subtle tabular-nums truncate">
                              {entries} {entries === 1 ? 'voce' : 'voci'}
                              {units !== entries ? ` · ${units} unità` : ''}
                              {unassigned > 0 ? ` · ${unassigned} senza mobile` : ''}
                            </p>
                          </div>
                        </div>
                        <ArrowRight className="w-4 h-4 ui-subtle shrink-0" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="border-t ui-border pt-4">
              <h3 className="text-xs font-semibold ui-subtle mb-3">
                Manutenzioni collegate ({roomLinkedTasks.length})
              </h3>
              {roomLinkedTasks.length === 0 ? (
                <p className="text-xs ui-subtle">Nessuna attività pianificata.</p>
              ) : (
                <div className="divide-y ui-divider">
                  {roomLinkedTasks.map((t) => (
                    <div key={t.id} className="py-2.5">
                      <p className="text-sm font-medium ui-ink">{t.title}</p>
                      <p className="text-xs ui-subtle tabular-nums">Prossima: {formatDateIT(t.nextDueDate)}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border-t ui-border pt-4">
              <h3 className="text-xs font-semibold ui-subtle mb-3">
                Documenti e manuali ({roomLinkedDocs.length})
              </h3>
              {roomLinkedDocs.length === 0 ? (
                <p className="text-xs ui-subtle">Nessun documento collegato.</p>
              ) : (
                <div className="space-y-2">
                  {roomLinkedDocs.map((doc) => (
                    <a
                      key={doc.id}
                      href={isSafeHref(doc.url) ? doc.url : undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2.5 py-2 text-sm ui-accent-text hover:underline"
                    >
                      <FileText className="w-4 h-4 shrink-0" />
                      <span className="truncate">{doc.title}</span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {/* Add/Edit Room Modal */}
      <Modal
        open={roomModalOpen}
        onClose={() => setRoomModalOpen(false)}
        title={editingRoom ? 'Modifica stanza' : 'Nuova stanza'}
        width="md"
      >
        <form onSubmit={handleSaveRoom} className="space-y-4">
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Nome stanza *</label>
            <input
              type="text"
              required
              value={roomForm.name}
              onChange={(e) => setRoomForm({ ...roomForm, name: e.target.value })}
              placeholder="es. Studio, Cantina, Lavanderia"
              className="w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Tipologia</label>
              <select
                value={roomForm.type}
                onChange={(e) => setRoomForm({ ...roomForm, type: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)] focus:outline-none focus:border-[var(--accent)]"
              >
                <option>Zona giorno</option>
                <option>Zona notte</option>
                <option>Laboratorio</option>
                <option>Servizi</option>
                <option>Disimpegno</option>
                <option>Cantina / Box</option>
                <option>Esterno</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Superficie (m²)</label>
              <input
                type="number"
                min="0"
                step="0.5"
                value={roomForm.areaSqm}
                onChange={(e) => setRoomForm({ ...roomForm, areaSqm: e.target.value })}
                placeholder="18"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Piano</label>
              <input
                type="text"
                value={roomForm.floor}
                onChange={(e) => setRoomForm({ ...roomForm, floor: e.target.value })}
                placeholder="Piano 2"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Note</label>
            <textarea
              rows={3}
              value={roomForm.notes}
              onChange={(e) => setRoomForm({ ...roomForm, notes: e.target.value })}
              placeholder="Impianti presenti, finiture, note utili..."
              className="w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRoomModalOpen(false)}
              className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
            >
              Annulla
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md"
            >
              Salva stanza
            </button>
          </div>
        </form>
      </Modal>

      {/* Upload New Floor Plan Modal */}
      <Modal
        open={planModalOpen}
        onClose={() => setPlanModalOpen(false)}
        title="Carica nuova planimetria"
        subtitle="Supporta PNG, JPG, WebP o PDF (max 25 MB). Salvata nel volume persistente /data."
        width="md"
      >
        <form onSubmit={handleCreateFloorPlan} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Nome planimetria *</label>
              <input
                type="text"
                required
                value={planForm.name}
                onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                placeholder="es. Mansarda o Box"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Piano *</label>
              <input
                type="text"
                required
                value={planForm.level}
                onChange={(e) => setPlanForm({ ...planForm, level: e.target.value })}
                placeholder="es. Piano S1"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">File planimetria *</label>
            <input
              type="file"
              required
              accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
              onChange={(e) => setPlanFile(e.target.files?.[0] || null)}
              className="w-full text-sm ui-muted file:mr-3 file:py-2 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-[var(--accent-soft)] file:text-[var(--accent-ink)] hover:file:opacity-90"
            />
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Note</label>
            <textarea
              rows={2}
              value={planForm.notes}
              onChange={(e) => setPlanForm({ ...planForm, notes: e.target.value })}
              className="w-full px-3 py-2 text-sm border ui-border rounded-md focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPlanModalOpen(false)}
              className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={uploading}
              className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md disabled:opacity-60"
            >
              {uploading ? 'Caricamento...' : 'Carica planimetria'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Floor Plan Confirmation Modal */}
      <Modal
        open={Boolean(deletePlanTarget)}
        onClose={() => {
          if (!deletingPlan) setDeletePlanTarget(null);
        }}
        title="Elimina planimetria"
        subtitle={
          deletePlanTarget
            ? `Stai per eliminare “${deletePlanTarget.name} · ${deletePlanTarget.level}”.`
            : undefined
        }
        width="md"
      >
        {deletePlanTarget && (() => {
          const linkedRooms = db.rooms.filter((r) => r.floorPlanId === deletePlanTarget.id);
          const otherPlans = db.floorPlans.filter((p) => p.id !== deletePlanTarget.id);
          return (
            <div className="space-y-4">
              {linkedRooms.length === 0 ? (
                <p className="text-sm ui-muted">
                  Nessuna stanza è collegata a questa planimetria. Il file verrà rimosso se non utilizzato altrove.
                </p>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-sm text-amber-800 dark:text-amber-200">
                    Questa planimetria ha{' '}
                    <span className="font-semibold">
                      {linkedRooms.length} {linkedRooms.length === 1 ? 'stanza collegata' : 'stanze collegate'}
                    </span>
                    .
                  </div>

                  {otherPlans.length > 0 ? (
                    <div className="space-y-2">
                      <label className="block text-xs font-medium ui-muted">
                        Cosa vuoi fare con le stanze collegate?
                      </label>
                      <select
                        value={moveRoomsTargetId}
                        onChange={(e) => setMoveRoomsTargetId(e.target.value)}
                        className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
                      >
                        {otherPlans.map((p) => (
                          <option key={p.id} value={p.id}>
                            Sposta in “{p.name} · {p.level}” (mantiene oggetti e dati)
                          </option>
                        ))}
                        <option value="">Elimina anche le stanze collegate</option>
                      </select>
                      {!moveRoomsTargetId && (
                        <p className="text-xs ui-danger">
                          Le stanze verranno eliminate e scollegate da oggetti, contenitori, garanzie, impianti e documenti.
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs ui-danger">
                      Eliminando l’ultima planimetria verranno eliminate anche le stanze collegate (oggetti, contenitori, garanzie, impianti e documenti verranno solo scollegati dalla stanza, senza essere cancellati).
                    </p>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t ui-border">
                <button
                  type="button"
                  disabled={deletingPlan}
                  onClick={() => setDeletePlanTarget(null)}
                  className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
                >
                  Annulla
                </button>
                <button
                  type="button"
                  disabled={deletingPlan}
                  onClick={handleConfirmDeletePlan}
                  className="px-4 py-2 text-sm font-medium bg-[#9E2A2B] hover:bg-[#822223] text-white rounded-md disabled:opacity-60 inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-4 h-4" />
                  {deletingPlan ? 'Eliminazione...' : 'Elimina planimetria'}
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>
        </>
      )}
    </div>
  );
}
