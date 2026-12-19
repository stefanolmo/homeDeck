import React, { useMemo, useRef, useState } from 'react';
import {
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

interface FloorPlanViewProps {
  db: DimoraDatabase;
  initialRoomId?: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

export function FloorPlanView({ db, initialRoomId, onRefresh, onToast }: FloorPlanViewProps) {
  const [selectedPlanId, setSelectedPlanId] = useState<string>(db.floorPlans[0]?.id || '');
  const [activeRoomId, setActiveRoomId] = useState<string | null>(initialRoomId || null);
  const [editPinsMode, setEditPinsMode] = useState(false);
  const [placingRoomId, setPlacingRoomId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);

  // Modals
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<Room | null>(null);
  const [planModalOpen, setPlanModalOpen] = useState(false);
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

  const roomLinkedItems = activeRoom ? db.items.filter((i) => i.roomId === activeRoom.id) : [];
  const roomLinkedAssets = activeRoom ? db.assets.filter((a) => a.roomId === activeRoom.id) : [];
  const roomLinkedTasks = activeRoom ? db.maintenanceTasks.filter((t) => t.roomId === activeRoom.id) : [];
  const roomLinkedDocs = activeRoom ? db.documents.filter((d) => d.roomId === activeRoom.id) : [];
  const collectionNameMap = new Map(db.collections.map((c) => [c.id, c.name]));

  if (!currentPlan) {
    return (
      <EmptyState
        icon={<MapPin className="w-8 h-8" />}
        title="Nessuna planimetria configurata"
        description="Carica un'immagine o un PDF della planimetria di casa per organizzare stanze, oggetti e impianti."
        actionLabel="Carica planimetria"
        onAction={() => setPlanModalOpen(true)}
      />
    );
  }

  return (
    <div className="space-y-6">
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
                  ? 'bg-[#0F172A] text-white border-[#0F172A]'
                  : 'bg-white text-[#475569] border-[#E2E6EC] hover:text-[#0F172A]'
              }`}
            >
              {fp.name} · {fp.level}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setPlanModalOpen(true)}
            className="px-3 py-2 text-sm font-medium text-[#1E4D6B] hover:bg-[#ECF3F7] rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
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
                ? 'bg-[#ECF3F7] text-[#1E4D6B] border-[#1E4D6B]/40'
                : 'bg-white text-[#475569] border-[#E2E6EC] hover:text-[#0F172A]'
            }`}
          >
            <Move className="w-4 h-4" />
            {editPinsMode ? 'Fine posizionamento' : 'Posiziona stanze'}
          </button>

          <button
            type="button"
            onClick={openNewRoomModal}
            className="px-4 py-2 text-sm font-medium text-white bg-[#1E4D6B] hover:bg-[#163B52] rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Aggiungi stanza
          </button>
        </div>
      </div>

      {/* Main Split: Floor Plan + Rooms List */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 bg-white border border-[#E2E6EC] rounded-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-[#E2E6EC]">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#0F172A] truncate">
                {currentPlan.name}
                <span className="ml-2 text-xs font-normal text-[#64748B]">{currentPlan.level}</span>
              </p>
              {editPinsMode && (
                <p className="text-xs text-[#1E4D6B] mt-0.5">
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
                className="px-2.5 py-1.5 text-xs font-medium text-[#475569] hover:text-[#0F172A] hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                Sostituisci file
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.15).toFixed(2)))}
                aria-label="Riduci zoom"
                className="p-1.5 text-[#475569] hover:text-[#0F172A] hover:bg-slate-100 rounded-md"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono tabular-nums text-[#64748B] w-11 text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
                aria-label="Aumenta zoom"
                className="p-1.5 text-[#475569] hover:text-[#0F172A] hover:bg-slate-100 rounded-md"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                aria-label="Ripristina zoom"
                className="p-1.5 text-[#475569] hover:text-[#0F172A] hover:bg-slate-100 rounded-md"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="overflow-auto bg-[#F8FAFC] p-4 max-h-[620px]">
            {isPdfPlan ? (
              <div className="w-full h-[540px] border border-[#E2E6EC] rounded-md overflow-hidden bg-white">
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
                  className="w-full h-auto block rounded-md border border-[#E2E6EC] bg-white"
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
                            ? 'bg-[#1E4D6B] text-white border-[#1E4D6B] z-20'
                            : 'bg-white/95 text-[#0F172A] border-slate-300 z-10'
                        }`}
                      >
                        <span>{room.name}</span>
                        {count > 0 && (
                          <span className={`ml-1.5 font-mono tabular-nums ${isSelected ? 'text-white/80' : 'text-[#64748B]'}`}>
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
            <div className="px-5 py-3 border-t border-[#E2E6EC] text-xs text-[#64748B]">
              {currentPlan.notes}
            </div>
          )}
        </div>

        {/* Rooms list */}
        <div className="xl:col-span-4 bg-white border border-[#E2E6EC] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E6EC] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#0F172A]">Stanze del piano</h2>
            <span className="text-xs font-mono tabular-nums text-[#64748B]">
              {planRooms.reduce((s, r) => s + (r.areaSqm || 0), 0)} m²
            </span>
          </div>

          {planRooms.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <p className="text-sm text-[#64748B]">Nessuna stanza ancora registrata per questa planimetria.</p>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E6EC]">
              {planRooms.map((room) => {
                const itemsCount = db.items.filter((i) => i.roomId === room.id).length;
                const assetsCount = db.assets.filter((a) => a.roomId === room.id).length;
                const isPlacing = placingRoomId === room.id;

                return (
                  <div
                    key={room.id}
                    className={`px-5 py-3.5 flex items-center justify-between gap-3 transition-colors ${
                      isPlacing ? 'bg-[#ECF3F7]' : 'hover:bg-slate-50/70'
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
                      <p className="text-sm font-medium text-[#0F172A] truncate">{room.name}</p>
                      <p className="mt-0.5 text-xs text-[#64748B] tabular-nums">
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
                        className="p-1.5 text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100 rounded-md"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteRoom(room)}
                        aria-label={`Elimina ${room.name}`}
                        className="p-1.5 text-[#64748B] hover:text-[#B91C1C] hover:bg-red-50 rounded-md"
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
              <p className="text-sm text-[#475569] leading-relaxed">{activeRoom.notes}</p>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditPinsMode(true);
                  setPlacingRoomId(activeRoom.id);
                  setActiveRoomId(null);
                }}
                className="px-3 py-1.5 text-xs font-medium text-[#1E4D6B] border border-[#E2E6EC] hover:bg-[#ECF3F7] rounded-md whitespace-nowrap"
              >
                Sposta segnaposto
              </button>
              <button
                type="button"
                onClick={() => openEditRoomModal(activeRoom)}
                className="px-3 py-1.5 text-xs font-medium text-[#475569] border border-[#E2E6EC] hover:bg-slate-50 rounded-md whitespace-nowrap"
              >
                Modifica dettagli
              </button>
            </div>

            <div className="border-t border-[#E2E6EC] pt-4">
              <h3 className="text-xs font-semibold text-[#64748B] mb-3">
                Impianti ed elettrodomestici ({roomLinkedAssets.length})
              </h3>
              {roomLinkedAssets.length === 0 ? (
                <p className="text-xs text-[#64748B]">Nessun apparato assegnato a questa stanza.</p>
              ) : (
                <div className="divide-y divide-[#E2E6EC]">
                  {roomLinkedAssets.map((asset) => {
                    const info = getWarrantyInfo(asset, db.settings.warningDaysAhead);
                    return (
                      <div key={asset.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#0F172A] truncate">{asset.name}</p>
                          <p className="text-xs text-[#64748B] truncate">{asset.brand} {asset.model}</p>
                        </div>
                        <span className={`text-xs font-medium shrink-0 ${info.status === 'scaduta' ? 'text-[#B91C1C]' : info.status === 'scadenza' ? 'text-[#B45309]' : 'text-[#15803D]'}`}>
                          {info.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="border-t border-[#E2E6EC] pt-4">
              <h3 className="text-xs font-semibold text-[#64748B] mb-3">
                Oggetti e collezioni ({roomLinkedItems.length})
              </h3>
              {roomLinkedItems.length === 0 ? (
                <p className="text-xs text-[#64748B]">Nessun elemento catalogato in questa stanza.</p>
              ) : (
                <div className="divide-y divide-[#E2E6EC]">
                  {roomLinkedItems.map((item) => (
                    <div key={item.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#0F172A] truncate">{item.name}</p>
                        <p className="text-xs text-[#64748B] truncate">
                          {collectionNameMap.get(item.collectionId) || 'Inventario'}
                        </p>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-[#64748B] shrink-0">
                        x{item.quantity}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border-t border-[#E2E6EC] pt-4">
              <h3 className="text-xs font-semibold text-[#64748B] mb-3">
                Manutenzioni collegate ({roomLinkedTasks.length})
              </h3>
              {roomLinkedTasks.length === 0 ? (
                <p className="text-xs text-[#64748B]">Nessuna attività pianificata.</p>
              ) : (
                <div className="divide-y divide-[#E2E6EC]">
                  {roomLinkedTasks.map((t) => (
                    <div key={t.id} className="py-2.5">
                      <p className="text-sm font-medium text-[#0F172A]">{t.title}</p>
                      <p className="text-xs text-[#64748B] tabular-nums">Prossima: {formatDateIT(t.nextDueDate)}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border-t border-[#E2E6EC] pt-4">
              <h3 className="text-xs font-semibold text-[#64748B] mb-3">
                Documenti e manuali ({roomLinkedDocs.length})
              </h3>
              {roomLinkedDocs.length === 0 ? (
                <p className="text-xs text-[#64748B]">Nessun documento collegato.</p>
              ) : (
                <div className="space-y-2">
                  {roomLinkedDocs.map((doc) => (
                    <a
                      key={doc.id}
                      href={isSafeHref(doc.url) ? doc.url : undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2.5 py-2 text-sm text-[#1E4D6B] hover:underline"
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
            <label className="block text-xs font-medium text-[#475569] mb-1">Nome stanza *</label>
            <input
              type="text"
              required
              value={roomForm.name}
              onChange={(e) => setRoomForm({ ...roomForm, name: e.target.value })}
              placeholder="es. Studio, Cantina, Lavanderia"
              className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md focus:outline-none focus:border-[#1E4D6B]"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">Tipologia</label>
              <select
                value={roomForm.type}
                onChange={(e) => setRoomForm({ ...roomForm, type: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md bg-white focus:outline-none focus:border-[#1E4D6B]"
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
              <label className="block text-xs font-medium text-[#475569] mb-1">Superficie (m²)</label>
              <input
                type="number"
                min="0"
                step="0.5"
                value={roomForm.areaSqm}
                onChange={(e) => setRoomForm({ ...roomForm, areaSqm: e.target.value })}
                placeholder="18"
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md font-mono focus:outline-none focus:border-[#1E4D6B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">Piano</label>
              <input
                type="text"
                value={roomForm.floor}
                onChange={(e) => setRoomForm({ ...roomForm, floor: e.target.value })}
                placeholder="Piano 2"
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md focus:outline-none focus:border-[#1E4D6B]"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#475569] mb-1">Note</label>
            <textarea
              rows={3}
              value={roomForm.notes}
              onChange={(e) => setRoomForm({ ...roomForm, notes: e.target.value })}
              placeholder="Impianti presenti, finiture, note utili..."
              className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md focus:outline-none focus:border-[#1E4D6B]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRoomModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-[#475569] hover:bg-slate-100 rounded-md"
            >
              Annulla
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-[#1E4D6B] hover:bg-[#163B52] rounded-md"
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
              <label className="block text-xs font-medium text-[#475569] mb-1">Nome planimetria *</label>
              <input
                type="text"
                required
                value={planForm.name}
                onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                placeholder="es. Mansarda o Box"
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md focus:outline-none focus:border-[#1E4D6B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">Piano *</label>
              <input
                type="text"
                required
                value={planForm.level}
                onChange={(e) => setPlanForm({ ...planForm, level: e.target.value })}
                placeholder="es. Piano S1"
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md focus:outline-none focus:border-[#1E4D6B]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#475569] mb-1">File planimetria *</label>
            <input
              type="file"
              required
              accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
              onChange={(e) => setPlanFile(e.target.files?.[0] || null)}
              className="w-full text-sm text-[#475569] file:mr-3 file:py-2 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-[#ECF3F7] file:text-[#1E4D6B] hover:file:bg-[#dceaf2]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#475569] mb-1">Note</label>
            <textarea
              rows={2}
              value={planForm.notes}
              onChange={(e) => setPlanForm({ ...planForm, notes: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md focus:outline-none focus:border-[#1E4D6B]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPlanModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-[#475569] hover:bg-slate-100 rounded-md"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={uploading}
              className="px-4 py-2 text-sm font-medium text-white bg-[#1E4D6B] hover:bg-[#163B52] rounded-md disabled:opacity-60"
            >
              {uploading ? 'Caricamento...' : 'Carica planimetria'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
