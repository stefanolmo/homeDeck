import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CalendarClock,
  Check,
  Droplets,
  ExternalLink,
  FileText,
  Flame,
  Landmark,
  Link2,
  Mail,
  Pencil,
  Phone,
  Plus,
  ReceiptText,
  Repeat,
  Search,
  Shield,
  Trash2,
  User,
  Wifi,
  Zap,
} from 'lucide-react';
import type {
  ContractCategory,
  ContractFrequency,
  ContractStatus,
  DimoraDatabase,
  HouseContract,
  UserPublic,
} from '../types';
import { api } from '../lib/api';
import { daysUntil, formatCurrency, formatDateIT, isSafeHref, todayISO } from '../lib/format';
import { Modal } from './ui/Modal';

interface ContractsViewProps {
  db: DimoraDatabase;
  users: UserPublic[];
  initialContractId?: string;
  onNavigateSection: (section: 'documents') => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

const CONTRACT_CATEGORIES: ContractCategory[] = [
  'Luce',
  'Gas',
  'Acqua',
  'Internet / Fibra',
  'Assicurazione casa',
  'Mutuo / Finanziamento',
  'Tasse',
  'Condominio',
  'Abbonamento casa',
  'Altro',
];

const CONTRACT_FREQUENCIES: Array<{ value: ContractFrequency; label: string; perYear: number }> = [
  { value: 'mensile', label: 'Mensile', perYear: 12 },
  { value: 'bimestrale', label: 'Bimestrale', perYear: 6 },
  { value: 'trimestrale', label: 'Trimestrale', perYear: 4 },
  { value: 'semestrale', label: 'Semestrale', perYear: 2 },
  { value: 'annuale', label: 'Annuale', perYear: 1 },
  { value: 'una-tantum', label: 'Una tantum', perYear: 0 },
];

const FREQUENCY_LABEL_MAP: Record<ContractFrequency, string> = {
  mensile: 'Mensile',
  bimestrale: 'Bimestrale',
  trimestrale: 'Trimestrale',
  semestrale: 'Semestrale',
  annuale: 'Annuale',
  'una-tantum': 'Una tantum',
};

const FREQUENCY_PER_YEAR: Record<ContractFrequency, number> = {
  mensile: 12,
  bimestrale: 6,
  trimestrale: 4,
  semestrale: 2,
  annuale: 1,
  'una-tantum': 0,
};

const STATUS_LABEL_MAP: Record<ContractStatus, string> = {
  attivo: 'Attivo',
  sospeso: 'Sospeso',
  cessato: 'Cessato',
};

const CATEGORY_HINTS: Record<
  ContractCategory,
  { namePlaceholder: string; providerPlaceholder: string; meterLabel: string; meterPlaceholder: string }
> = {
  Luce: {
    namePlaceholder: 'es. Fornitura Luce Casa',
    providerPlaceholder: 'es. Enel Energia, Octopus, Sorgenia',
    meterLabel: 'Codice POD',
    meterPlaceholder: 'IT001E...',
  },
  Gas: {
    namePlaceholder: 'es. Fornitura Gas Cucina/Riscaldamento',
    providerPlaceholder: 'es. Eni Plenitude, NeN, Hera',
    meterLabel: 'Codice PDR',
    meterPlaceholder: '14 cifre',
  },
  Acqua: {
    namePlaceholder: 'es. Utenza Acqua Domestica',
    providerPlaceholder: 'es. Acea, MM, Gruppo CAP',
    meterLabel: 'Matricola contatore / Codice utenza',
    meterPlaceholder: 'es. 00123456',
  },
  'Internet / Fibra': {
    namePlaceholder: 'es. Fibra FTTH Casa',
    providerPlaceholder: 'es. Fastweb, Dimensione, Iliad',
    meterLabel: 'Codice migrazione / Linea',
    meterPlaceholder: 'es. FWB...',
  },
  'Assicurazione casa': {
    namePlaceholder: 'es. Polizza Casa Scoppio e Incendio',
    providerPlaceholder: 'es. UnipolSai, Generali, Allianz',
    meterLabel: 'Numero polizza',
    meterPlaceholder: 'es. 1/2345/67/...',
  },
  'Mutuo / Finanziamento': {
    namePlaceholder: 'es. Mutuo Prima Casa',
    providerPlaceholder: 'es. Intesa Sanpaolo, Fineco, Crédit Agricole',
    meterLabel: 'Numero pratica / mutuo',
    meterPlaceholder: 'es. 001234/2022',
  },
  Tasse: {
    namePlaceholder: 'es. TARI / IMU',
    providerPlaceholder: 'es. Comune di Milano / Agenzia Entrate',
    meterLabel: 'Codice contribuente / Utenza TARI',
    meterPlaceholder: 'opzionale',
  },
  Condominio: {
    namePlaceholder: 'es. Spese condominiali ordinarie',
    providerPlaceholder: 'es. Studio Amministrazione Rossi',
    meterLabel: 'Codice condomino / Interno',
    meterPlaceholder: 'es. Scala B - Int. 7',
  },
  'Abbonamento casa': {
    namePlaceholder: 'es. Manutenzione allarme / Depuratore',
    providerPlaceholder: 'es. Verisure, Culligan',
    meterLabel: 'Codice cliente',
    meterPlaceholder: 'opzionale',
  },
  Altro: {
    namePlaceholder: 'es. Contratto servizi casa',
    providerPlaceholder: 'Nome fornitore o ente',
    meterLabel: 'Codice identificativo',
    meterPlaceholder: 'opzionale',
  },
};

function CategoryIcon({ category, className = 'w-4 h-4' }: { category: ContractCategory; className?: string }) {
  switch (category) {
    case 'Luce':
      return <Zap className={className} />;
    case 'Gas':
      return <Flame className={className} />;
    case 'Acqua':
      return <Droplets className={className} />;
    case 'Internet / Fibra':
      return <Wifi className={className} />;
    case 'Assicurazione casa':
      return <Shield className={className} />;
    case 'Mutuo / Finanziamento':
      return <Landmark className={className} />;
    case 'Condominio':
      return <Building2 className={className} />;
    case 'Abbonamento casa':
      return <Repeat className={className} />;
    case 'Tasse':
    case 'Altro':
    default:
      return <ReceiptText className={className} />;
  }
}

function fullName(u: { name: string; lastName?: string }): string {
  return [u.name, u.lastName].filter(Boolean).join(' ').trim();
}

function annualizeAmount(amountEur: number | undefined, frequency: ContractFrequency): number {
  if (!amountEur || amountEur <= 0) return 0;
  return amountEur * (FREQUENCY_PER_YEAR[frequency] || 0);
}

function subtractDaysISO(dateStr: string, days: number): string {
  const base = new Date(`${dateStr}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) return dateStr;
  base.setUTCDate(base.getUTCDate() - days);
  return base.toISOString().slice(0, 10);
}

type ContractUrgency = {
  level: 'overdue' | 'warning' | 'ok';
  label: string;
  detail: string;
};

function getContractUrgency(c: HouseContract): ContractUrgency | null {
  if (c.status !== 'attivo') return null;

  if (c.nextDueDate) {
    const dueDays = daysUntil(c.nextDueDate);
    if (dueDays < 0) {
      return {
        level: 'overdue',
        label: 'Scaduto',
        detail: `Pagamento scaduto da ${Math.abs(dueDays)} gg (${formatDateIT(c.nextDueDate)})`,
      };
    }
    if (dueDays <= 30) {
      return {
        level: 'warning',
        label: dueDays === 0 ? 'Scade oggi' : `Tra ${dueDays} gg`,
        detail: `Prossima scadenza il ${formatDateIT(c.nextDueDate)}`,
      };
    }
  }

  if (c.renewalDate) {
    const renDays = daysUntil(c.renewalDate);
    const notice = c.noticeDays ?? 0;
    if (renDays >= 0) {
      if (notice > 0 && renDays <= notice) {
        return {
          level: 'warning',
          label: 'Finestra disdetta',
          detail: `Rinnovo il ${formatDateIT(c.renewalDate)} (preavviso ${notice} gg)`,
        };
      }
      if (renDays <= 45) {
        return {
          level: 'warning',
          label: `Rinnovo ${renDays} gg`,
          detail: `Rinnovo previsto il ${formatDateIT(c.renewalDate)}`,
        };
      }
    }
  }

  return null;
}

interface ContractFormState {
  name: string;
  category: ContractCategory;
  provider: string;
  planName: string;
  contractCode: string;
  meterCode: string;
  ownerMode: 'user' | 'external';
  ownerUserId: string;
  ownerName: string;
  status: ContractStatus;
  amountEur: string;
  frequency: ContractFrequency;
  paymentMethod: string;
  startDate: string;
  nextDueDate: string;
  renewalDate: string;
  noticeDays: string;
  supportPhone: string;
  supportEmail: string;
  portalUrl: string;
  notes: string;
}

function emptyForm(defaultCategory: ContractCategory = 'Luce'): ContractFormState {
  return {
    name: '',
    category: defaultCategory,
    provider: '',
    planName: '',
    contractCode: '',
    meterCode: '',
    ownerMode: 'user',
    ownerUserId: '',
    ownerName: '',
    status: 'attivo',
    amountEur: '',
    frequency: defaultCategory === 'Assicurazione casa' || defaultCategory === 'Tasse' ? 'annuale' : 'mensile',
    paymentMethod: '',
    startDate: '',
    nextDueDate: '',
    renewalDate: '',
    noticeDays: '',
    supportPhone: '',
    supportEmail: '',
    portalUrl: '',
    notes: '',
  };
}

function contractToForm(c: HouseContract): ContractFormState {
  return {
    name: c.name,
    category: c.category,
    provider: c.provider,
    planName: c.planName || '',
    contractCode: c.contractCode || '',
    meterCode: c.meterCode || '',
    ownerMode: !c.ownerUserId && c.ownerName ? 'external' : 'user',
    ownerUserId: c.ownerUserId || '',
    ownerName: c.ownerName || '',
    status: c.status,
    amountEur: c.amountEur !== undefined ? String(c.amountEur) : '',
    frequency: c.frequency,
    paymentMethod: c.paymentMethod || '',
    startDate: c.startDate || '',
    nextDueDate: c.nextDueDate || '',
    renewalDate: c.renewalDate || '',
    noticeDays: c.noticeDays !== undefined ? String(c.noticeDays) : '',
    supportPhone: c.supportPhone || '',
    supportEmail: c.supportEmail || '',
    portalUrl: c.portalUrl || '',
    notes: c.notes || '',
  };
}

export function ContractsView({
  db,
  users,
  initialContractId,
  onNavigateSection,
  onRefresh,
  onToast,
}: ContractsViewProps) {
  const contracts = db.contracts || [];

  const [selectedId, setSelectedId] = useState<string | null>(initialContractId || null);
  const [activeTab, setActiveTab] = useState<'payments' | 'documents'>('payments');
  const [categoryFilter, setCategoryFilter] = useState<ContractCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingContract, setEditingContract] = useState<HouseContract | null>(null);
  const [form, setForm] = useState<ContractFormState>(() => emptyForm());
  const [saving, setSaving] = useState(false);

  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [payDate, setPayDate] = useState(todayISO());
  const [payAmount, setPayAmount] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [advanceDue, setAdvanceDue] = useState(true);
  const [savingPayment, setSavingPayment] = useState(false);

  const [docModalOpen, setDocModalOpen] = useState(false);

  useEffect(() => {
    if (initialContractId) {
      setSelectedId(initialContractId);
      setActiveTab('payments');
    }
  }, [initialContractId]);

  const selected = useMemo(
    () => contracts.find((c) => c.id === selectedId) || null,
    [contracts, selectedId],
  );

  const kpis = useMemo(() => {
    const active = contracts.filter((c) => c.status === 'attivo');
    const annualTotal = active.reduce((sum, c) => sum + annualizeAmount(c.amountEur, c.frequency), 0);
    const monthlyTotal = annualTotal / 12;
    const upcomingCount = active.filter((c) => getContractUrgency(c) !== null).length;
    return { activeCount: active.length, monthlyTotal, annualTotal, upcomingCount };
  }, [contracts]);

  const presentCategories = useMemo(() => {
    const set = new Set<ContractCategory>();
    for (const c of contracts) set.add(c.category);
    return CONTRACT_CATEGORIES.filter((cat) => set.has(cat));
  }, [contracts]);

  const filteredContracts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return contracts
      .filter((c) => categoryFilter === 'all' || c.category === categoryFilter)
      .filter((c) => {
        if (!q) return true;
        return `${c.name} ${c.provider} ${c.category} ${c.planName || ''} ${c.contractCode || ''} ${c.meterCode || ''} ${c.ownerName || ''}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        // Active first, then urgency, then name
        if (a.status !== b.status) {
          if (a.status === 'attivo') return -1;
          if (b.status === 'attivo') return 1;
        }
        const ua = getContractUrgency(a);
        const ub = getContractUrgency(b);
        const score = (u: ContractUrgency | null) => (u?.level === 'overdue' ? 0 : u?.level === 'warning' ? 1 : 2);
        if (score(ua) !== score(ub)) return score(ua) - score(ub);
        return a.name.localeCompare(b.name, 'it');
      });
  }, [contracts, categoryFilter, searchQuery]);

  const openCreate = () => {
    setEditingContract(null);
    setForm(emptyForm(categoryFilter === 'all' ? 'Luce' : categoryFilter));
    setFormOpen(true);
  };

  const openEdit = (c: HouseContract) => {
    setEditingContract(c);
    setForm(contractToForm(c));
    setFormOpen(true);
  };

  const handleSaveContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.provider.trim()) {
      onToast('Inserisci nome contratto e fornitore', 'err');
      return;
    }
    setSaving(true);
    try {
      const amountVal = form.amountEur.trim() !== '' ? Number(form.amountEur.replace(',', '.')) : undefined;
      if (amountVal !== undefined && (Number.isNaN(amountVal) || amountVal < 0)) {
        onToast('Importo non valido', 'err');
        setSaving(false);
        return;
      }
      const noticeVal = form.noticeDays.trim() !== '' ? Number(form.noticeDays) : undefined;
      if (noticeVal !== undefined && (Number.isNaN(noticeVal) || noticeVal < 0 || noticeVal > 365)) {
        onToast('Giorni di preavviso non validi (0–365)', 'err');
        setSaving(false);
        return;
      }

      const payload = {
        name: form.name.trim(),
        category: form.category,
        provider: form.provider.trim(),
        planName: form.planName.trim(),
        contractCode: form.contractCode.trim(),
        meterCode: form.meterCode.trim(),
        ownerUserId: form.ownerMode === 'user' ? form.ownerUserId : '',
        ownerName: form.ownerMode === 'external' ? form.ownerName.trim() : '',
        status: form.status,
        amountEur: amountVal,
        frequency: form.frequency,
        paymentMethod: form.paymentMethod.trim(),
        startDate: form.startDate,
        nextDueDate: form.nextDueDate,
        renewalDate: form.renewalDate,
        noticeDays: noticeVal,
        supportPhone: form.supportPhone.trim(),
        supportEmail: form.supportEmail.trim(),
        portalUrl: form.portalUrl.trim(),
        notes: form.notes.trim(),
      };

      if (editingContract) {
        await api.updateContract(editingContract.id, payload);
        onToast('Contratto aggiornato');
      } else {
        const created = await api.createContract(payload);
        setSelectedId(created.id);
        onToast('Contratto creato');
      }
      setFormOpen(false);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio contratto', 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteContract = async (c: HouseContract) => {
    try {
      await api.deleteContract(c.id);
      if (selectedId === c.id) setSelectedId(null);
      await onRefresh();
      onToast('Contratto eliminato');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione contratto', 'err');
    }
  };

  const openPaymentModal = (c: HouseContract) => {
    setPayDate(todayISO());
    setPayAmount(c.amountEur !== undefined ? String(c.amountEur) : '');
    setPayRef('');
    setPayNotes('');
    setAdvanceDue(c.frequency !== 'una-tantum' && Boolean(c.nextDueDate));
    setPaymentModalOpen(true);
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const amt = Number(payAmount.replace(',', '.'));
    if (Number.isNaN(amt) || amt < 0 || !payDate) {
      onToast('Inserisci data e importo validi', 'err');
      return;
    }
    setSavingPayment(true);
    try {
      await api.createContractPayment(selected.id, {
        date: payDate,
        amountEur: amt,
        reference: payRef.trim() || undefined,
        notes: payNotes.trim() || undefined,
        advanceNextDueDate: advanceDue && selected.frequency !== 'una-tantum',
      });
      setPaymentModalOpen(false);
      await onRefresh();
      onToast('Pagamento registrato');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore registrazione pagamento', 'err');
    } finally {
      setSavingPayment(false);
    }
  };

  const handleDeletePayment = async (contractId: string, paymentId: string) => {
    try {
      await api.deleteContractPayment(contractId, paymentId);
      await onRefresh();
      onToast('Pagamento rimosso');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore rimozione pagamento', 'err');
    }
  };

  const handleToggleDocument = async (docId: string) => {
    if (!selected) return;
    const current = selected.documentIds || [];
    const next = current.includes(docId)
      ? current.filter((id) => id !== docId)
      : [...current, docId];
    try {
      await api.updateContract(selected.id, { documentIds: next });
      await onRefresh();
      onToast(current.includes(docId) ? 'Documento scollegato' : 'Documento collegato');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore aggiornamento documenti', 'err');
    }
  };

  const hint = CATEGORY_HINTS[form.category];

  // DETAIL VIEW
  if (selected) {
    const urgency = getContractUrgency(selected);
    const annual = annualizeAmount(selected.amountEur, selected.frequency);
    const monthly = annual / 12;
    const linkedDocs = (selected.documentIds || [])
      .map((id) => db.documents.find((d) => d.id === id))
      .filter((d): d is NonNullable<typeof d> => Boolean(d));
    const totalPaid = (selected.payments || []).reduce((acc, p) => acc + p.amountEur, 0);
    const cancelByDate =
      selected.renewalDate && selected.noticeDays && selected.noticeDays > 0
        ? subtractDaysISO(selected.renewalDate, selected.noticeDays)
        : null;
    const cancelByDays = cancelByDate ? daysUntil(cancelByDate) : null;
    const meterLabel = CATEGORY_HINTS[selected.category].meterLabel;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            className="inline-flex items-center gap-2 text-sm font-medium ui-muted hover:ui-ink"
          >
            <ArrowLeft className="w-4 h-4" />
            Tutti i contratti
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openEdit(selected)}
              className="px-3.5 py-2 text-xs font-medium ui-muted border ui-border ui-row-hover rounded-lg inline-flex items-center gap-1.5"
            >
              <Pencil className="w-3.5 h-3.5" />
              Modifica
            </button>
            <button
              type="button"
              onClick={() => handleDeleteContract(selected)}
              className="px-3.5 py-2 text-xs font-medium ui-danger border border-red-500/30 hover:bg-red-500/10 rounded-lg inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Elimina
            </button>
          </div>
        </div>

        {/* Hero summary card */}
        <section className="ui-surface border rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-lg ui-accent-soft flex items-center justify-center shrink-0">
                <CategoryIcon category={selected.category} className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-medium ui-ink">{selected.name}</h2>
                  <span
                    className={`px-2 py-0.5 text-[11px] font-medium rounded border ${
                      selected.status === 'attivo'
                        ? 'ui-accent-soft border-[var(--accent)]/30'
                        : 'ui-surface-muted ui-subtle ui-border'
                    }`}
                  >
                    {STATUS_LABEL_MAP[selected.status]}
                  </span>
                  {urgency && (
                    <span
                      className={`px-2 py-0.5 text-[11px] font-medium rounded border ${
                        urgency.level === 'overdue'
                          ? 'bg-red-500/10 border-red-500/30 ui-danger'
                          : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {urgency.label}
                    </span>
                  )}
                </div>
                <p className="text-sm ui-muted mt-0.5">
                  {selected.provider}
                  {selected.planName ? ` · ${selected.planName}` : ''} · {selected.category}
                </p>
              </div>
            </div>

            {selected.amountEur !== undefined && (
              <div className="text-left sm:text-right shrink-0">
                <p className="text-2xl font-semibold font-mono tabular-nums ui-ink">
                  {formatCurrency(selected.amountEur)}
                </p>
                <p className="text-xs ui-subtle">
                  {FREQUENCY_LABEL_MAP[selected.frequency]}
                  {selected.frequency !== 'una-tantum' && (
                    <> · {formatCurrency(monthly)}/mese · {formatCurrency(annual)}/anno</>
                  )}
                </p>
              </div>
            )}
          </div>

          {cancelByDate && selected.status === 'attivo' && cancelByDays !== null && cancelByDays >= -30 && (
            <div
              className={`rounded-lg border p-3.5 text-sm flex items-start gap-2.5 ${
                cancelByDays <= 14
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
                  : 'ui-surface-muted ui-border ui-muted'
              }`}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium ui-ink">
                  Disdetta entro il {formatDateIT(cancelByDate)}
                </p>
                <p className="text-xs mt-0.5">
                  Rinnovo previsto il {formatDateIT(selected.renewalDate)} con preavviso di {selected.noticeDays} giorni
                  {cancelByDays > 0
                    ? ` (mancano ${cancelByDays} giorni al limite di disdetta).`
                    : cancelByDays === 0
                      ? ' (ultimo giorno utile oggi).'
                      : ' (finestra di disdetta superata).'}
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t ui-border text-sm">
            <div>
              <p className="text-[11px] uppercase tracking-wide ui-subtle">Codice contratto</p>
              <p className="mt-1 font-mono ui-ink break-all">{selected.contractCode || '—'}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide ui-subtle">{meterLabel}</p>
              <p className="mt-1 font-mono ui-ink break-all">{selected.meterCode || '—'}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide ui-subtle">Intestatario</p>
              <p className="mt-1 ui-ink inline-flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 ui-subtle" />
                {selected.ownerName || '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide ui-subtle">Metodo pagamento</p>
              <p className="mt-1 ui-ink">{selected.paymentMethod || '—'}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide ui-subtle">Data attivazione</p>
              <p className="mt-1 ui-ink">{formatDateIT(selected.startDate)}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide ui-subtle">Prossima scadenza</p>
              <p className={`mt-1 font-medium ${urgency?.level === 'overdue' ? 'ui-danger' : 'ui-ink'}`}>
                {formatDateIT(selected.nextDueDate)}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide ui-subtle">Rinnovo / scadenza</p>
              <p className="mt-1 ui-ink">{formatDateIT(selected.renewalDate)}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide ui-subtle">Preavviso disdetta</p>
              <p className="mt-1 ui-ink">
                {selected.noticeDays !== undefined ? `${selected.noticeDays} giorni` : '—'}
              </p>
            </div>
          </div>

          {(selected.supportPhone || selected.supportEmail || selected.portalUrl || selected.notes) && (
            <div className="pt-4 border-t ui-border space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                {selected.supportPhone && (
                  <a
                    href={`tel:${selected.supportPhone.replace(/[^+\d]/g, '')}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border ui-border ui-surface-muted ui-ink hover:ui-accent-text"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    {selected.supportPhone}
                  </a>
                )}
                {selected.supportEmail && (
                  <a
                    href={`mailto:${selected.supportEmail}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border ui-border ui-surface-muted ui-ink hover:ui-accent-text"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    {selected.supportEmail}
                  </a>
                )}
                {selected.portalUrl && isSafeHref(selected.portalUrl) && (
                  <a
                    href={selected.portalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border ui-border ui-surface-muted ui-accent-text hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Area clienti
                  </a>
                )}
              </div>
              {selected.notes && (
                <p className="text-sm ui-muted whitespace-pre-wrap leading-relaxed">{selected.notes}</p>
              )}
            </div>
          )}
        </section>

        {/* Tabs */}
        <div className="flex items-center gap-2 border-b ui-border">
          <button
            type="button"
            onClick={() => setActiveTab('payments')}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'payments'
                ? 'border-[var(--accent)] ui-ink'
                : 'border-transparent ui-subtle hover:ui-ink'
            }`}
          >
            Pagamenti e bollette ({(selected.payments || []).length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('documents')}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'documents'
                ? 'border-[var(--accent)] ui-ink'
                : 'border-transparent ui-subtle hover:ui-ink'
            }`}
          >
            Documenti collegati ({linkedDocs.length})
          </button>
        </div>

        {activeTab === 'payments' && (
          <section className="ui-surface border rounded-xl overflow-hidden">
            <div className="p-5 flex flex-wrap items-center justify-between gap-3 border-b ui-border">
              <div>
                <h3 className="text-base font-medium ui-ink">Storico pagamenti</h3>
                <p className="text-xs ui-subtle mt-0.5">
                  Totale registrato:{' '}
                  <span className="font-mono font-semibold ui-ink">{formatCurrency(totalPaid)}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => openPaymentModal(selected)}
                className="px-3.5 py-2 text-xs font-medium ui-accent-btn rounded-lg inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Registra pagamento
              </button>
            </div>

            {(!selected.payments || selected.payments.length === 0) ? (
              <div className="p-8 text-center text-sm ui-subtle">
                Nessun pagamento o bolletta registrati per questo contratto.
              </div>
            ) : (
              <div className="divide-y ui-divider">
                {selected.payments.map((p) => (
                  <div
                    key={p.id}
                    className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 ui-row-hover"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium ui-ink">
                        {formatDateIT(p.date)}
                        {p.reference ? ` · ${p.reference}` : ''}
                      </p>
                      {p.notes && <p className="text-xs ui-subtle mt-0.5">{p.notes}</p>}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-sm font-mono font-semibold tabular-nums ui-ink">
                        {formatCurrency(p.amountEur)}
                      </span>
                      <button
                        type="button"
                        aria-label="Rimuovi pagamento"
                        onClick={() => handleDeletePayment(selected.id, p.id)}
                        className="p-1.5 rounded ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'documents' && (
          <section className="ui-surface border rounded-xl overflow-hidden">
            <div className="p-5 flex flex-wrap items-center justify-between gap-3 border-b ui-border">
              <div>
                <h3 className="text-base font-medium ui-ink">Documenti e contratti PDF</h3>
                <p className="text-xs ui-subtle mt-0.5">
                  Collega contratti firmati, bollette o ricevute caricati nell’archivio documenti.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigateSection('documents')}
                  className="px-3 py-2 text-xs font-medium ui-muted border ui-border ui-row-hover rounded-lg"
                >
                  Apri archivio
                </button>
                <button
                  type="button"
                  onClick={() => setDocModalOpen(true)}
                  className="px-3.5 py-2 text-xs font-medium ui-accent-btn rounded-lg inline-flex items-center gap-1.5"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Collega documento
                </button>
              </div>
            </div>

            {linkedDocs.length === 0 ? (
              <div className="p-8 text-center text-sm ui-subtle">
                Nessun documento collegato. Usa “Collega documento” per associare PDF già caricati.
              </div>
            ) : (
              <div className="divide-y ui-divider">
                {linkedDocs.map((doc) => {
                  const href = `/api/files/${encodeURIComponent(doc.fileName)}`;
                  return (
                    <div key={doc.id} className="px-5 py-3.5 flex items-center justify-between gap-3 ui-row-hover">
                      <div className="flex items-center gap-3 min-w-0">
                        <FileText className="w-4 h-4 ui-accent-text shrink-0" />
                        <div className="min-w-0">
                          <p className="text-sm font-medium ui-ink truncate">{doc.title}</p>
                          <p className="text-xs ui-subtle truncate">
                            {doc.category} · {doc.originalName}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 text-xs font-medium ui-accent-text border ui-border rounded-lg hover:bg-[var(--surface-muted)] inline-flex items-center gap-1"
                        >
                          Apri
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <button
                          type="button"
                          onClick={() => handleToggleDocument(doc.id)}
                          aria-label="Scollega documento"
                          className="p-1.5 rounded ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Register Payment Modal */}
        <Modal
          open={paymentModalOpen}
          onClose={() => setPaymentModalOpen(false)}
          title="Registra pagamento"
          subtitle={`Aggiungi una bolletta o rata pagata per “${selected.name}”.`}
          width="md"
        >
          <form onSubmit={handleSavePayment} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Data pagamento *</label>
                <input
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium ui-muted mb-1">Importo (€) *</label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder="es. 68,50"
                  className="w-full px-3 py-2 text-sm border ui-border rounded-lg font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Riferimento / Periodo</label>
              <input
                type="text"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="es. Bolletta nov-dic 2026 / F24 saldo"
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Note</label>
              <textarea
                rows={2}
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
              />
            </div>
            {selected.frequency !== 'una-tantum' && (
              <label className="flex items-start gap-2.5 text-xs ui-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={advanceDue}
                  onChange={(e) => setAdvanceDue(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[var(--accent)]"
                />
                <span>
                  Avanza automaticamente la prossima scadenza ({FREQUENCY_LABEL_MAP[selected.frequency].toLowerCase()})
                  {selected.nextDueDate ? ` da ${formatDateIT(selected.nextDueDate)}` : ''}.
                </span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t ui-border">
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                className="px-4 py-2 text-sm font-medium ui-muted border ui-border ui-row-hover rounded-lg"
              >
                Annulla
              </button>
              <button
                type="submit"
                disabled={savingPayment}
                className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg disabled:opacity-60"
              >
                {savingPayment ? 'Salvataggio...' : 'Salva pagamento'}
              </button>
            </div>
          </form>
        </Modal>

        {/* Link Documents Modal */}
        <Modal
          open={docModalOpen}
          onClose={() => setDocModalOpen(false)}
          title="Collega documenti"
          subtitle="Seleziona i file già presenti in Documenti e manuali."
          width="md"
        >
          {db.documents.length === 0 ? (
            <div className="py-6 text-center space-y-3">
              <p className="text-sm ui-subtle">Non hai ancora caricato documenti nell’archivio.</p>
              <button
                type="button"
                onClick={() => {
                  setDocModalOpen(false);
                  onNavigateSection('documents');
                }}
                className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg"
              >
                Vai a Documenti e manuali
              </button>
            </div>
          ) : (
            <div className="divide-y ui-divider max-h-80 overflow-y-auto border ui-border rounded-lg">
              {db.documents.map((doc) => {
                const isLinked = (selected.documentIds || []).includes(doc.id);
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => handleToggleDocument(doc.id)}
                    className="w-full px-4 py-2.5 text-left ui-row-hover flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium ui-ink truncate">{doc.title}</p>
                      <p className="text-xs ui-subtle truncate">
                        {doc.category} · {doc.originalName}
                      </p>
                    </div>
                    <span
                      className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 ${
                        isLinked ? 'ui-accent-btn border-transparent' : 'ui-border ui-surface-muted'
                      }`}
                    >
                      {isLinked && <Check className="w-3.5 h-3.5" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </Modal>

        {/* Edit Contract Modal */}
        <ContractFormModal
          open={formOpen}
          onClose={() => setFormOpen(false)}
          editing={Boolean(editingContract)}
          form={form}
          setForm={setForm}
          users={users}
          hint={hint}
          saving={saving}
          onSubmit={handleSaveContract}
        />
      </div>
    );
  }

  // LIST VIEW
  return (
    <div className="space-y-6">
      {/* KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="ui-surface border rounded-xl p-5">
          <p className="text-xs ui-subtle">Contratti attivi</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums ui-ink">{kpis.activeCount}</p>
        </div>
        <div className="ui-surface border rounded-xl p-5">
          <p className="text-xs ui-subtle">Costo mensile stimato</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums ui-ink">
            {formatCurrency(kpis.monthlyTotal)}
          </p>
        </div>
        <div className="ui-surface border rounded-xl p-5">
          <p className="text-xs ui-subtle">Costo annuo stimato</p>
          <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums ui-ink">
            {formatCurrency(kpis.annualTotal)}
          </p>
        </div>
        <div className="ui-surface border rounded-xl p-5">
          <p className="text-xs ui-subtle">Scadenze / rinnovi vicini</p>
          <p
            className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${
              kpis.upcomingCount > 0 ? 'ui-danger' : 'ui-ink'
            }`}
          >
            {kpis.upcomingCount}
          </p>
        </div>
      </div>

      {/* Filters & actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 ui-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cerca fornitore, POD/PDR, codice..."
            className="w-full pl-9 pr-3 py-2 text-sm border ui-border rounded-lg ui-surface"
          />
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg inline-flex items-center gap-1.5 shrink-0"
        >
          <Plus className="w-4 h-4" />
          Nuovo contratto
        </button>
      </div>

      {presentCategories.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
              categoryFilter === 'all'
                ? 'ui-accent-soft border-[var(--accent)]/40 font-semibold'
                : 'ui-surface ui-muted ui-border ui-row-hover'
            }`}
          >
            Tutti ({contracts.length})
          </button>
          {presentCategories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 transition-colors ${
                categoryFilter === cat
                  ? 'ui-accent-soft border-[var(--accent)]/40 font-semibold'
                  : 'ui-surface ui-muted ui-border ui-row-hover'
              }`}
            >
              <CategoryIcon category={cat} className="w-3.5 h-3.5" />
              {cat}
            </button>
          ))}
        </div>
      )}

      {filteredContracts.length === 0 ? (
        <div className="ui-surface border rounded-xl p-10 text-center space-y-3">
          <ReceiptText className="w-8 h-8 mx-auto ui-subtle" />
          <div className="space-y-1">
            <p className="text-base font-medium ui-ink">
              {contracts.length === 0
                ? 'Nessun contratto ancora registrato'
                : 'Nessun contratto corrisponde ai filtri'}
            </p>
            <p className="text-sm ui-subtle max-w-md mx-auto">
              {contracts.length === 0
                ? 'Tieni traccia di luce, gas, acqua, fibra, mutuo, tasse e assicurazione casa con costi fissi, preavvisi di disdetta e bollette.'
                : 'Prova a cambiare la categoria selezionata o il testo di ricerca.'}
            </p>
          </div>
          {contracts.length === 0 && (
            <button
              type="button"
              onClick={openCreate}
              className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Aggiungi primo contratto
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredContracts.map((c) => {
            const urgency = getContractUrgency(c);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setSelectedId(c.id);
                  setActiveTab('payments');
                }}
                className="text-left ui-surface border rounded-xl p-5 hover:border-[var(--accent)]/50 transition-colors flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg ui-accent-soft flex items-center justify-center shrink-0">
                        <CategoryIcon category={c.category} className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold ui-ink truncate">{c.name}</p>
                        <p className="text-xs ui-subtle truncate">{c.provider}</p>
                      </div>
                    </div>
                    {urgency ? (
                      <span
                        className={`px-2 py-0.5 text-[11px] font-medium rounded border shrink-0 ${
                          urgency.level === 'overdue'
                            ? 'bg-red-500/10 border-red-500/30 ui-danger'
                            : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {urgency.label}
                      </span>
                    ) : c.status !== 'attivo' ? (
                      <span className="px-2 py-0.5 text-[11px] font-medium rounded border ui-border ui-surface-muted ui-subtle shrink-0">
                        {STATUS_LABEL_MAP[c.status]}
                      </span>
                    ) : null}
                  </div>

                  <div className="text-xs ui-muted space-y-1">
                    {(c.planName || c.meterCode || c.contractCode) && (
                      <p className="truncate font-mono text-[11px] ui-subtle">
                        {[c.planName, c.meterCode || c.contractCode].filter(Boolean).join(' · ')}
                      </p>
                    )}
                    {c.ownerName && (
                      <p className="inline-flex items-center gap-1.5">
                        <User className="w-3 h-3 ui-subtle" />
                        <span className="truncate">{c.ownerName}</span>
                      </p>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t ui-border flex items-end justify-between gap-2">
                  <div>
                    <p className="text-base font-semibold font-mono tabular-nums ui-ink">
                      {c.amountEur !== undefined ? formatCurrency(c.amountEur) : 'Variabile'}
                    </p>
                    <p className="text-[11px] ui-subtle">{FREQUENCY_LABEL_MAP[c.frequency]}</p>
                  </div>
                  <div className="text-right text-[11px] ui-subtle">
                    {c.nextDueDate ? (
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="w-3 h-3" />
                        {formatDateIT(c.nextDueDate)}
                      </span>
                    ) : c.renewalDate ? (
                      <span>Rinnovo {formatDateIT(c.renewalDate)}</span>
                    ) : null}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <ContractFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={Boolean(editingContract)}
        form={form}
        setForm={setForm}
        users={users}
        hint={hint}
        saving={saving}
        onSubmit={handleSaveContract}
      />
    </div>
  );
}

interface ContractFormModalProps {
  open: boolean;
  onClose: () => void;
  editing: boolean;
  form: ContractFormState;
  setForm: React.Dispatch<React.SetStateAction<ContractFormState>>;
  users: UserPublic[];
  hint: (typeof CATEGORY_HINTS)[ContractCategory];
  saving: boolean;
  onSubmit: (e: React.FormEvent) => void;
}

function ContractFormModal({
  open,
  onClose,
  editing,
  form,
  setForm,
  users,
  hint,
  saving,
  onSubmit,
}: ContractFormModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Modifica contratto' : 'Nuovo contratto o utenza'}
      subtitle="Per sicurezza non inserire mai IBAN completi, numeri di carta o password di accesso."
      width="lg"
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Categoria *</label>
            <select
              value={form.category}
              onChange={(e) => setForm((p) => ({ ...p, category: e.target.value as ContractCategory }))}
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg bg-[var(--surface)]"
            >
              {CONTRACT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Stato</label>
            <select
              value={form.status}
              onChange={(e) => setForm((p) => ({ ...p, status: e.target.value as ContractStatus }))}
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg bg-[var(--surface)]"
            >
              <option value="attivo">Attivo</option>
              <option value="sospeso">Sospeso</option>
              <option value="cessato">Cessato</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium ui-muted mb-1">Nome contratto *</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder={hint.namePlaceholder}
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Fornitore / Ente *</label>
            <input
              type="text"
              required
              value={form.provider}
              onChange={(e) => setForm((p) => ({ ...p, provider: e.target.value }))}
              placeholder={hint.providerPlaceholder}
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Piano / Tariffa</label>
            <input
              type="text"
              value={form.planName}
              onChange={(e) => setForm((p) => ({ ...p, planName: e.target.value }))}
              placeholder="es. Prezzo fisso 12 mesi"
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Codice contratto / cliente</label>
            <input
              type="text"
              value={form.contractCode}
              onChange={(e) => setForm((p) => ({ ...p, contractCode: e.target.value }))}
              placeholder="opzionale"
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">{hint.meterLabel}</label>
            <input
              type="text"
              value={form.meterCode}
              onChange={(e) => setForm((p) => ({ ...p, meterCode: e.target.value }))}
              placeholder={hint.meterPlaceholder}
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Importo stimato (€)</label>
            <input
              type="text"
              inputMode="decimal"
              value={form.amountEur}
              onChange={(e) => setForm((p) => ({ ...p, amountEur: e.target.value }))}
              placeholder="es. 75,00"
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Frequenza *</label>
            <select
              value={form.frequency}
              onChange={(e) => setForm((p) => ({ ...p, frequency: e.target.value as ContractFrequency }))}
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg bg-[var(--surface)]"
            >
              {CONTRACT_FREQUENCIES.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="text-xs font-medium ui-muted">Intestatario</label>
              <button
                type="button"
                onClick={() =>
                  setForm((p) => ({
                    ...p,
                    ownerMode: p.ownerMode === 'user' ? 'external' : 'user',
                    ownerUserId: '',
                    ownerName: '',
                  }))
                }
                className="text-[11px] ui-accent-text hover:underline"
              >
                {form.ownerMode === 'user' ? 'Inserisci nome esterno' : 'Scegli utente registrato'}
              </button>
            </div>
            {form.ownerMode === 'user' ? (
              <select
                value={form.ownerUserId}
                onChange={(e) => setForm((p) => ({ ...p, ownerUserId: e.target.value }))}
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg bg-[var(--surface)]"
              >
                <option value="">Nessuno specifico</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {fullName(u)}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={form.ownerName}
                onChange={(e) => setForm((p) => ({ ...p, ownerName: e.target.value }))}
                placeholder="Nome intestatario esterno"
                className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
              />
            )}
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium ui-muted mb-1">
              Metodo pagamento (solo descrittivo)
            </label>
            <input
              type="text"
              value={form.paymentMethod}
              onChange={(e) => setForm((p) => ({ ...p, paymentMethod: e.target.value }))}
              placeholder="es. Addebito SDD, PagoPA, F24, Bonifico"
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Data attivazione</label>
            <input
              type="date"
              value={form.startDate}
              onChange={(e) => setForm((p) => ({ ...p, startDate: e.target.value }))}
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Prossima scadenza pagamento</label>
            <input
              type="date"
              value={form.nextDueDate}
              onChange={(e) => setForm((p) => ({ ...p, nextDueDate: e.target.value }))}
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Data rinnovo / scadenza contratto</label>
            <input
              type="date"
              value={form.renewalDate}
              onChange={(e) => setForm((p) => ({ ...p, renewalDate: e.target.value }))}
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Preavviso disdetta (giorni)</label>
            <input
              type="number"
              min={0}
              max={365}
              value={form.noticeDays}
              onChange={(e) => setForm((p) => ({ ...p, noticeDays: e.target.value }))}
              placeholder="es. 30 o 60"
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Telefono assistenza</label>
            <input
              type="text"
              value={form.supportPhone}
              onChange={(e) => setForm((p) => ({ ...p, supportPhone: e.target.value }))}
              placeholder="es. 800 900 860"
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Email assistenza</label>
            <input
              type="email"
              value={form.supportEmail}
              onChange={(e) => setForm((p) => ({ ...p, supportEmail: e.target.value }))}
              placeholder="servizioclienti@..."
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium ui-muted mb-1">URL portale clienti</label>
            <input
              type="url"
              value={form.portalUrl}
              onChange={(e) => setForm((p) => ({ ...p, portalUrl: e.target.value }))}
              placeholder="https://..."
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium ui-muted mb-1">Note</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
              placeholder="Clausole, sconti applicati, riferimenti utili..."
              className="w-full px-3 py-2 text-sm border ui-border rounded-lg"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t ui-border">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium ui-muted border ui-border ui-row-hover rounded-lg"
          >
            Annulla
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg disabled:opacity-60"
          >
            {saving ? 'Salvataggio...' : editing ? 'Salva modifiche' : 'Crea contratto'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
