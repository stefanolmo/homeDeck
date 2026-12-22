import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Cpu,
  Droplets,
  ExternalLink,
  FileText,
  ImagePlus,
  KeyRound,
  Link2,
  Network,
  Pencil,
  Phone,
  Plus,
  Search,
  ShieldAlert,
  SunMedium,
  Thermometer,
  Trash2,
  Wind,
  Zap,
} from 'lucide-react';
import type {
  DimoraDatabase,
  HomeSystem,
  HomeSystemMapRow,
  HomeSystemPhoto,
  HomeSystemType,
  VaultEntryPublic,
} from '../types';
import { api } from '../lib/api';
import {
  FREQUENCY_LABELS,
  MAINTENANCE_TYPE_LABELS,
  formatDateIT,
  getTaskInfo,
  getWarrantyInfo,
  isSafeHref,
  todayISO,
} from '../lib/format';
import { Modal } from './ui/Modal';
import { EmptyState } from './ui/EmptyState';

const SYSTEM_TYPES: HomeSystemType[] = [
  'Elettrico',
  'Idraulico',
  'Pavimento radiante',
  'Fotovoltaico',
  'Riscaldamento / Clima',
  'Rete e domotica',
  'Sicurezza / Allarme',
  'Altro',
];

const SYSTEM_META: Record<
  HomeSystemType,
  {
    Icon: typeof Zap;
    mapTitle: string;
    codeLabel: string;
    labelLabel: string;
    zoneLabel: string;
    specLabel: string;
    codePlaceholder: string;
    labelPlaceholder: string;
    specPlaceholder: string;
    suggestedSpecs: Array<{ key: string; placeholder: string }>;
  }
> = {
  Elettrico: {
    Icon: Zap,
    mapTitle: 'Mappa quadro elettrico',
    codeLabel: 'Sigla',
    labelLabel: 'Linea / Utenza',
    zoneLabel: 'Stanza / Zona',
    specLabel: 'Protezione / Sezione',
    codePlaceholder: 'es. F1',
    labelPlaceholder: 'es. Prese cucina',
    specPlaceholder: 'es. C16 · Diff. Tipo A · 2,5 mm²',
    suggestedSpecs: [
      { key: 'Potenza impegnata', placeholder: 'es. 6 kW trifase / monofase' },
      { key: 'Codice POD', placeholder: 'es. IT001E...' },
      { key: 'Posizione quadro generale', placeholder: 'es. Ingresso, nicchia sinistra' },
      { key: 'Tipo differenziale', placeholder: 'es. Tipo A 30mA' },
    ],
  },
  Idraulico: {
    Icon: Droplets,
    mapTitle: 'Valvole e collettori idraulici',
    codeLabel: 'Codice / Valvola',
    labelLabel: 'Linea / Utenza',
    zoneLabel: 'Stanza / Zona',
    specLabel: 'Diametro / Note tecniche',
    codePlaceholder: 'es. V1',
    labelPlaceholder: 'es. Acqua fredda bagno P1',
    specPlaceholder: 'es. Multistrato Ø20',
    suggestedSpecs: [
      { key: 'Valvola chiusura generale', placeholder: 'es. Sottoscala, sportello basso' },
      { key: 'Pressione esercizio', placeholder: 'es. 3,0 bar' },
      { key: 'Posizione collettori', placeholder: 'es. Lavanderia e bagno P1' },
      { key: 'Utenza acqua / PDR', placeholder: 'es. Codice contratto o contatore' },
    ],
  },
  'Pavimento radiante': {
    Icon: Thermometer,
    mapTitle: 'Collettori e circuiti radianti',
    codeLabel: 'Circuito',
    labelLabel: 'Zona / Descrizione',
    zoneLabel: 'Stanza / Zona',
    specLabel: 'Lunghezza / Portata',
    codePlaceholder: 'es. C1',
    labelPlaceholder: 'es. Zona giorno finestra',
    specPlaceholder: 'es. 95 m · 1,8 l/min',
    suggestedSpecs: [
      { key: 'Temperatura mandata', placeholder: 'es. 32 °C' },
      { key: 'Posizione collettori', placeholder: 'es. Corridoio zona notte' },
      { key: 'Numero zone / circuiti', placeholder: 'es. 8 circuiti' },
      { key: 'Tipo tubo e passo', placeholder: 'es. PEX-a Ø17 · passo 10 cm' },
    ],
  },
  Fotovoltaico: {
    Icon: SunMedium,
    mapTitle: 'Stringhe e componenti campo',
    codeLabel: 'Stringa / ID',
    labelLabel: 'Descrizione',
    zoneLabel: 'Falda / Posizione',
    specLabel: 'Moduli / Potenza',
    codePlaceholder: 'es. S1',
    labelPlaceholder: 'es. Falda sud principale',
    specPlaceholder: 'es. 8 x 430 Wp (3,44 kWp)',
    suggestedSpecs: [
      { key: 'Potenza nominale', placeholder: 'es. 6,0 kWp' },
      { key: 'Numero pannelli', placeholder: 'es. 14 moduli' },
      { key: 'Accumulo (batteria)', placeholder: 'es. 10 kWh LiFePO4' },
      { key: 'Inverter', placeholder: 'es. Huawei SUN2000-6KTL' },
      { key: 'Codice POD / Convenzione GSE', placeholder: 'es. Scambio sul posto / RID' },
    ],
  },
  'Riscaldamento / Clima': {
    Icon: Wind,
    mapTitle: 'Macchine, split e zone',
    codeLabel: 'Unità / ID',
    labelLabel: 'Descrizione',
    zoneLabel: 'Stanza / Zona',
    specLabel: 'Potenza / Refrigerante',
    codePlaceholder: 'es. U1',
    labelPlaceholder: 'es. Split zona giorno',
    specPlaceholder: 'es. 12.000 BTU · R32',
    suggestedSpecs: [
      { key: 'Generatore principale', placeholder: 'es. Pompa di calore / Caldaia' },
      { key: 'Pressione impianto', placeholder: 'es. 1,5 bar' },
      { key: 'Gas refrigerante', placeholder: 'es. R32' },
    ],
  },
  'Rete e domotica': {
    Icon: Network,
    mapTitle: 'Prese rete, porte e dispositivi',
    codeLabel: 'Porta / ID',
    labelLabel: 'Dispositivo / Presa',
    zoneLabel: 'Stanza / Zona',
    specLabel: 'Cavo / IP / VLAN',
    codePlaceholder: 'es. P04',
    labelPlaceholder: 'es. Presa Ethernet TV',
    specPlaceholder: 'es. Cat 6A · 192.168.1.40',
    suggestedSpecs: [
      { key: 'Posizione rack / router', placeholder: 'es. Studio, armadio alto' },
      { key: 'Operatore fibra / Linea', placeholder: 'es. FTTH 2,5 Gbps' },
      { key: 'Sottorete / Gateway', placeholder: 'es. 192.168.1.1' },
    ],
  },
  'Sicurezza / Allarme': {
    Icon: ShieldAlert,
    mapTitle: 'Zone, sensori e telecamere',
    codeLabel: 'Zona / ID',
    labelLabel: 'Sensore / Telecamera',
    zoneLabel: 'Stanza / Zona',
    specLabel: 'Tipo / Alimentazione',
    codePlaceholder: 'es. Z1',
    labelPlaceholder: 'es. Contatto porta ingresso',
    specPlaceholder: 'es. Magnetico filare / Radio',
    suggestedSpecs: [
      { key: 'Posizione centrale', placeholder: 'es. Ripostiglio, ripiano alto' },
      { key: 'Modello centrale / NVR', placeholder: 'es. Ajax Hub 2' },
      { key: 'SIM backup / Operatore', placeholder: 'es. Numero o scadenza' },
    ],
  },
  Altro: {
    Icon: Cpu,
    mapTitle: 'Mappa tecnica elementi',
    codeLabel: 'Codice',
    labelLabel: 'Elemento',
    zoneLabel: 'Stanza / Zona',
    specLabel: 'Specifica',
    codePlaceholder: 'es. E1',
    labelPlaceholder: 'es. Centralina principale',
    specPlaceholder: 'Dettagli tecnici',
    suggestedSpecs: [
      { key: 'Posizione principale', placeholder: 'es. Locale tecnico' },
    ],
  },
};

interface SystemsViewProps {
  db: DimoraDatabase;
  isAdmin?: boolean;
  initialSystemId?: string;
  onNavigateSection: (section: 'warranties' | 'maintenance' | 'maintainers' | 'documents') => void;
  onOpenVault?: (systemId?: string, entryId?: string) => void;
  onOpenMaintenance?: (systemId: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

export function SystemsView({
  db,
  isAdmin = false,
  initialSystemId,
  onNavigateSection,
  onOpenVault,
  onOpenMaintenance,
  onRefresh,
  onToast,
}: SystemsViewProps) {
  const systems = db.systems || [];
  const [selectedId, setSelectedId] = useState<string | null>(initialSystemId || null);
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [detailTab, setDetailTab] = useState<'overview' | 'photos' | 'docs'>('overview');
  const [mapQuery, setMapQuery] = useState('');
  const [photoRoomFilter, setPhotoRoomFilter] = useState('all');
  const [vaultEntries, setVaultEntries] = useState<VaultEntryPublic[]>([]);

  useEffect(() => {
    if (initialSystemId && systems.some((s) => s.id === initialSystemId)) {
      setSelectedId(initialSystemId);
    }
  }, [initialSystemId, systems]);

  useEffect(() => {
    if (!isAdmin) {
      setVaultEntries([]);
      return;
    }
    let cancelled = false;
    api
      .vaultStatus()
      .then((res) => {
        if (!cancelled) setVaultEntries(res.entries || []);
      })
      .catch(() => {
        // non-blocking metadata fetch
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, selectedId]);

  const roomMap = useMemo(() => new Map(db.rooms.map((r) => [r.id, r.name])), [db.rooms]);
  const maintainerMap = useMemo(() => new Map(db.maintainers.map((m) => [m.id, m])), [db.maintainers]);
  const assetMap = useMemo(() => new Map(db.assets.map((a) => [a.id, a])), [db.assets]);
  const docMap = useMemo(() => new Map(db.documents.map((d) => [d.id, d])), [db.documents]);

  const selectedSystem = useMemo(
    () => systems.find((s) => s.id === selectedId) || null,
    [systems, selectedId],
  );

  const filteredSystems = useMemo(() => {
    if (typeFilter === 'all') return systems;
    return systems.filter((s) => s.type === typeFilter);
  }, [systems, typeFilter]);

  // System create / edit modal
  const [sysModalOpen, setSysModalOpen] = useState(false);
  const [editingSys, setEditingSys] = useState<HomeSystem | null>(null);
  const [savingSys, setSavingSys] = useState(false);
  const [sysForm, setSysForm] = useState({
    name: '',
    type: 'Elettrico' as HomeSystemType,
    summary: '',
    installDate: '',
    installerId: '',
    emergencyInfo: '',
    notes: '',
    specRows: [] as Array<{ key: string; value: string }>,
  });

  // Map row modal
  const [rowModalOpen, setRowModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<HomeSystemMapRow | null>(null);
  const [savingRow, setSavingRow] = useState(false);
  const [rowForm, setRowForm] = useState({
    code: '',
    label: '',
    roomId: '',
    zone: '',
    spec: '',
    notes: '',
  });

  // Photo upload & lightbox modals
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoForm, setPhotoForm] = useState({
    title: '',
    roomId: '',
    takenDate: todayISO(),
    notes: '',
  });
  const [lightboxPhoto, setLightboxPhoto] = useState<HomeSystemPhoto | null>(null);

  // Link asset / document modals
  const [linkAssetModalOpen, setLinkAssetModalOpen] = useState(false);
  const [linkDocModalOpen, setLinkDocModalOpen] = useState(false);

  const buildDefaultSpecRows = (type: HomeSystemType) =>
    SYSTEM_META[type].suggestedSpecs.map((s) => ({ key: s.key, value: '' }));

  const openNewSystemModal = (presetType?: HomeSystemType) => {
    const t = presetType || 'Elettrico';
    setEditingSys(null);
    setSysForm({
      name: '',
      type: t,
      summary: '',
      installDate: '',
      installerId: '',
      emergencyInfo: '',
      notes: '',
      specRows: buildDefaultSpecRows(t),
    });
    setSysModalOpen(true);
  };

  const openEditSystemModal = (sys: HomeSystem) => {
    setEditingSys(sys);
    const existingSpecs = Object.entries(sys.keySpecs || {}).map(([key, value]) => ({ key, value }));
    setSysForm({
      name: sys.name,
      type: sys.type,
      summary: sys.summary || '',
      installDate: sys.installDate || '',
      installerId: sys.installerId || '',
      emergencyInfo: sys.emergencyInfo || '',
      notes: sys.notes || '',
      specRows: existingSpecs.length > 0 ? existingSpecs : buildDefaultSpecRows(sys.type),
    });
    setSysModalOpen(true);
  };

  const handleSaveSystem = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSys(true);
    try {
      const keySpecs: Record<string, string> = {};
      for (const row of sysForm.specRows) {
        const k = row.key.trim();
        const v = row.value.trim();
        if (k && v) keySpecs[k] = v;
      }
      const payload = {
        name: sysForm.name.trim(),
        type: sysForm.type,
        summary: sysForm.summary.trim() || undefined,
        installDate: sysForm.installDate || undefined,
        installerId: sysForm.installerId || undefined,
        emergencyInfo: sysForm.emergencyInfo.trim() || undefined,
        keySpecs,
        notes: sysForm.notes.trim() || undefined,
      };
      if (editingSys) {
        await api.updateSystem(editingSys.id, payload);
        onToast('Impianto aggiornato');
      } else {
        const created = await api.createSystem(payload);
        setSelectedId(created.id);
        setDetailTab('overview');
        onToast(`"${created.name}" creato`);
      }
      await onRefresh();
      setSysModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio impianto', 'err');
    } finally {
      setSavingSys(false);
    }
  };

  const handleDeleteSystem = async (sys: HomeSystem) => {
    try {
      await api.deleteSystem(sys.id);
      if (selectedId === sys.id) setSelectedId(null);
      await onRefresh();
      onToast(`"${sys.name}" eliminato`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione impianto', 'err');
    }
  };

  // Map rows
  const openNewRowModal = () => {
    setEditingRow(null);
    setRowForm({ code: '', label: '', roomId: '', zone: '', spec: '', notes: '' });
    setRowModalOpen(true);
  };

  const openEditRowModal = (row: HomeSystemMapRow) => {
    setEditingRow(row);
    setRowForm({
      code: row.code || '',
      label: row.label,
      roomId: row.roomId || '',
      zone: row.zone || '',
      spec: row.spec || '',
      notes: row.notes || '',
    });
    setRowModalOpen(true);
  };

  const handleSaveRow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSystem) return;
    setSavingRow(true);
    try {
      const payload = {
        code: rowForm.code.trim() || undefined,
        label: rowForm.label.trim(),
        roomId: rowForm.roomId || undefined,
        zone: rowForm.zone.trim() || undefined,
        spec: rowForm.spec.trim() || undefined,
        notes: rowForm.notes.trim() || undefined,
      };
      if (editingRow) {
        await api.updateSystemMapRow(selectedSystem.id, editingRow.id, payload);
        onToast('Riga aggiornata');
      } else {
        await api.createSystemMapRow(selectedSystem.id, payload);
        onToast('Riga aggiunta alla mappa');
      }
      await onRefresh();
      setRowModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio riga', 'err');
    } finally {
      setSavingRow(false);
    }
  };

  const handleDeleteRow = async (rowId: string) => {
    if (!selectedSystem) return;
    try {
      await api.deleteSystemMapRow(selectedSystem.id, rowId);
      await onRefresh();
      onToast('Riga rimossa');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione riga', 'err');
    }
  };

  // Photos
  const handleUploadPhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSystem || !photoFile) return;
    setSavingPhoto(true);
    try {
      const fd = new FormData();
      fd.append('image', photoFile);
      if (photoForm.title.trim()) fd.append('title', photoForm.title.trim());
      if (photoForm.roomId) fd.append('roomId', photoForm.roomId);
      if (photoForm.takenDate) fd.append('takenDate', photoForm.takenDate);
      if (photoForm.notes.trim()) fd.append('notes', photoForm.notes.trim());
      await api.uploadSystemPhoto(selectedSystem.id, fd);
      await onRefresh();
      setPhotoModalOpen(false);
      setPhotoFile(null);
      setPhotoForm({ title: '', roomId: '', takenDate: todayISO(), notes: '' });
      onToast('Foto caricata');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore caricamento foto', 'err');
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleDeletePhoto = async (photoId: string) => {
    if (!selectedSystem) return;
    try {
      await api.deleteSystemPhoto(selectedSystem.id, photoId);
      if (lightboxPhoto?.id === photoId) setLightboxPhoto(null);
      await onRefresh();
      onToast('Foto rimossa');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore rimozione foto', 'err');
    }
  };

  // Link/Unlink Assets & Documents
  const toggleLinkedAsset = async (assetId: string) => {
    if (!selectedSystem) return;
    const current = selectedSystem.assetIds || [];
    const next = current.includes(assetId)
      ? current.filter((id) => id !== assetId)
      : [...current, assetId];
    try {
      await api.updateSystem(selectedSystem.id, { assetIds: next });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore aggiornamento collegamento', 'err');
    }
  };

  const toggleLinkedDoc = async (docId: string) => {
    if (!selectedSystem) return;
    const current = selectedSystem.documentIds || [];
    const next = current.includes(docId)
      ? current.filter((id) => id !== docId)
      : [...current, docId];
    try {
      await api.updateSystem(selectedSystem.id, { documentIds: next });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore aggiornamento collegamento', 'err');
    }
  };

  // Derived data for detail view
  const filteredMapRows = useMemo(() => {
    if (!selectedSystem) return [];
    const q = mapQuery.trim().toLowerCase();
    return (selectedSystem.mapRows || []).filter((r) => {
      if (!q) return true;
      const roomName = r.roomId ? roomMap.get(r.roomId) || '' : '';
      return `${r.code || ''} ${r.label} ${r.zone || ''} ${roomName} ${r.spec || ''} ${r.notes || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [selectedSystem, mapQuery, roomMap]);

  const filteredPhotos = useMemo(() => {
    if (!selectedSystem) return [];
    return (selectedSystem.photos || []).filter((p) =>
      photoRoomFilter === 'all' ? true : p.roomId === photoRoomFilter,
    );
  }, [selectedSystem, photoRoomFilter]);

  const linkedAssets = useMemo(() => {
    if (!selectedSystem) return [];
    return (selectedSystem.assetIds || [])
      .map((id) => assetMap.get(id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a));
  }, [selectedSystem, assetMap]);

  const linkedDocs = useMemo(() => {
    if (!selectedSystem) return [];
    return (selectedSystem.documentIds || [])
      .map((id) => docMap.get(id))
      .filter((d): d is NonNullable<typeof d> => Boolean(d));
  }, [selectedSystem, docMap]);

  const relatedTasks = useMemo(() => {
    if (!selectedSystem) return [];
    const idSet = new Set(selectedSystem.assetIds || []);
    return db.maintenanceTasks.filter(
      (t) => t.systemId === selectedSystem.id || (t.assetId && idSet.has(t.assetId)),
    );
  }, [selectedSystem, db.maintenanceTasks]);

  const sysMeta = selectedSystem ? SYSTEM_META[selectedSystem.type] : null;
  const installer = selectedSystem?.installerId ? maintainerMap.get(selectedSystem.installerId) : undefined;

  return (
    <div className="space-y-6">
      {selectedSystem && sysMeta ? (
        /* DETAIL VIEW */
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedId(null);
                setMapQuery('');
                setPhotoRoomFilter('all');
              }}
              className="px-3 py-1.5 text-sm font-medium ui-muted hover:ui-ink ui-surface border ui-border rounded-lg inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" />
              Tutti gli impianti
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openEditSystemModal(selectedSystem)}
                className="px-3.5 py-2 text-xs font-medium ui-muted border ui-border ui-row-hover rounded-lg inline-flex items-center gap-1.5"
              >
                <Pencil className="w-3.5 h-3.5" />
                Modifica scheda
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteSystem(selectedSystem)}
                className="px-3.5 py-2 text-xs font-medium ui-danger border border-red-500/30 hover:bg-red-500/10 rounded-lg inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Elimina
              </button>
            </div>
          </div>

          {/* Header & Emergency Card */}
          <section className="ui-surface border rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-4 min-w-0">
                <span className="w-12 h-12 rounded-xl ui-accent-soft flex items-center justify-center shrink-0">
                  <sysMeta.Icon className="w-6 h-6" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-medium ui-subtle">
                    {selectedSystem.type}
                    {selectedSystem.installDate ? ` · Installato il ${formatDateIT(selectedSystem.installDate)}` : ''}
                  </p>
                  <h2 className="text-2xl font-semibold ui-ink mt-0.5">{selectedSystem.name}</h2>
                  {selectedSystem.summary && (
                    <p className="text-sm ui-muted mt-1 max-w-2xl">{selectedSystem.summary}</p>
                  )}
                </div>
              </div>

              {installer && (
                <div className="rounded-lg border ui-border ui-surface-muted px-4 py-2.5 text-xs shrink-0">
                  <p className="ui-subtle">Installatore / Tecnico</p>
                  <p className="font-semibold ui-ink mt-0.5">{installer.companyName}</p>
                  {installer.phone && (
                    <a
                      href={`tel:${installer.phone.replace(/\s+/g, '')}`}
                      className="inline-flex items-center gap-1 ui-accent-text font-mono mt-0.5 hover:underline"
                    >
                      <Phone className="w-3 h-3" />
                      {installer.phone}
                    </a>
                  )}
                </div>
              )}
            </div>

            {selectedSystem.emergencyInfo && (
              <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-4 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0 text-sm">
                  <p className="font-semibold text-amber-900 dark:text-amber-200">
                    In caso di emergenza
                  </p>
                  <p className="text-amber-950/90 dark:text-amber-100/90 mt-0.5 whitespace-pre-line leading-relaxed">
                    {selectedSystem.emergencyInfo}
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* Detail Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 border-b ui-border pb-3">
            <button
              type="button"
              onClick={() => setDetailTab('overview')}
              className={`px-3.5 py-2 text-sm font-medium rounded-md inline-flex items-center gap-2 transition-colors ${
                detailTab === 'overview'
                  ? 'ui-accent-btn'
                  : 'ui-muted hover:text-[var(--ink)] hover:ui-surface-muted'
              }`}
            >
              <sysMeta.Icon className="w-4 h-4" />
              Riepilogo e mappa
              <span className={`font-mono text-xs ${detailTab === 'overview' ? 'text-white/75' : 'ui-subtle'}`}>
                {(selectedSystem.mapRows || []).length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDetailTab('photos')}
              className={`px-3.5 py-2 text-sm font-medium rounded-md inline-flex items-center gap-2 transition-colors ${
                detailTab === 'photos'
                  ? 'ui-accent-btn'
                  : 'ui-muted hover:text-[var(--ink)] hover:ui-surface-muted'
              }`}
            >
              <Camera className="w-4 h-4" />
              Foto cantiere
              <span className={`font-mono text-xs ${detailTab === 'photos' ? 'text-white/75' : 'ui-subtle'}`}>
                {(selectedSystem.photos || []).length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDetailTab('docs')}
              className={`px-3.5 py-2 text-sm font-medium rounded-md inline-flex items-center gap-2 transition-colors ${
                detailTab === 'docs'
                  ? 'ui-accent-btn'
                  : 'ui-muted hover:text-[var(--ink)] hover:ui-surface-muted'
              }`}
            >
              <FileText className="w-4 h-4" />
              Documenti e manutenzioni
              <span className={`font-mono text-xs ${detailTab === 'docs' ? 'text-white/75' : 'ui-subtle'}`}>
                {linkedDocs.length + relatedTasks.length}
              </span>
            </button>
          </div>

          {detailTab === 'overview' && (
            <div className="space-y-6">
              {/* Key Specs */}
              {Object.keys(selectedSystem.keySpecs || {}).length > 0 && (
                <section className="ui-surface border rounded-xl p-6">
                  <h3 className="text-base font-medium ui-ink mb-4">Dati tecnici principali</h3>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
                    {Object.entries(selectedSystem.keySpecs).map(([k, v]) => (
                      <div key={k} className="rounded-lg ui-surface-muted border ui-border px-3.5 py-2.5">
                        <dt className="text-xs ui-subtle">{k}</dt>
                        <dd className="font-medium ui-ink mt-0.5 break-words">{v}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}

              {/* Structured Map Table */}
              <section className="ui-surface border rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b ui-border flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-medium ui-ink">{sysMeta.mapTitle}</h3>
                    <p className="text-xs ui-subtle mt-0.5">
                      {(selectedSystem.mapRows || []).length} elementi mappati
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(selectedSystem.mapRows || []).length > 0 && (
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 ui-subtle absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="search"
                          value={mapQuery}
                          onChange={(e) => setMapQuery(e.target.value)}
                          placeholder="Filtra..."
                          className="pl-8 pr-3 py-1.5 text-xs border ui-border rounded-md w-44"
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={openNewRowModal}
                      className="px-3 py-1.5 text-xs font-medium ui-accent-btn rounded-md inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Aggiungi riga
                    </button>
                  </div>
                </div>

                {filteredMapRows.length === 0 ? (
                  <div className="p-8 text-center text-sm ui-subtle">
                    {(selectedSystem.mapRows || []).length === 0
                      ? 'Nessuna voce mappata. Aggiungi interruttori, valvole, circuiti o stringhe per consultarli rapidamente.'
                      : 'Nessun risultato per il filtro inserito.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="ui-surface-muted border-b ui-border text-xs ui-subtle">
                        <tr>
                          <th className="px-5 py-3 font-medium whitespace-nowrap">{sysMeta.codeLabel}</th>
                          <th className="px-5 py-3 font-medium">{sysMeta.labelLabel}</th>
                          <th className="px-5 py-3 font-medium">{sysMeta.zoneLabel}</th>
                          <th className="px-5 py-3 font-medium">{sysMeta.specLabel}</th>
                          <th className="px-5 py-3 font-medium text-right whitespace-nowrap">Azioni</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y ui-divider">
                        {filteredMapRows.map((row) => {
                          const zoneText = [row.roomId ? roomMap.get(row.roomId) : '', row.zone]
                            .filter(Boolean)
                            .join(' · ');
                          return (
                            <tr key={row.id} className="ui-row-hover">
                              <td className="px-5 py-3 font-mono text-xs font-semibold ui-ink whitespace-nowrap">
                                {row.code || '—'}
                              </td>
                              <td className="px-5 py-3">
                                <p className="font-medium ui-ink">{row.label}</p>
                                {row.notes && <p className="text-xs ui-subtle mt-0.5">{row.notes}</p>}
                              </td>
                              <td className="px-5 py-3 ui-muted">{zoneText || '—'}</td>
                              <td className="px-5 py-3 font-mono text-xs ui-muted">{row.spec || '—'}</td>
                              <td className="px-5 py-3 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => openEditRowModal(row)}
                                  aria-label={`Modifica ${row.label}`}
                                  className="p-1.5 ui-subtle hover:ui-ink rounded"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteRow(row.id)}
                                  aria-label={`Elimina ${row.label}`}
                                  className="p-1.5 ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/15 rounded ml-1"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Linked Device Accounts (from Master Password Vault, Admin only) */}
              {isAdmin && (() => {
                const linkedAccounts = vaultEntries.filter((v) => v.systemId === selectedSystem.id);
                return (
                  <section className="ui-surface border rounded-xl overflow-hidden">
                    <div className="px-6 py-4 border-b ui-border flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-base font-medium ui-ink">Account e accessi collegati</h3>
                        <p className="text-xs ui-subtle mt-0.5">
                          Elenco dei dispositivi associati (password, PIN e QR Wi-Fi protetti nella cassaforte cifrata).
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenVault?.(selectedSystem.id)}
                        className="px-3 py-1.5 text-xs font-medium ui-muted border ui-border ui-row-hover rounded-md inline-flex items-center gap-1.5"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        Gestisci in Accessi
                      </button>
                    </div>

                    {linkedAccounts.length === 0 ? (
                      <p className="p-6 text-sm ui-subtle text-center">
                        Nessun account collegato a questo impianto (es. router, switch, Wi-Fi, inverter, pompa di calore).
                      </p>
                    ) : (
                      <div className="divide-y ui-divider">
                        {linkedAccounts.map((acc) => (
                          <div key={acc.id} className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-medium ui-ink">{acc.title}</p>
                              <p className="text-xs ui-subtle font-mono truncate">
                                {[acc.category, acc.ssid ? `SSID ${acc.ssid}` : '', acc.hostOrUrl || '', acc.username ? `utente ${acc.username}` : '']
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onOpenVault?.(selectedSystem.id, acc.id)}
                              className="text-xs font-medium ui-accent-text hover:underline shrink-0"
                            >
                              Apri in cassaforte →
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                );
              })()}

              {/* Linked Assets (from Warranties) */}
              <section className="ui-surface border rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b ui-border flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-medium ui-ink">Componenti e apparati collegati</h3>
                    <p className="text-xs ui-subtle mt-0.5">
                      Collegati da Garanzie e apparati (senza duplicare seriali e scadenze).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLinkAssetModalOpen(true)}
                    className="px-3 py-1.5 text-xs font-medium ui-muted border ui-border ui-row-hover rounded-md inline-flex items-center gap-1.5"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    Collega apparato
                  </button>
                </div>

                {linkedAssets.length === 0 ? (
                  <p className="p-6 text-sm ui-subtle text-center">
                    Nessun apparato collegato (es. inverter, accumulo, caldaia, pompa di calore).
                  </p>
                ) : (
                  <div className="divide-y ui-divider">
                    {linkedAssets.map((a) => {
                      const wi = getWarrantyInfo(a, db.settings.warningDaysAhead);
                      return (
                        <div key={a.id} className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium ui-ink">{a.name}</p>
                            <p className="text-xs ui-subtle">
                              {a.brand} {a.model}
                              {a.serialNumber ? ` · S/N ${a.serialNumber}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-3 text-xs">
                            <span
                              className={
                                wi.status === 'scaduta'
                                  ? 'ui-danger'
                                  : wi.status === 'scadenza'
                                    ? 'text-amber-700 dark:text-amber-400 font-medium'
                                    : 'ui-subtle'
                              }
                            >
                              {wi.status === 'scaduta' ? 'Garanzia scaduta' : `Garanzia fino al ${formatDateIT(wi.expiryDate)}`}
                            </span>
                            <button
                              type="button"
                              onClick={() => onNavigateSection('warranties')}
                              className="ui-accent-text hover:underline"
                            >
                              Apri →
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Linked Device Accounts (from Master Password Vault, Admin only) */}
              {isAdmin && (() => {
                const linkedAccounts = vaultEntries.filter((v) => v.systemId === selectedSystem.id);
                return (
                  <section className="ui-surface border rounded-xl overflow-hidden">
                    <div className="px-6 py-4 border-b ui-border flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-base font-medium ui-ink">Account e accessi collegati</h3>
                        <p className="text-xs ui-subtle mt-0.5">
                          Elenco dei dispositivi associati (password, PIN e QR Wi-Fi protetti nella cassaforte cifrata).
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenVault?.(selectedSystem.id)}
                        className="px-3 py-1.5 text-xs font-medium ui-muted border ui-border ui-row-hover rounded-md inline-flex items-center gap-1.5"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        Gestisci in Accessi
                      </button>
                    </div>

                    {linkedAccounts.length === 0 ? (
                      <p className="p-6 text-sm ui-subtle text-center">
                        Nessun account collegato a questo impianto (es. router, switch, Wi-Fi, inverter, pompa di calore).
                      </p>
                    ) : (
                      <div className="divide-y ui-divider">
                        {linkedAccounts.map((acc) => (
                          <div key={acc.id} className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-medium ui-ink">{acc.title}</p>
                              <p className="text-xs ui-subtle font-mono truncate">
                                {[acc.category, acc.ssid ? `SSID ${acc.ssid}` : '', acc.hostOrUrl || '', acc.username ? `utente ${acc.username}` : '']
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onOpenVault?.(selectedSystem.id, acc.id)}
                              className="text-xs font-medium ui-accent-text hover:underline shrink-0"
                            >
                              Apri in cassaforte →
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                );
              })()}

              {selectedSystem.notes && (
                <section className="ui-surface border rounded-xl p-6">
                  <h3 className="text-sm font-semibold ui-ink mb-1.5">Note generali</h3>
                  <p className="text-sm ui-muted whitespace-pre-line leading-relaxed">
                    {selectedSystem.notes}
                  </p>
                </section>
              )}
            </div>
          )}

          {detailTab === 'photos' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <select
                  value={photoRoomFilter}
                  onChange={(e) => setPhotoRoomFilter(e.target.value)}
                  className="px-3 py-2 text-xs border ui-border rounded-lg bg-[var(--surface)]"
                >
                  <option value="all">Tutte le stanze</option>
                  {db.rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setPhotoModalOpen(true)}
                  className="px-3.5 py-2 text-sm font-medium ui-accent-btn rounded-lg inline-flex items-center gap-1.5"
                >
                  <ImagePlus className="w-4 h-4" />
                  Carica foto cantiere
                </button>
              </div>

              {filteredPhotos.length === 0 ? (
                <EmptyState
                  icon={<Camera className="w-8 h-8" />}
                  title="Nessuna foto archiviata"
                  description="Conserva qui le foto fatte prima di chiudere tracce nei muri, massetti o controsoffitti per sapere sempre dove passano tubi e cavi."
                  actionLabel="Carica la prima foto"
                  onAction={() => setPhotoModalOpen(true)}
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-4">
                  {filteredPhotos.map((p) => (
                    <div key={p.id} className="ui-surface border rounded-xl overflow-hidden flex flex-col">
                      <button
                        type="button"
                        onClick={() => setLightboxPhoto(p)}
                        className="aspect-[4/3] w-full ui-surface-muted overflow-hidden border-b ui-border"
                      >
                        <img
                          src={isSafeHref(p.imageUrl) ? p.imageUrl : ''}
                          alt={p.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover hover:scale-[1.03] transition-transform duration-300"
                        />
                      </button>
                      <div className="p-3.5 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium ui-ink truncate">{p.title}</p>
                          <p className="text-xs ui-subtle mt-0.5">
                            {[p.roomId ? roomMap.get(p.roomId) : '', p.takenDate ? formatDateIT(p.takenDate) : '']
                              .filter(Boolean)
                              .join(' · ') || 'Foto impianto'}
                          </p>
                          {p.notes && <p className="text-xs ui-muted mt-1 line-clamp-2">{p.notes}</p>}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeletePhoto(p.id)}
                          aria-label={`Elimina ${p.title}`}
                          className="p-1.5 ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/15 rounded shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {detailTab === 'docs' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              <section className="ui-surface border rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b ui-border flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-medium ui-ink">Documenti e certificazioni</h3>
                    <p className="text-xs ui-subtle mt-0.5">DiCo, schemi unifilari, progetti e contratti GSE.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLinkDocModalOpen(true)}
                    className="px-3 py-1.5 text-xs font-medium ui-muted border ui-border ui-row-hover rounded-md inline-flex items-center gap-1.5"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    Collega documento
                  </button>
                </div>

                {linkedDocs.length === 0 ? (
                  <p className="p-6 text-sm ui-subtle text-center">
                    Nessun documento collegato. Puoi caricare PDF in{' '}
                    <button
                      type="button"
                      onClick={() => onNavigateSection('documents')}
                      className="ui-accent-text hover:underline"
                    >
                      Documenti e manuali
                    </button>{' '}
                    e poi collegarli qui.
                  </p>
                ) : (
                  <div className="divide-y ui-divider">
                    {linkedDocs.map((d) => (
                      <div key={d.id} className="px-6 py-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium ui-ink truncate">{d.title}</p>
                          <p className="text-xs ui-subtle truncate">{d.category}</p>
                        </div>
                        {isSafeHref(d.url) && (
                          <a
                            href={d.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-medium ui-accent-text inline-flex items-center gap-1 hover:underline shrink-0"
                          >
                            Apri
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="ui-surface border rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b ui-border flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-medium ui-ink">Manutenzioni correlate</h3>
                    <p className="text-xs ui-subtle mt-0.5">
                      Collegate direttamente a questo impianto o agli apparati associati.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenMaintenance
                        ? onOpenMaintenance(selectedSystem.id)
                        : onNavigateSection('maintenance')
                    }
                    className="text-xs font-medium ui-accent-text hover:underline shrink-0"
                  >
                    Apri scheduler →
                  </button>
                </div>

                {relatedTasks.length === 0 ? (
                  <p className="p-6 text-sm ui-subtle text-center">
                    Nessuna manutenzione collegata a questo impianto o ai suoi apparati.
                  </p>
                ) : (
                  <div className="divide-y ui-divider">
                    {relatedTasks.map((t) => {
                      const info = getTaskInfo(t, 30);
                      const isExtra = t.maintenanceType === 'straordinaria';
                      return (
                        <div key={t.id} className="px-6 py-3.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-medium ui-ink truncate">{t.title}</p>
                              {isExtra && (
                                <span className="text-xs font-semibold ui-warn">
                                  Straordinaria
                                </span>
                              )}
                            </div>
                            <p className="text-xs ui-subtle font-mono">
                              {MAINTENANCE_TYPE_LABELS[t.maintenanceType || 'ordinaria']} · {FREQUENCY_LABELS[t.frequency]} · {t.frequency === 'una-tantum' ? 'Data' : 'Scadenza'}: {formatDateIT(t.nextDueDate)}
                            </p>
                          </div>
                          <span
                            className={`text-xs shrink-0 ${
                              info.status === 'scaduta'
                                ? 'ui-danger font-semibold'
                                : info.status === 'scadenza'
                                  ? 'text-amber-700 dark:text-amber-400 font-semibold'
                                  : info.status === 'completata'
                                    ? 'ui-ok font-medium'
                                    : 'ui-subtle'
                            }`}
                          >
                            {info.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}
        </>
      ) : (
        /* LIST VIEW */
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTypeFilter('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  typeFilter === 'all'
                    ? 'ui-accent-btn border-transparent'
                    : 'ui-surface ui-muted ui-border hover:ui-ink'
                }`}
              >
                Tutti ({systems.length})
              </button>
              {SYSTEM_TYPES.filter((t) => systems.some((s) => s.type === t)).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                    typeFilter === t
                      ? 'ui-accent-soft border-[var(--accent)]/40 font-semibold'
                      : 'ui-surface ui-muted ui-border hover:ui-ink'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => openNewSystemModal()}
              className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Nuovo impianto
            </button>
          </div>

          {filteredSystems.length === 0 ? (
            <EmptyState
              icon={<Zap className="w-9 h-9" />}
              title="Nessun impianto registrato"
              description="Crea una scheda per impianto elettrico, idraulico, pavimento radiante o fotovoltaico con istruzioni d’emergenza, mappe tecniche, foto dei lavori e collegamenti a garanzie e documenti."
              actionLabel="Aggiungi il primo impianto"
              onAction={() => openNewSystemModal('Elettrico')}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-5">
              {filteredSystems.map((sys) => {
                const meta = SYSTEM_META[sys.type];
                const inst = sys.installerId ? maintainerMap.get(sys.installerId) : undefined;
                return (
                  <button
                    key={sys.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(sys.id);
                      setDetailTab('overview');
                    }}
                    className="text-left ui-surface border rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-[var(--accent)]/50 transition-colors"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <span className="w-10 h-10 rounded-lg ui-accent-soft flex items-center justify-center shrink-0">
                          <meta.Icon className="w-5 h-5" />
                        </span>
                        <span className="text-xs ui-subtle">{sys.type}</span>
                      </div>

                      <div>
                        <h3 className="text-lg font-semibold ui-ink">{sys.name}</h3>
                        {sys.summary && (
                          <p className="text-xs ui-muted mt-1 line-clamp-2">{sys.summary}</p>
                        )}
                      </div>

                      {sys.emergencyInfo && (
                        <p className="text-xs text-amber-800 dark:text-amber-300 inline-flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          Scheda emergenza presente
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t ui-border flex flex-wrap items-center justify-between gap-2 text-xs ui-subtle">
                      <span className="tabular-nums">
                        {(sys.mapRows || []).length} voci · {(sys.photos || []).length} foto ·{' '}
                        {(sys.assetIds || []).length} apparati
                      </span>
                      {inst && <span className="truncate max-w-[140px]">{inst.companyName}</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* CREATE / EDIT SYSTEM MODAL */}
      <Modal
        open={sysModalOpen}
        onClose={() => setSysModalOpen(false)}
        title={editingSys ? `Modifica "${editingSys.name}"` : 'Nuovo impianto'}
        subtitle="Raccogli istruzioni d’emergenza, dati tecnici e installatore di riferimento."
        width="lg"
      >
        <form onSubmit={handleSaveSystem} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Tipologia *</label>
              <select
                value={sysForm.type}
                onChange={(e) => {
                  const nextType = e.target.value as HomeSystemType;
                  setSysForm((prev) => ({
                    ...prev,
                    type: nextType,
                    specRows: editingSys ? prev.specRows : buildDefaultSpecRows(nextType),
                  }));
                }}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
              >
                {SYSTEM_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Nome impianto *</label>
              <input
                type="text"
                required
                value={sysForm.name}
                onChange={(e) => setSysForm({ ...sysForm, name: e.target.value })}
                placeholder={`es. Impianto ${sysForm.type.toLowerCase()} principale`}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Data installazione</label>
              <input
                type="date"
                value={sysForm.installDate}
                onChange={(e) => setSysForm({ ...sysForm, installDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Installatore / Tecnico</label>
              <select
                value={sysForm.installerId}
                onChange={(e) => setSysForm({ ...sysForm, installerId: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
              >
                <option value="">Nessuno selezionato</option>
                {db.maintainers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.companyName} ({m.specialty})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Descrizione breve</label>
            <input
              type="text"
              value={sysForm.summary}
              onChange={(e) => setSysForm({ ...sysForm, summary: e.target.value })}
              placeholder="es. Distribuzione principale appartamento e quadro garage"
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">
              Cosa fare in emergenza (mostrato in alto)
            </label>
            <textarea
              rows={2}
              value={sysForm.emergencyInfo}
              onChange={(e) => setSysForm({ ...sysForm, emergencyInfo: e.target.value })}
              placeholder="es. Per staccare tutto abbassare il generale Q0 nell’ingresso. Valvola acqua generale nel sottoscala."
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>

          <div className="border-t ui-border pt-3 space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold ui-ink">Dati tecnici principali</p>
              <button
                type="button"
                onClick={() =>
                  setSysForm((prev) => ({
                    ...prev,
                    specRows: [...prev.specRows, { key: '', value: '' }],
                  }))
                }
                className="text-xs font-medium ui-accent-text hover:underline"
              >
                + Aggiungi campo
              </button>
            </div>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {sysForm.specRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    value={row.key}
                    onChange={(e) =>
                      setSysForm((prev) => {
                        const next = [...prev.specRows];
                        next[idx] = { ...next[idx], key: e.target.value };
                        return { ...prev, specRows: next };
                      })
                    }
                    placeholder="Etichetta"
                    className="col-span-5 px-2.5 py-1.5 text-xs border ui-border rounded-md"
                  />
                  <input
                    type="text"
                    value={row.value}
                    onChange={(e) =>
                      setSysForm((prev) => {
                        const next = [...prev.specRows];
                        next[idx] = { ...next[idx], value: e.target.value };
                        return { ...prev, specRows: next };
                      })
                    }
                    placeholder={
                      SYSTEM_META[sysForm.type].suggestedSpecs.find((s) => s.key === row.key)?.placeholder ||
                      'Valore'
                    }
                    className="col-span-6 px-2.5 py-1.5 text-xs border ui-border rounded-md"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setSysForm((prev) => ({
                        ...prev,
                        specRows: prev.specRows.filter((_, i) => i !== idx),
                      }))
                    }
                    aria-label="Rimuovi campo"
                    className="col-span-1 p-1 ui-subtle hover:text-[var(--status-danger)] flex justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Note</label>
            <textarea
              rows={2}
              value={sysForm.notes}
              onChange={(e) => setSysForm({ ...sysForm, notes: e.target.value })}
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSysModalOpen(false)}
              className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={savingSys}
              className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md disabled:opacity-60"
            >
              {savingSys ? 'Salvataggio...' : editingSys ? 'Salva modifiche' : 'Crea impianto'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MAP ROW MODAL */}
      {selectedSystem && sysMeta && (
        <Modal
          open={rowModalOpen}
          onClose={() => setRowModalOpen(false)}
          title={editingRow ? `Modifica "${editingRow.label}"` : `Nuova voce — ${sysMeta.mapTitle}`}
          width="md"
        >
          <form onSubmit={handleSaveRow} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">{sysMeta.codeLabel}</label>
                <input
                  type="text"
                  value={rowForm.code}
                  onChange={(e) => setRowForm({ ...rowForm, code: e.target.value })}
                  placeholder={sysMeta.codePlaceholder}
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium ui-muted mb-1">{sysMeta.labelLabel} *</label>
                <input
                  type="text"
                  required
                  value={rowForm.label}
                  onChange={(e) => setRowForm({ ...rowForm, label: e.target.value })}
                  placeholder={sysMeta.labelPlaceholder}
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Stanza collegata</label>
                <select
                  value={rowForm.roomId}
                  onChange={(e) => setRowForm({ ...rowForm, roomId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
                >
                  <option value="">Nessuna</option>
                  {db.rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Zona aggiuntiva</label>
                <input
                  type="text"
                  value={rowForm.zone}
                  onChange={(e) => setRowForm({ ...rowForm, zone: e.target.value })}
                  placeholder="es. Parete nord / Falda sud"
                  className="w-full px-3 py-2 text-sm border ui-border rounded-md"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium ui-muted mb-1">{sysMeta.specLabel}</label>
              <input
                type="text"
                value={rowForm.spec}
                onChange={(e) => setRowForm({ ...rowForm, spec: e.target.value })}
                placeholder={sysMeta.specPlaceholder}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Note</label>
              <textarea
                rows={2}
                value={rowForm.notes}
                onChange={(e) => setRowForm({ ...rowForm, notes: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRowModalOpen(false)}
                className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
              >
                Annulla
              </button>
              <button
                type="submit"
                disabled={savingRow}
                className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md disabled:opacity-60"
              >
                {savingRow ? 'Salvataggio...' : editingRow ? 'Salva modifiche' : 'Aggiungi'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* UPLOAD PHOTO MODAL */}
      <Modal
        open={photoModalOpen}
        onClose={() => setPhotoModalOpen(false)}
        title="Carica foto impianto / cantiere"
        subtitle="JPG, PNG, WebP o GIF (max 15 MB)."
        width="md"
      >
        <form onSubmit={handleUploadPhoto} className="space-y-4">
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Immagine *</label>
            <input
              type="file"
              required
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
              className="w-full text-xs ui-muted file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-[var(--border-hair)] file:text-xs file:font-medium file:bg-[var(--surface-muted)] file:text-[var(--ink)]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Titolo *</label>
            <input
              type="text"
              required
              value={photoForm.title}
              onChange={(e) => setPhotoForm({ ...photoForm, title: e.target.value })}
              placeholder="es. Tracce parete TV prima della rasatura"
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Stanza</label>
              <select
                value={photoForm.roomId}
                onChange={(e) => setPhotoForm({ ...photoForm, roomId: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
              >
                <option value="">Nessuna</option>
                {db.rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Data scatto</label>
              <input
                type="date"
                value={photoForm.takenDate}
                onChange={(e) => setPhotoForm({ ...photoForm, takenDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Note (es. quote da terra/muro)</label>
            <textarea
              rows={2}
              value={photoForm.notes}
              onChange={(e) => setPhotoForm({ ...photoForm, notes: e.target.value })}
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPhotoModalOpen(false)}
              className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={savingPhoto || !photoFile}
              className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md disabled:opacity-60"
            >
              {savingPhoto ? 'Caricamento...' : 'Carica foto'}
            </button>
          </div>
        </form>
      </Modal>

      {/* LIGHTBOX */}
      <Modal
        open={Boolean(lightboxPhoto)}
        onClose={() => setLightboxPhoto(null)}
        title={lightboxPhoto?.title || ''}
        subtitle={
          lightboxPhoto
            ? [
                lightboxPhoto.roomId ? roomMap.get(lightboxPhoto.roomId) : '',
                lightboxPhoto.takenDate ? formatDateIT(lightboxPhoto.takenDate) : '',
              ]
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
        width="lg"
      >
        {lightboxPhoto && (
          <div className="space-y-3">
            <img
              src={isSafeHref(lightboxPhoto.imageUrl) ? lightboxPhoto.imageUrl : ''}
              alt={lightboxPhoto.title}
              referrerPolicy="no-referrer"
              className="w-full max-h-[70vh] object-contain rounded-lg border ui-border ui-surface-muted"
            />
            {lightboxPhoto.notes && <p className="text-sm ui-muted">{lightboxPhoto.notes}</p>}
          </div>
        )}
      </Modal>

      {/* LINK ASSETS MODAL */}
      {selectedSystem && (
        <Modal
          open={linkAssetModalOpen}
          onClose={() => setLinkAssetModalOpen(false)}
          title="Collega apparati esistenti"
          subtitle="Seleziona gli apparati di Garanzie e apparati appartenenti a questo impianto."
          width="md"
        >
          <div className="space-y-1.5 max-h-80 overflow-y-auto">
            {db.assets.length === 0 ? (
              <p className="text-sm ui-subtle py-4 text-center">
                Nessun apparato presente in Garanzie e apparati.
              </p>
            ) : (
              db.assets.map((a) => {
                const checked = (selectedSystem.assetIds || []).includes(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => void toggleLinkedAsset(a.id)}
                    className={`w-full px-3.5 py-2.5 rounded-lg border text-left flex items-center justify-between gap-3 transition-colors ${
                      checked ? 'ui-accent-soft border-[var(--accent)]/40' : 'ui-surface ui-border ui-row-hover'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium ui-ink truncate">{a.name}</p>
                      <p className="text-xs ui-subtle truncate">
                        {a.brand} {a.model} · {a.category}
                      </p>
                    </div>
                    <span className="text-xs font-medium shrink-0">
                      {checked ? 'Collegato' : 'Collega'}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </Modal>
      )}

      {/* LINK DOCUMENTS MODAL */}
      {selectedSystem && (
        <Modal
          open={linkDocModalOpen}
          onClose={() => setLinkDocModalOpen(false)}
          title="Collega documenti esistenti"
          subtitle="Seleziona certificazioni DiCo, schemi o contratti presenti in Documenti e manuali."
          width="md"
        >
          <div className="space-y-1.5 max-h-80 overflow-y-auto">
            {db.documents.length === 0 ? (
              <p className="text-sm ui-subtle py-4 text-center">
                Nessun documento presente nell’archivio.
              </p>
            ) : (
              db.documents.map((d) => {
                const checked = (selectedSystem.documentIds || []).includes(d.id);
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => void toggleLinkedDoc(d.id)}
                    className={`w-full px-3.5 py-2.5 rounded-lg border text-left flex items-center justify-between gap-3 transition-colors ${
                      checked ? 'ui-accent-soft border-[var(--accent)]/40' : 'ui-surface ui-border ui-row-hover'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium ui-ink truncate">{d.title}</p>
                      <p className="text-xs ui-subtle truncate">{d.category}</p>
                    </div>
                    <span className="text-xs font-medium shrink-0">
                      {checked ? 'Collegato' : 'Collega'}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
