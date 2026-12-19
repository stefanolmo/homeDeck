import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  Car,
  CheckCircle2,
  ClipboardList,
  Fuel,
  Gauge,
  ImagePlus,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  User,
  Wrench,
} from 'lucide-react';
import type {
  DimoraDatabase,
  UserPublic,
  Vehicle,
  VehicleDeadline,
  VehicleDeadlineCategory,
  VehicleFuelType,
} from '../types';
import { api } from '../lib/api';
import { daysUntil, formatCurrency, formatDateIT, isSafeHref } from '../lib/format';
import { Modal } from './ui/Modal';
import { EmptyState } from './ui/EmptyState';

const FUEL_TYPES: VehicleFuelType[] = [
  'Benzina',
  'Diesel',
  'Ibrida',
  'Ibrida plug-in',
  'Elettrica',
  'GPL',
  'Metano',
  'Altro',
];

const DEADLINE_CATEGORIES: VehicleDeadlineCategory[] = [
  'Tagliando',
  'Revisione',
  'Assicurazione',
  'Bollo',
  'Pneumatici',
  'Cinghia / Distribuzione',
  'Batteria',
  'Altro',
];

function fullName(u: { name: string; lastName?: string }): string {
  return [u.name, u.lastName].filter(Boolean).join(' ').trim();
}

function getDeadlineStatus(dl: VehicleDeadline): {
  status: 'scaduta' | 'scadenza' | 'ok' | 'unset';
  daysLeft: number | null;
  label: string;
} {
  if (!dl.dueDate) {
    return { status: 'unset', daysLeft: null, label: 'Senza data' };
  }
  const daysLeft = daysUntil(dl.dueDate);
  if (daysLeft < 0) {
    return {
      status: 'scaduta',
      daysLeft,
      label: daysLeft === -1 ? 'Scaduta ieri' : `Scaduta da ${Math.abs(daysLeft)} gg`,
    };
  }
  if (daysLeft <= 30) {
    return {
      status: 'scadenza',
      daysLeft,
      label: daysLeft === 0 ? 'Oggi' : daysLeft === 1 ? 'Domani' : `Tra ${daysLeft} gg`,
    };
  }
  return { status: 'ok', daysLeft, label: `Tra ${daysLeft} gg` };
}

function getDeadlineCategoryIcon(category: VehicleDeadlineCategory) {
  switch (category) {
    case 'Assicurazione':
      return ShieldCheck;
    case 'Tagliando':
    case 'Cinghia / Distribuzione':
    case 'Batteria':
    case 'Pneumatici':
      return Wrench;
    default:
      return CalendarClock;
  }
}

function formatRecurrence(months?: number): string {
  if (!months || months <= 0) return 'Una tantum';
  if (months === 12) return 'Ogni anno';
  if (months === 24) return 'Ogni 2 anni';
  if (months === 6) return 'Ogni 6 mesi';
  return `Ogni ${months} mesi`;
}

interface VehiclesViewProps {
  db: DimoraDatabase;
  users: UserPublic[];
  initialVehicleId?: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

export function VehiclesView({
  db,
  users,
  initialVehicleId,
  onRefresh,
  onToast,
}: VehiclesViewProps) {
  const vehicles = db.vehicles || [];
  const [selectedId, setSelectedId] = useState<string | null>(initialVehicleId || null);
  const [detailTab, setDetailTab] = useState<'deadlines' | 'logs'>('deadlines');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'insurance' | 'service' | 'other'>('all');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const detailPhotoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialVehicleId && vehicles.some((v) => v.id === initialVehicleId)) {
      setSelectedId(initialVehicleId);
    }
  }, [initialVehicleId, vehicles]);

  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.id === selectedId) || null,
    [vehicles, selectedId],
  );

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, fullName(u)])), [users]);

  const resolveOwnerDisplay = (v: Vehicle): string => {
    if (v.ownerUserId && userMap.has(v.ownerUserId)) return userMap.get(v.ownerUserId)!;
    return v.ownerName || 'Non assegnato';
  };

  // Global stats
  const summaryStats = useMemo(() => {
    let overdue = 0;
    let upcoming = 0;
    let totalSpent = 0;
    for (const v of vehicles) {
      for (const dl of v.deadlines || []) {
        const st = getDeadlineStatus(dl).status;
        if (st === 'scaduta') overdue += 1;
        else if (st === 'scadenza') upcoming += 1;
      }
      for (const l of v.logs || []) {
        totalSpent += l.costEur || 0;
      }
    }
    return { overdue, upcoming, totalSpent };
  }, [vehicles]);

  // Vehicle Create/Edit modal
  const [vehicleModalOpen, setVehicleModalOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
  const [savingVehicle, setSavingVehicle] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState<File | null>(null);
  const [vehicleForm, setVehicleForm] = useState({
    name: '',
    brand: '',
    model: '',
    plate: '',
    year: '',
    fuel: 'Benzina' as VehicleFuelType,
    color: '',
    vin: '',
    odometerKm: '',
    purchaseDate: '',
    ownerMode: 'user' as 'user' | 'custom',
    ownerUserId: '',
    ownerName: '',
    notes: '',
    initialInsuranceExpiryDate: '',
    initialInsuranceProvider: '',
    initialInsurancePolicyNumber: '',
    initialRevisionDate: '',
    initialServiceDate: '',
    initialTaxDate: '',
  });

  // Deadline modal
  const [deadlineModalOpen, setDeadlineModalOpen] = useState(false);
  const [editingDeadline, setEditingDeadline] = useState<VehicleDeadline | null>(null);
  const [savingDeadline, setSavingDeadline] = useState(false);
  const [deadlineForm, setDeadlineForm] = useState({
    category: 'Tagliando' as VehicleDeadlineCategory,
    title: '',
    dueDate: '',
    dueKm: '',
    frequencyMonths: '12',
    costEur: '',
    provider: '',
    policyNumber: '',
    notes: '',
  });

  // Complete deadline modal
  const [completingDeadline, setCompletingDeadline] = useState<VehicleDeadline | null>(null);
  const [savingComplete, setSavingComplete] = useState(false);
  const [completeForm, setCompleteForm] = useState({
    completedDate: new Date().toISOString().slice(0, 10),
    odometerKm: '',
    costEur: '',
    provider: '',
    notes: '',
  });

  // Manual log modal
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [savingLog, setSavingLog] = useState(false);
  const [logForm, setLogForm] = useState({
    category: 'Tagliando' as VehicleDeadlineCategory,
    title: '',
    completedDate: new Date().toISOString().slice(0, 10),
    odometerKm: '',
    costEur: '',
    provider: '',
    notes: '',
  });

  const openNewVehicleModal = () => {
    setEditingVehicle(null);
    setPendingPhoto(null);
    setVehicleForm({
      name: '',
      brand: '',
      model: '',
      plate: '',
      year: '',
      fuel: 'Benzina',
      color: '',
      vin: '',
      odometerKm: '',
      purchaseDate: '',
      ownerMode: users.length > 0 ? 'user' : 'custom',
      ownerUserId: users[0]?.id || '',
      ownerName: '',
      notes: '',
      initialInsuranceExpiryDate: '',
      initialInsuranceProvider: '',
      initialInsurancePolicyNumber: '',
      initialRevisionDate: '',
      initialServiceDate: '',
      initialTaxDate: '',
    });
    setVehicleModalOpen(true);
  };

  const openEditVehicleModal = (v: Vehicle) => {
    setEditingVehicle(v);
    setPendingPhoto(null);
    const hasLinkedUser = Boolean(v.ownerUserId && userMap.has(v.ownerUserId));
    setVehicleForm({
      name: v.name || '',
      brand: v.brand,
      model: v.model,
      plate: v.plate,
      year: v.year !== undefined ? String(v.year) : '',
      fuel: v.fuel || 'Benzina',
      color: v.color || '',
      vin: v.vin || '',
      odometerKm: v.odometerKm !== undefined ? String(v.odometerKm) : '',
      purchaseDate: v.purchaseDate || '',
      ownerMode: hasLinkedUser || !v.ownerName ? 'user' : 'custom',
      ownerUserId: v.ownerUserId || '',
      ownerName: v.ownerName || '',
      notes: v.notes || '',
      initialInsuranceExpiryDate: '',
      initialInsuranceProvider: '',
      initialInsurancePolicyNumber: '',
      initialRevisionDate: '',
      initialServiceDate: '',
      initialTaxDate: '',
    });
    setVehicleModalOpen(true);
  };

  const handleSaveVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingVehicle(true);
    try {
      const common = {
        name: vehicleForm.name.trim() || undefined,
        brand: vehicleForm.brand.trim(),
        model: vehicleForm.model.trim(),
        plate: vehicleForm.plate.trim().toUpperCase(),
        year: vehicleForm.year ? Number(vehicleForm.year) : undefined,
        fuel: vehicleForm.fuel,
        color: vehicleForm.color.trim() || undefined,
        vin: vehicleForm.vin.trim() || undefined,
        odometerKm: vehicleForm.odometerKm ? Number(vehicleForm.odometerKm) : undefined,
        purchaseDate: vehicleForm.purchaseDate || undefined,
        ownerUserId: vehicleForm.ownerMode === 'user' ? vehicleForm.ownerUserId || undefined : '',
        ownerName: vehicleForm.ownerMode === 'custom' ? vehicleForm.ownerName.trim() || undefined : undefined,
        notes: vehicleForm.notes.trim() || undefined,
      };

      if (editingVehicle) {
        await api.updateVehicle(editingVehicle.id, common);
        if (pendingPhoto) {
          const fd = new FormData();
          fd.append('image', pendingPhoto);
          await api.uploadVehicleImage(editingVehicle.id, fd);
        }
        onToast('Dati automobile aggiornati');
      } else {
        const created = await api.createVehicle({
          ...common,
          ownerUserId: common.ownerUserId || undefined,
          initialInsuranceExpiryDate: vehicleForm.initialInsuranceExpiryDate || undefined,
          initialInsuranceProvider: vehicleForm.initialInsuranceProvider.trim() || undefined,
          initialInsurancePolicyNumber: vehicleForm.initialInsurancePolicyNumber.trim() || undefined,
          initialRevisionDate: vehicleForm.initialRevisionDate || undefined,
          initialServiceDate: vehicleForm.initialServiceDate || undefined,
          initialTaxDate: vehicleForm.initialTaxDate || undefined,
        });
        if (pendingPhoto) {
          const fd = new FormData();
          fd.append('image', pendingPhoto);
          await api.uploadVehicleImage(created.id, fd);
        }
        setSelectedId(created.id);
        onToast(`"${created.name}" aggiunta`);
      }
      await onRefresh();
      setVehicleModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio veicolo', 'err');
    } finally {
      setSavingVehicle(false);
    }
  };

  const handleDeleteVehicle = async (v: Vehicle) => {
    try {
      await api.deleteVehicle(v.id);
      if (selectedId === v.id) setSelectedId(null);
      await onRefresh();
      onToast(`"${v.name}" rimossa`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione veicolo', 'err');
    }
  };

  const handleUploadPhoto = async (vehicleId: string, file?: File) => {
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      await api.uploadVehicleImage(vehicleId, fd);
      await onRefresh();
      onToast('Foto veicolo aggiornata');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore caricamento foto', 'err');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleDeletePhoto = async (vehicleId: string) => {
    setUploadingPhoto(true);
    try {
      await api.deleteVehicleImage(vehicleId);
      await onRefresh();
      onToast('Foto rimossa');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore rimozione foto', 'err');
    } finally {
      setUploadingPhoto(false);
    }
  };

  // Deadlines handlers
  const openNewDeadlineModal = (preset?: VehicleDeadlineCategory) => {
    setEditingDeadline(null);
    const cat = preset || 'Tagliando';
    const defaultTitles: Record<VehicleDeadlineCategory, string> = {
      Tagliando: 'Tagliando ordinario',
      Revisione: 'Revisione periodica',
      Assicurazione: 'Polizza RCA',
      Bollo: 'Bollo auto',
      Pneumatici: 'Cambio gomme',
      'Cinghia / Distribuzione': 'Sostituzione cinghia distribuzione',
      Batteria: 'Controllo / sostituzione batteria',
      Altro: '',
    };
    const defaultFreq: Record<VehicleDeadlineCategory, string> = {
      Tagliando: '12',
      Revisione: '24',
      Assicurazione: '12',
      Bollo: '12',
      Pneumatici: '6',
      'Cinghia / Distribuzione': '0',
      Batteria: '0',
      Altro: '0',
    };
    setDeadlineForm({
      category: cat,
      title: defaultTitles[cat],
      dueDate: '',
      dueKm: '',
      frequencyMonths: defaultFreq[cat],
      costEur: '',
      provider: '',
      policyNumber: '',
      notes: '',
    });
    setDeadlineModalOpen(true);
  };

  const openEditDeadlineModal = (dl: VehicleDeadline) => {
    setEditingDeadline(dl);
    setDeadlineForm({
      category: dl.category,
      title: dl.title,
      dueDate: dl.dueDate || '',
      dueKm: dl.dueKm !== undefined ? String(dl.dueKm) : '',
      frequencyMonths: dl.frequencyMonths ? String(dl.frequencyMonths) : '0',
      costEur: dl.costEur !== undefined ? String(dl.costEur) : '',
      provider: dl.provider || '',
      policyNumber: dl.policyNumber || '',
      notes: dl.notes || '',
    });
    setDeadlineModalOpen(true);
  };

  const handleSaveDeadline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVehicle) return;
    setSavingDeadline(true);
    try {
      const payload = {
        category: deadlineForm.category,
        title: deadlineForm.title.trim(),
        dueDate: deadlineForm.dueDate || undefined,
        dueKm: deadlineForm.dueKm ? Number(deadlineForm.dueKm) : undefined,
        frequencyMonths: Number(deadlineForm.frequencyMonths) || 0,
        costEur: deadlineForm.costEur ? Number(deadlineForm.costEur) : undefined,
        provider: deadlineForm.provider.trim() || undefined,
        policyNumber: deadlineForm.policyNumber.trim() || undefined,
        notes: deadlineForm.notes.trim() || undefined,
      };
      if (editingDeadline) {
        await api.updateVehicleDeadline(selectedVehicle.id, editingDeadline.id, payload);
        onToast('Scadenza aggiornata');
      } else {
        await api.createVehicleDeadline(selectedVehicle.id, payload);
        onToast('Nuova scadenza aggiunta');
      }
      await onRefresh();
      setDeadlineModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio scadenza', 'err');
    } finally {
      setSavingDeadline(false);
    }
  };

  const handleDeleteDeadline = async (dl: VehicleDeadline) => {
    if (!selectedVehicle) return;
    try {
      await api.deleteVehicleDeadline(selectedVehicle.id, dl.id);
      await onRefresh();
      onToast('Scadenza rimossa');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione scadenza', 'err');
    }
  };

  const openCompleteModal = (dl: VehicleDeadline) => {
    if (!selectedVehicle) return;
    setCompletingDeadline(dl);
    setCompleteForm({
      completedDate: new Date().toISOString().slice(0, 10),
      odometerKm: selectedVehicle.odometerKm !== undefined ? String(selectedVehicle.odometerKm) : '',
      costEur: dl.costEur !== undefined ? String(dl.costEur) : '',
      provider: dl.provider || '',
      notes: '',
    });
  };

  const handleCompleteDeadline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVehicle || !completingDeadline) return;
    setSavingComplete(true);
    try {
      await api.completeVehicleDeadline(selectedVehicle.id, completingDeadline.id, {
        completedDate: completeForm.completedDate,
        odometerKm: completeForm.odometerKm ? Number(completeForm.odometerKm) : undefined,
        costEur: completeForm.costEur ? Number(completeForm.costEur) : undefined,
        provider: completeForm.provider.trim() || undefined,
        notes: completeForm.notes.trim() || undefined,
      });
      await onRefresh();
      setCompletingDeadline(null);
      onToast(
        completingDeadline.frequencyMonths
          ? 'Intervento registrato e prossima scadenza aggiornata'
          : 'Intervento registrato nello storico',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore registrazione', 'err');
    } finally {
      setSavingComplete(false);
    }
  };

  const handleSaveLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVehicle) return;
    setSavingLog(true);
    try {
      await api.createVehicleLog(selectedVehicle.id, {
        category: logForm.category,
        title: logForm.title.trim(),
        completedDate: logForm.completedDate,
        odometerKm: logForm.odometerKm ? Number(logForm.odometerKm) : undefined,
        costEur: logForm.costEur ? Number(logForm.costEur) : undefined,
        provider: logForm.provider.trim() || undefined,
        notes: logForm.notes.trim() || undefined,
      });
      await onRefresh();
      setLogModalOpen(false);
      onToast('Intervento registrato');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio intervento', 'err');
    } finally {
      setSavingLog(false);
    }
  };

  const handleDeleteLog = async (logId: string) => {
    if (!selectedVehicle) return;
    try {
      await api.deleteVehicleLog(selectedVehicle.id, logId);
      await onRefresh();
      onToast('Voce storico eliminata');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione voce', 'err');
    }
  };

  const sortedDeadlines = useMemo(() => {
    if (!selectedVehicle) return [];
    const list = (selectedVehicle.deadlines || []).filter((dl) => {
      if (categoryFilter === 'insurance') return dl.category === 'Assicurazione';
      if (categoryFilter === 'service') {
        return ['Tagliando', 'Revisione', 'Pneumatici', 'Cinghia / Distribuzione', 'Batteria'].includes(dl.category);
      }
      if (categoryFilter === 'other') return dl.category === 'Bollo' || dl.category === 'Altro';
      return true;
    });
    return [...list].sort((a, b) => {
      const da = a.dueDate || '9999-12-31';
      const dbStr = b.dueDate || '9999-12-31';
      return da.localeCompare(dbStr);
    });
  }, [selectedVehicle, categoryFilter]);

  const vehicleTotalSpent = useMemo(() => {
    if (!selectedVehicle) return 0;
    return (selectedVehicle.logs || []).reduce((sum, l) => sum + (l.costEur || 0), 0);
  }, [selectedVehicle]);

  return (
    <div className="space-y-6">
      {/* DETAIL VIEW */}
      {selectedVehicle ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="px-3 py-1.5 text-sm font-medium ui-muted hover:ui-ink ui-surface border ui-border rounded-lg inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" />
              Tutte le automobili
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openEditVehicleModal(selectedVehicle)}
                className="px-3.5 py-2 text-xs font-medium ui-muted border ui-border ui-row-hover rounded-lg inline-flex items-center gap-1.5"
              >
                <Pencil className="w-3.5 h-3.5" />
                Modifica dati
              </button>
              <button
                type="button"
                onClick={() => handleDeleteVehicle(selectedVehicle)}
                className="px-3.5 py-2 text-xs font-medium ui-danger border border-red-500/30 hover:bg-red-500/10 rounded-lg inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Elimina auto
              </button>
            </div>
          </div>

          {/* Vehicle Hero Card */}
          <section className="ui-surface border rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
            <div className="lg:col-span-5 relative ui-surface-muted border-b lg:border-b-0 lg:border-r ui-border min-h-[240px] flex items-center justify-center">
              {selectedVehicle.imageUrl && isSafeHref(selectedVehicle.imageUrl) ? (
                <img
                  src={selectedVehicle.imageUrl}
                  alt={selectedVehicle.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover max-h-[380px]"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 py-12 ui-subtle">
                  <Car className="w-12 h-12 opacity-40" />
                  <p className="text-xs">Nessuna foto caricata</p>
                </div>
              )}

              <input
                ref={detailPhotoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={(e) => {
                  const picked = e.target.files?.[0];
                  if (picked) void handleUploadPhoto(selectedVehicle.id, picked);
                  e.target.value = '';
                }}
              />
              <div className="absolute bottom-3 right-3 flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => detailPhotoInputRef.current?.click()}
                  className="px-3 py-1.5 text-xs font-medium bg-[#1F1B16]/85 text-[#FAF6F0] hover:bg-[#1F1B16] rounded-md inline-flex items-center gap-1.5 backdrop-blur-sm disabled:opacity-60"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  {uploadingPhoto
                    ? 'Caricamento...'
                    : selectedVehicle.imageUrl
                      ? 'Cambia foto'
                      : 'Carica foto'}
                </button>
                {selectedVehicle.imageUrl && (
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => void handleDeletePhoto(selectedVehicle.id)}
                    aria-label="Rimuovi foto"
                    title="Rimuovi foto"
                    className="p-1.5 bg-[#1F1B16]/85 text-[#FAF6F0] hover:bg-red-700 rounded-md backdrop-blur-sm disabled:opacity-60"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <span className="absolute top-3 left-3 px-2.5 py-1 rounded bg-[#1F1B16]/85 text-[#FAF6F0] font-mono text-xs font-semibold tracking-wider backdrop-blur-sm">
                {selectedVehicle.plate}
              </span>
            </div>

            <div className="lg:col-span-7 p-6 flex flex-col justify-between gap-5">
              <div>
                <p className="text-xs font-medium ui-subtle">
                  {selectedVehicle.brand} {selectedVehicle.year ? `· ${selectedVehicle.year}` : ''}
                </p>
                <h2 className="text-2xl font-semibold ui-ink mt-1">{selectedVehicle.name}</h2>
                <p className="text-sm ui-muted mt-0.5">{selectedVehicle.model}</p>

                <dl className="mt-5 grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
                  <div>
                    <dt className="text-xs ui-subtle">Proprietario</dt>
                    <dd className="font-medium ui-ink mt-0.5 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 ui-accent-text shrink-0" />
                      <span className="truncate">{resolveOwnerDisplay(selectedVehicle)}</span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs ui-subtle">Chilometraggio</dt>
                    <dd className="font-medium ui-ink font-mono tabular-nums mt-0.5 flex items-center gap-1.5">
                      <Gauge className="w-3.5 h-3.5 ui-subtle shrink-0" />
                      {selectedVehicle.odometerKm !== undefined
                        ? `${selectedVehicle.odometerKm.toLocaleString('it-IT')} km`
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs ui-subtle">Alimentazione</dt>
                    <dd className="font-medium ui-ink mt-0.5 flex items-center gap-1.5">
                      <Fuel className="w-3.5 h-3.5 ui-subtle shrink-0" />
                      {selectedVehicle.fuel || '—'}
                    </dd>
                  </div>
                  {selectedVehicle.color && (
                    <div>
                      <dt className="text-xs ui-subtle">Colore</dt>
                      <dd className="font-medium ui-ink mt-0.5">{selectedVehicle.color}</dd>
                    </div>
                  )}
                  {selectedVehicle.purchaseDate && (
                    <div>
                      <dt className="text-xs ui-subtle">Data acquisto</dt>
                      <dd className="font-medium ui-ink font-mono tabular-nums mt-0.5">
                        {formatDateIT(selectedVehicle.purchaseDate)}
                      </dd>
                    </div>
                  )}
                  {selectedVehicle.vin && (
                    <div className="col-span-2 sm:col-span-1">
                      <dt className="text-xs ui-subtle">Telaio (VIN)</dt>
                      <dd className="font-medium ui-ink font-mono text-xs mt-0.5 break-all">
                        {selectedVehicle.vin}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>

              {selectedVehicle.notes && (
                <p className="text-xs ui-muted border-t ui-border pt-3 leading-relaxed">
                  {selectedVehicle.notes}
                </p>
              )}
            </div>
          </section>

          {/* Detail Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b ui-border pb-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDetailTab('deadlines')}
                className={`px-3.5 py-2 text-sm font-medium rounded-md inline-flex items-center gap-2 transition-colors ${
                  detailTab === 'deadlines'
                    ? 'ui-accent-btn'
                    : 'ui-muted hover:text-[var(--ink)] hover:ui-surface-muted'
                }`}
              >
                <CalendarClock className="w-4 h-4" />
                Scadenze e assicurazione
                <span className={`font-mono text-xs ${detailTab === 'deadlines' ? 'text-white/75' : 'ui-subtle'}`}>
                  {(selectedVehicle.deadlines || []).length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('logs')}
                className={`px-3.5 py-2 text-sm font-medium rounded-md inline-flex items-center gap-2 transition-colors ${
                  detailTab === 'logs'
                    ? 'ui-accent-btn'
                    : 'ui-muted hover:text-[var(--ink)] hover:ui-surface-muted'
                }`}
              >
                <ClipboardList className="w-4 h-4" />
                Storico interventi
                <span className={`font-mono text-xs ${detailTab === 'logs' ? 'text-white/75' : 'ui-subtle'}`}>
                  {(selectedVehicle.logs || []).length}
                </span>
              </button>
            </div>

            {detailTab === 'deadlines' ? (
              <button
                type="button"
                onClick={() => openNewDeadlineModal()}
                className="px-3.5 py-2 text-sm font-medium ui-accent-btn rounded-lg inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                Nuova scadenza
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setLogForm({
                    category: 'Tagliando',
                    title: '',
                    completedDate: new Date().toISOString().slice(0, 10),
                    odometerKm: selectedVehicle.odometerKm !== undefined ? String(selectedVehicle.odometerKm) : '',
                    costEur: '',
                    provider: '',
                    notes: '',
                  });
                  setLogModalOpen(true);
                }}
                className="px-3.5 py-2 text-sm font-medium ui-accent-btn rounded-lg inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                Registra intervento
              </button>
            )}
          </div>

          {detailTab === 'deadlines' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    ['all', 'Tutte'],
                    ['insurance', 'Assicurazione'],
                    ['service', 'Tagliandi e revisioni'],
                    ['other', 'Bollo e altro'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCategoryFilter(key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                      categoryFilter === key
                        ? 'ui-accent-soft border-[var(--accent)]/40 font-semibold'
                        : 'ui-surface ui-muted ui-border hover:ui-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {sortedDeadlines.length === 0 ? (
                <EmptyState
                  icon={<CalendarClock className="w-8 h-8" />}
                  title="Nessuna scadenza registrata"
                  description="Aggiungi tagliandi, revisioni, assicurazione RCA, bollo o cambio gomme per ricevere i promemoria automatici."
                  actionLabel="Aggiungi scadenza"
                  onAction={() => openNewDeadlineModal()}
                />
              ) : (
                <section className="ui-surface border rounded-xl overflow-hidden divide-y ui-divider">
                  {sortedDeadlines.map((dl) => {
                    const st = getDeadlineStatus(dl);
                    const Icon = getDeadlineCategoryIcon(dl.category);
                    return (
                      <div
                        key={dl.id}
                        className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 ui-row-hover"
                      >
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <span className="w-9 h-9 rounded-lg ui-surface-muted border ui-border flex items-center justify-center shrink-0 mt-0.5">
                            <Icon className="w-4 h-4 ui-accent-text" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold ui-ink flex flex-wrap items-center gap-2">
                              <span>{dl.title}</span>
                              <span className="text-xs font-normal ui-subtle">{dl.category}</span>
                            </p>
                            <p className="text-xs ui-muted mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                              {dl.dueDate && (
                                <span className="font-mono tabular-nums">
                                  Scadenza: {formatDateIT(dl.dueDate)}
                                </span>
                              )}
                              {dl.dueKm !== undefined && (
                                <span className="font-mono tabular-nums">
                                  a {dl.dueKm.toLocaleString('it-IT')} km
                                </span>
                              )}
                              <span>{formatRecurrence(dl.frequencyMonths)}</span>
                              {dl.provider && <span>{dl.provider}</span>}
                              {dl.policyNumber && <span className="font-mono">Pol. {dl.policyNumber}</span>}
                              {dl.costEur !== undefined && (
                                <span className="font-mono tabular-nums">
                                  {formatCurrency(dl.costEur, db.settings.currency)}
                                </span>
                              )}
                            </p>
                            {dl.notes && <p className="text-xs ui-subtle mt-1">{dl.notes}</p>}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <span
                            className={`text-xs font-medium tabular-nums ${
                              st.status === 'scaduta'
                                ? 'ui-danger font-semibold'
                                : st.status === 'scadenza'
                                  ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                  : 'ui-subtle'
                            }`}
                          >
                            {st.label}
                          </span>
                          <button
                            type="button"
                            onClick={() => openCompleteModal(dl)}
                            className="px-3 py-1.5 text-xs font-medium ui-surface-muted border ui-border hover:ui-ink rounded-md inline-flex items-center gap-1.5"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 ui-accent-text" />
                            Segna eseguito
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditDeadlineModal(dl)}
                            aria-label={`Modifica ${dl.title}`}
                            className="p-1.5 ui-subtle hover:ui-ink ui-row-hover rounded-md"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteDeadline(dl)}
                            aria-label={`Elimina ${dl.title}`}
                            className="p-1.5 ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/15 rounded-md"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </section>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {vehicleTotalSpent > 0 && (
                <div className="text-xs ui-subtle">
                  Totale registrato nello storico:{' '}
                  <span className="font-mono font-semibold ui-ink tabular-nums">
                    {formatCurrency(vehicleTotalSpent, db.settings.currency)}
                  </span>
                </div>
              )}

              {(selectedVehicle.logs || []).length === 0 ? (
                <EmptyState
                  icon={<ClipboardList className="w-8 h-8" />}
                  title="Nessun intervento nello storico"
                  description="Quando segni come eseguita una scadenza o registri un intervento manuale, compare qui con data, km e costo."
                  actionLabel="Registra intervento"
                  onAction={() => setLogModalOpen(true)}
                />
              ) : (
                <section className="ui-surface border rounded-xl overflow-hidden divide-y ui-divider">
                  {(selectedVehicle.logs || []).map((log) => (
                    <div key={log.id} className="px-5 py-4 flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold ui-ink">
                          {log.title}{' '}
                          <span className="text-xs font-normal ui-subtle ml-1">{log.category}</span>
                        </p>
                        <p className="text-xs ui-muted mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span className="font-mono tabular-nums">{formatDateIT(log.completedDate)}</span>
                          {log.odometerKm !== undefined && (
                            <span className="font-mono tabular-nums">
                              {log.odometerKm.toLocaleString('it-IT')} km
                            </span>
                          )}
                          {log.provider && <span>{log.provider}</span>}
                          {log.costEur !== undefined && (
                            <span className="font-mono tabular-nums font-medium ui-ink">
                              {formatCurrency(log.costEur, db.settings.currency)}
                            </span>
                          )}
                        </p>
                        {log.notes && <p className="text-xs ui-subtle mt-1">{log.notes}</p>}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteLog(log.id)}
                        aria-label={`Elimina ${log.title}`}
                        className="p-1.5 ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/15 rounded-md shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </section>
              )}
            </div>
          )}
        </>
      ) : (
        /* LIST VIEW */
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1 min-w-[260px]">
              <div className="ui-surface border rounded-xl px-4 py-3">
                <p className="text-xs ui-subtle">Automobili</p>
                <p className="text-xl font-medium ui-ink font-[var(--font-display)] tabular-nums mt-0.5">
                  {vehicles.length}
                </p>
              </div>
              <div className="ui-surface border rounded-xl px-4 py-3">
                <p className="text-xs ui-subtle">Scadute</p>
                <p
                  className={`text-xl font-medium font-[var(--font-display)] tabular-nums mt-0.5 ${
                    summaryStats.overdue > 0 ? 'ui-danger' : 'ui-ink'
                  }`}
                >
                  {summaryStats.overdue}
                </p>
              </div>
              <div className="ui-surface border rounded-xl px-4 py-3">
                <p className="text-xs ui-subtle">Entro 30 giorni</p>
                <p className="text-xl font-medium ui-ink font-[var(--font-display)] tabular-nums mt-0.5">
                  {summaryStats.upcoming}
                </p>
              </div>
              <div className="ui-surface border rounded-xl px-4 py-3">
                <p className="text-xs ui-subtle">Spese storico</p>
                <p className="text-xl font-medium ui-ink font-[var(--font-display)] tabular-nums mt-0.5 truncate">
                  {formatCurrency(summaryStats.totalSpent, db.settings.currency)}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={openNewVehicleModal}
              className="px-4 py-2.5 text-sm font-medium ui-accent-btn rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Aggiungi auto
            </button>
          </div>

          {vehicles.length === 0 ? (
            <EmptyState
              icon={<Car className="w-9 h-9" />}
              title="Nessuna automobile registrata"
              description="Aggiungi le auto di famiglia con targa, foto, proprietario e scadenze di tagliandi, revisioni, assicurazione e bollo."
              actionLabel="Aggiungi la prima auto"
              onAction={openNewVehicleModal}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-5">
              {vehicles.map((v) => {
                const sorted = [...(v.deadlines || [])]
                  .filter((d) => Boolean(d.dueDate))
                  .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
                const nextDeadline = sorted[0];
                const nextStatus = nextDeadline ? getDeadlineStatus(nextDeadline) : null;
                const insurance = (v.deadlines || []).find((d) => d.category === 'Assicurazione');
                const insStatus = insurance ? getDeadlineStatus(insurance) : null;

                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(v.id);
                      setDetailTab('deadlines');
                    }}
                    className="text-left ui-surface border rounded-xl overflow-hidden flex flex-col hover:border-[var(--accent)]/50 transition-colors group"
                  >
                    <div className="relative aspect-[16/9] w-full ui-surface-muted border-b ui-border flex items-center justify-center overflow-hidden">
                      {v.imageUrl && isSafeHref(v.imageUrl) ? (
                        <img
                          src={v.imageUrl}
                          alt={v.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                        />
                      ) : (
                        <Car className="w-10 h-10 ui-subtle opacity-40" />
                      )}
                      <span className="absolute bottom-3 left-3 px-2.5 py-1 rounded bg-[#1F1B16]/85 text-[#FAF6F0] font-mono text-xs font-semibold tracking-wider backdrop-blur-sm">
                        {v.plate}
                      </span>
                    </div>

                    <div className="p-5 space-y-3 flex-1 flex flex-col justify-between">
                      <div>
                        <p className="text-xs ui-subtle">
                          {v.brand}
                          {v.year ? ` · ${v.year}` : ''}
                          {v.fuel ? ` · ${v.fuel}` : ''}
                        </p>
                        <h3 className="text-lg font-semibold ui-ink mt-0.5 truncate">{v.name}</h3>
                        <p className="text-xs ui-muted mt-1 flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 truncate">
                            <User className="w-3.5 h-3.5 ui-subtle shrink-0" />
                            <span className="truncate">{resolveOwnerDisplay(v)}</span>
                          </span>
                          {v.odometerKm !== undefined && (
                            <span className="font-mono tabular-nums shrink-0">
                              {v.odometerKm.toLocaleString('it-IT')} km
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="pt-3 border-t ui-border space-y-1.5 text-xs">
                        {insurance && insurance.dueDate && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="ui-subtle inline-flex items-center gap-1">
                              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                              Assicurazione
                            </span>
                            <span
                              className={`font-mono tabular-nums ${
                                insStatus?.status === 'scaduta'
                                  ? 'ui-danger font-semibold'
                                  : insStatus?.status === 'scadenza'
                                    ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                    : 'ui-ink'
                              }`}
                            >
                              {formatDateIT(insurance.dueDate)}
                            </span>
                          </div>
                        )}
                        {nextDeadline && nextDeadline.id !== insurance?.id && nextDeadline.dueDate && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="ui-subtle truncate">{nextDeadline.title}</span>
                            <span
                              className={`font-mono tabular-nums shrink-0 ${
                                nextStatus?.status === 'scaduta'
                                  ? 'ui-danger font-semibold'
                                  : nextStatus?.status === 'scadenza'
                                    ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                    : 'ui-ink'
                              }`}
                            >
                              {formatDateIT(nextDeadline.dueDate)}
                            </span>
                          </div>
                        )}
                        {!insurance && !nextDeadline && (
                          <p className="ui-subtle">Nessuna scadenza impostata</p>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* CREATE / EDIT VEHICLE MODAL */}
      <Modal
        open={vehicleModalOpen}
        onClose={() => setVehicleModalOpen(false)}
        title={editingVehicle ? `Modifica "${editingVehicle.name}"` : 'Nuova automobile'}
        subtitle="Inserisci i dati del veicolo, la foto, il proprietario e le eventuali scadenze iniziali."
        width="lg"
      >
        <form onSubmit={handleSaveVehicle} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Marca *</label>
              <input
                type="text"
                required
                value={vehicleForm.brand}
                onChange={(e) => setVehicleForm({ ...vehicleForm, brand: e.target.value })}
                placeholder="es. Volkswagen"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Modello *</label>
              <input
                type="text"
                required
                value={vehicleForm.model}
                onChange={(e) => setVehicleForm({ ...vehicleForm, model: e.target.value })}
                placeholder="es. Golf 8 1.5 eTSI"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Targa *</label>
              <input
                type="text"
                required
                value={vehicleForm.plate}
                onChange={(e) => setVehicleForm({ ...vehicleForm, plate: e.target.value.toUpperCase() })}
                placeholder="es. GJ 123 AB"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono uppercase"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Nome visualizzato</label>
              <input
                type="text"
                value={vehicleForm.name}
                onChange={(e) => setVehicleForm({ ...vehicleForm, name: e.target.value })}
                placeholder="Opzionale (auto)"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Anno</label>
              <input
                type="number"
                min={1900}
                max={2100}
                value={vehicleForm.year}
                onChange={(e) => setVehicleForm({ ...vehicleForm, year: e.target.value })}
                placeholder="es. 2022"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Alimentazione</label>
              <select
                value={vehicleForm.fuel}
                onChange={(e) => setVehicleForm({ ...vehicleForm, fuel: e.target.value as VehicleFuelType })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
              >
                {FUEL_TYPES.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Chilometraggio (km)</label>
              <input
                type="number"
                min={0}
                value={vehicleForm.odometerKm}
                onChange={(e) => setVehicleForm({ ...vehicleForm, odometerKm: e.target.value })}
                placeholder="es. 42500"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Colore</label>
              <input
                type="text"
                value={vehicleForm.color}
                onChange={(e) => setVehicleForm({ ...vehicleForm, color: e.target.value })}
                placeholder="es. Grigio metallizzato"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Data acquisto</label>
              <input
                type="date"
                value={vehicleForm.purchaseDate}
                onChange={(e) => setVehicleForm({ ...vehicleForm, purchaseDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-medium ui-muted">Proprietario</label>
                {users.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setVehicleForm((prev) => ({
                        ...prev,
                        ownerMode: prev.ownerMode === 'user' ? 'custom' : 'user',
                      }))
                    }
                    className="text-[11px] ui-accent-text hover:underline"
                  >
                    {vehicleForm.ownerMode === 'user' ? 'Inserisci nome esterno' : 'Scegli dagli utenti'}
                  </button>
                )}
              </div>
              {vehicleForm.ownerMode === 'user' && users.length > 0 ? (
                <select
                  value={vehicleForm.ownerUserId}
                  onChange={(e) => setVehicleForm({ ...vehicleForm, ownerUserId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
                >
                  <option value="">Non assegnato</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {fullName(u)}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={vehicleForm.ownerName}
                  onChange={(e) => setVehicleForm({ ...vehicleForm, ownerName: e.target.value })}
                  placeholder="es. Mario Rossi"
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md"
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Numero telaio (VIN)</label>
              <input
                type="text"
                value={vehicleForm.vin}
                onChange={(e) => setVehicleForm({ ...vehicleForm, vin: e.target.value.toUpperCase() })}
                placeholder="Opzionale"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono uppercase"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Foto veicolo (JPG, PNG, WebP)</label>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={(e) => setPendingPhoto(e.target.files?.[0] || null)}
              className="w-full text-xs ui-muted file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-[var(--border-hair)] file:text-xs file:font-medium file:bg-[var(--surface-muted)] file:text-[var(--ink)]"
            />
          </div>

          {!editingVehicle && (
            <div className="border-t ui-border pt-4 space-y-3">
              <p className="text-xs font-semibold ui-ink">Scadenze iniziali (opzionali)</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium ui-muted mb-1">Scadenza assicurazione</label>
                  <input
                    type="date"
                    value={vehicleForm.initialInsuranceExpiryDate}
                    onChange={(e) =>
                      setVehicleForm({ ...vehicleForm, initialInsuranceExpiryDate: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border ui-border rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium ui-muted mb-1">Compagnia assicurativa</label>
                  <input
                    type="text"
                    value={vehicleForm.initialInsuranceProvider}
                    onChange={(e) =>
                      setVehicleForm({ ...vehicleForm, initialInsuranceProvider: e.target.value })
                    }
                    placeholder="es. UnipolSai"
                    className="w-full px-3 py-2 text-sm border ui-border rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium ui-muted mb-1">N° polizza</label>
                  <input
                    type="text"
                    value={vehicleForm.initialInsurancePolicyNumber}
                    onChange={(e) =>
                      setVehicleForm({ ...vehicleForm, initialInsurancePolicyNumber: e.target.value })
                    }
                    placeholder="Opzionale"
                    className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium ui-muted mb-1">Prossima revisione</label>
                  <input
                    type="date"
                    value={vehicleForm.initialRevisionDate}
                    onChange={(e) => setVehicleForm({ ...vehicleForm, initialRevisionDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm border ui-border rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium ui-muted mb-1">Prossimo tagliando</label>
                  <input
                    type="date"
                    value={vehicleForm.initialServiceDate}
                    onChange={(e) => setVehicleForm({ ...vehicleForm, initialServiceDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm border ui-border rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium ui-muted mb-1">Scadenza bollo</label>
                  <input
                    type="date"
                    value={vehicleForm.initialTaxDate}
                    onChange={(e) => setVehicleForm({ ...vehicleForm, initialTaxDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm border ui-border rounded-md"
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Note</label>
            <textarea
              rows={2}
              value={vehicleForm.notes}
              onChange={(e) => setVehicleForm({ ...vehicleForm, notes: e.target.value })}
              placeholder="Misura pneumatici, codice colore, officina di fiducia..."
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setVehicleModalOpen(false)}
              className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={savingVehicle}
              className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md disabled:opacity-60"
            >
              {savingVehicle ? 'Salvataggio...' : editingVehicle ? 'Salva modifiche' : 'Aggiungi auto'}
            </button>
          </div>
        </form>
      </Modal>

      {/* CREATE / EDIT DEADLINE MODAL */}
      <Modal
        open={deadlineModalOpen}
        onClose={() => setDeadlineModalOpen(false)}
        title={editingDeadline ? `Modifica "${editingDeadline.title}"` : 'Nuova scadenza veicolo'}
        width="md"
      >
        <form onSubmit={handleSaveDeadline} className="space-y-4">
          {!editingDeadline && (
            <div className="flex flex-wrap gap-1.5">
              {(['Tagliando', 'Revisione', 'Assicurazione', 'Bollo', 'Pneumatici'] as VehicleDeadlineCategory[]).map(
                (cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => openNewDeadlineModal(cat)}
                    className={`px-2.5 py-1 text-xs rounded-md border ${
                      deadlineForm.category === cat
                        ? 'ui-accent-soft border-[var(--accent)]/40 font-semibold'
                        : 'ui-surface-muted ui-muted ui-border'
                    }`}
                  >
                    {cat}
                  </button>
                ),
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Categoria *</label>
              <select
                value={deadlineForm.category}
                onChange={(e) =>
                  setDeadlineForm({ ...deadlineForm, category: e.target.value as VehicleDeadlineCategory })
                }
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
              >
                {DEADLINE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Ricorrenza</label>
              <select
                value={deadlineForm.frequencyMonths}
                onChange={(e) => setDeadlineForm({ ...deadlineForm, frequencyMonths: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
              >
                <option value="0">Una tantum</option>
                <option value="6">Ogni 6 mesi</option>
                <option value="12">Ogni anno (12 mesi)</option>
                <option value="24">Ogni 2 anni (24 mesi)</option>
                <option value="48">Ogni 4 anni (48 mesi)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Titolo *</label>
            <input
              type="text"
              required
              value={deadlineForm.title}
              onChange={(e) => setDeadlineForm({ ...deadlineForm, title: e.target.value })}
              placeholder="es. Tagliando 60.000 km / Polizza RCA"
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Data scadenza</label>
              <input
                type="date"
                value={deadlineForm.dueDate}
                onChange={(e) => setDeadlineForm({ ...deadlineForm, dueDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Scadenza km (opz.)</label>
              <input
                type="number"
                min={0}
                value={deadlineForm.dueKm}
                onChange={(e) => setDeadlineForm({ ...deadlineForm, dueKm: e.target.value })}
                placeholder="es. 60000"
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">
                {deadlineForm.category === 'Assicurazione' ? 'Compagnia assicurativa' : 'Officina / Ente'}
              </label>
              <input
                type="text"
                value={deadlineForm.provider}
                onChange={(e) => setDeadlineForm({ ...deadlineForm, provider: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Costo previsto (€)</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={deadlineForm.costEur}
                onChange={(e) => setDeadlineForm({ ...deadlineForm, costEur: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
              />
            </div>
          </div>

          {deadlineForm.category === 'Assicurazione' && (
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Numero polizza</label>
              <input
                type="text"
                value={deadlineForm.policyNumber}
                onChange={(e) => setDeadlineForm({ ...deadlineForm, policyNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Note</label>
            <textarea
              rows={2}
              value={deadlineForm.notes}
              onChange={(e) => setDeadlineForm({ ...deadlineForm, notes: e.target.value })}
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDeadlineModalOpen(false)}
              className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={savingDeadline}
              className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md disabled:opacity-60"
            >
              {savingDeadline ? 'Salvataggio...' : editingDeadline ? 'Salva modifiche' : 'Aggiungi scadenza'}
            </button>
          </div>
        </form>
      </Modal>

      {/* COMPLETE DEADLINE MODAL */}
      <Modal
        open={Boolean(completingDeadline)}
        onClose={() => setCompletingDeadline(null)}
        title={completingDeadline ? `Segna eseguito: ${completingDeadline.title}` : 'Segna eseguito'}
        subtitle={
          completingDeadline?.frequencyMonths
            ? 'Verrà salvato nello storico e la prossima scadenza verrà riprogrammata in automatico.'
            : 'Verrà salvato nello storico interventi del veicolo.'
        }
        width="md"
      >
        <form onSubmit={handleCompleteDeadline} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Data esecuzione *</label>
              <input
                type="date"
                required
                value={completeForm.completedDate}
                onChange={(e) => setCompleteForm({ ...completeForm, completedDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Km attuali</label>
              <input
                type="number"
                min={0}
                value={completeForm.odometerKm}
                onChange={(e) => setCompleteForm({ ...completeForm, odometerKm: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Costo (€)</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={completeForm.costEur}
                onChange={(e) => setCompleteForm({ ...completeForm, costEur: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Officina / Compagnia</label>
              <input
                type="text"
                value={completeForm.provider}
                onChange={(e) => setCompleteForm({ ...completeForm, provider: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Note</label>
            <textarea
              rows={2}
              value={completeForm.notes}
              onChange={(e) => setCompleteForm({ ...completeForm, notes: e.target.value })}
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCompletingDeadline(null)}
              className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={savingComplete}
              className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md disabled:opacity-60"
            >
              {savingComplete ? 'Salvataggio...' : 'Conferma e registra'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MANUAL LOG MODAL */}
      <Modal
        open={logModalOpen}
        onClose={() => setLogModalOpen(false)}
        title="Registra intervento"
        subtitle="Aggiungi una voce nello storico del veicolo (es. riparazione straordinaria o cambio lampadina)."
        width="md"
      >
        <form onSubmit={handleSaveLog} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Categoria *</label>
              <select
                value={logForm.category}
                onChange={(e) => setLogForm({ ...logForm, category: e.target.value as VehicleDeadlineCategory })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
              >
                {DEADLINE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Data *</label>
              <input
                type="date"
                required
                value={logForm.completedDate}
                onChange={(e) => setLogForm({ ...logForm, completedDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Descrizione intervento *</label>
            <input
              type="text"
              required
              value={logForm.title}
              onChange={(e) => setLogForm({ ...logForm, title: e.target.value })}
              placeholder="es. Sostituzione pastiglie freno anteriori"
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Km al momento</label>
              <input
                type="number"
                min={0}
                value={logForm.odometerKm}
                onChange={(e) => setLogForm({ ...logForm, odometerKm: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Costo (€)</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={logForm.costEur}
                onChange={(e) => setLogForm({ ...logForm, costEur: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Officina / Fornitore</label>
            <input
              type="text"
              value={logForm.provider}
              onChange={(e) => setLogForm({ ...logForm, provider: e.target.value })}
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Note</label>
            <textarea
              rows={2}
              value={logForm.notes}
              onChange={(e) => setLogForm({ ...logForm, notes: e.target.value })}
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setLogModalOpen(false)}
              className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={savingLog}
              className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md disabled:opacity-60"
            >
              {savingLog ? 'Salvataggio...' : 'Salva intervento'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
