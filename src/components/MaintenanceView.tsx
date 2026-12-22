import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  History,
  List,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type { DimoraDatabase, MaintenanceFrequency, MaintenanceTask, MaintenanceType } from '../types';
import { api } from '../lib/api';
import {
  FREQUENCY_LABELS,
  MAINTENANCE_TYPE_LABELS,
  formatCurrency,
  formatDateIT,
  getTaskInfo,
  todayISO,
} from '../lib/format';
import { Modal } from './ui/Modal';
import { EmptyState } from './ui/EmptyState';

interface MaintenanceViewProps {
  db: DimoraDatabase;
  initialSystemId?: string;
  onOpenSystem?: (systemId: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

export function MaintenanceView({
  db,
  initialSystemId,
  onOpenSystem,
  onRefresh,
  onToast,
}: MaintenanceViewProps) {
  const [tab, setTab] = useState<'list' | 'calendar' | 'history'>('list');
  const [statusFilter, setStatusFilter] = useState<'tutte' | 'scaduta' | 'scadenza' | 'programmata' | 'completata'>('tutte');
  const [typeFilter, setTypeFilter] = useState<'tutte' | MaintenanceType>('tutte');
  const [systemFilter, setSystemFilter] = useState<string>(initialSystemId || 'all');

  useEffect(() => {
    if (initialSystemId) {
      setSystemFilter(initialSystemId);
      setTab('list');
    }
  }, [initialSystemId]);

  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });

  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<MaintenanceTask | null>(null);
  const [completeModalTask, setCompleteModalTask] = useState<MaintenanceTask | null>(null);

  const [taskForm, setTaskForm] = useState({
    title: '',
    description: '',
    maintenanceType: 'ordinaria' as MaintenanceType,
    frequency: 'annuale' as MaintenanceFrequency,
    nextDueDate: todayISO(),
    systemId: '',
    assetId: '',
    roomId: '',
    maintainerId: '',
    estimatedCostEur: '',
    priority: 'media' as 'bassa' | 'media' | 'alta',
  });

  const [completeForm, setCompleteForm] = useState({
    completedDate: todayISO(),
    costEur: '',
    maintainerName: '',
    notes: '',
  });

  const systems = db.systems || [];
  const roomMap = useMemo(() => new Map(db.rooms.map((r) => [r.id, r.name])), [db.rooms]);
  const systemMap = useMemo(() => new Map(systems.map((s) => [s.id, s.name])), [systems]);
  const assetMap = useMemo(() => new Map(db.assets.map((a) => [a.id, a.name])), [db.assets]);
  const maintainerMap = useMemo(() => new Map(db.maintainers.map((m) => [m.id, m.companyName])), [db.maintainers]);

  const enriched = useMemo(
    () =>
      db.maintenanceTasks
        .map((task) => ({ task, info: getTaskInfo(task, 30) }))
        .sort((a, b) => a.info.daysLeft - b.info.daysLeft),
    [db.maintenanceTasks],
  );

  const filtered = enriched.filter(({ task, info }) => {
    if (statusFilter !== 'tutte' && info.status !== statusFilter) return false;
    const taskType: MaintenanceType = task.maintenanceType || 'ordinaria';
    if (typeFilter !== 'tutte' && taskType !== typeFilter) return false;
    if (systemFilter !== 'all' && task.systemId !== systemFilter) return false;
    return true;
  });

  const filteredLogs = useMemo(() => {
    return db.maintenanceLogs.filter((log) => {
      const logType: MaintenanceType = log.maintenanceType || 'ordinaria';
      if (typeFilter !== 'tutte' && logType !== typeFilter) return false;
      if (systemFilter !== 'all' && log.systemId !== systemFilter) return false;
      return true;
    });
  }, [db.maintenanceLogs, typeFilter, systemFilter]);

  const openNewTask = () => {
    setEditingTask(null);
    setTaskForm({
      title: '',
      description: '',
      maintenanceType: typeFilter === 'straordinaria' ? 'straordinaria' : 'ordinaria',
      frequency: typeFilter === 'straordinaria' ? 'una-tantum' : 'annuale',
      nextDueDate: todayISO(),
      systemId: systemFilter !== 'all' ? systemFilter : '',
      assetId: '',
      roomId: '',
      maintainerId: '',
      estimatedCostEur: '',
      priority: 'media',
    });
    setTaskModalOpen(true);
  };

  const openEditTask = (task: MaintenanceTask) => {
    setEditingTask(task);
    setTaskForm({
      title: task.title,
      description: task.description || '',
      maintenanceType: task.maintenanceType || 'ordinaria',
      frequency: task.frequency,
      nextDueDate: task.nextDueDate,
      systemId: task.systemId || '',
      assetId: task.assetId || '',
      roomId: task.roomId || '',
      maintainerId: task.maintainerId || '',
      estimatedCostEur: task.estimatedCostEur !== undefined ? String(task.estimatedCostEur) : '',
      priority: task.priority,
    });
    setTaskModalOpen(true);
  };

  const openCompleteModal = (task: MaintenanceTask) => {
    setCompleteModalTask(task);
    setCompleteForm({
      completedDate: todayISO(),
      costEur: task.estimatedCostEur !== undefined ? String(task.estimatedCostEur) : '',
      maintainerName: task.maintainerId ? maintainerMap.get(task.maintainerId) || '' : 'Fai da te',
      notes: '',
    });
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const common = {
        title: taskForm.title.trim(),
        description: taskForm.description.trim() || undefined,
        maintenanceType: taskForm.maintenanceType,
        frequency: taskForm.frequency,
        nextDueDate: taskForm.nextDueDate,
        estimatedCostEur: taskForm.estimatedCostEur !== '' ? Number(taskForm.estimatedCostEur) : undefined,
        priority: taskForm.priority,
      };
      if (editingTask) {
        await api.updateTask(editingTask.id, {
          ...common,
          systemId: taskForm.systemId || null,
          assetId: taskForm.assetId || null,
          roomId: taskForm.roomId || null,
          maintainerId: taskForm.maintainerId || null,
        });
        onToast('Attività aggiornata');
      } else {
        await api.createTask({
          ...common,
          systemId: taskForm.systemId || undefined,
          assetId: taskForm.assetId || undefined,
          roomId: taskForm.roomId || undefined,
          maintainerId: taskForm.maintainerId || undefined,
        });
        onToast('Manutenzione programmata');
      }
      await onRefresh();
      setTaskModalOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore salvataggio', 'err');
    }
  };

  const handleCompleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completeModalTask) return;
    try {
      await api.completeTask(completeModalTask.id, {
        completedDate: completeForm.completedDate,
        costEur: completeForm.costEur !== '' ? Number(completeForm.costEur) : undefined,
        maintainerName: completeForm.maintainerName.trim() || undefined,
        notes: completeForm.notes.trim() || undefined,
      });
      await onRefresh();
      const isOneOff = completeModalTask.frequency === 'una-tantum';
      setCompleteModalTask(null);
      onToast(
        isOneOff
          ? 'Intervento registrato nello storico e completato'
          : 'Intervento registrato e prossima scadenza aggiornata',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore registrazione intervento', 'err');
    }
  };

  const handleDeleteTask = async (task: MaintenanceTask) => {
    try {
      await api.deleteTask(task.id);
      await onRefresh();
      onToast('Attività rimossa');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione', 'err');
    }
  };

  // Monthly calendar math
  const monthLabel = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric' }).format(
    new Date(calMonth.year, calMonth.month, 1),
  );
  const daysInMonth = new Date(calMonth.year, calMonth.month + 1, 0).getDate();
  const firstWeekday = (new Date(calMonth.year, calMonth.month, 1).getDay() + 6) % 7; // Mon = 0
  const calCells: Array<number | null> = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const tasksByDate = useMemo(() => {
    const map = new Map<string, MaintenanceTask[]>();
    for (const t of db.maintenanceTasks) {
      const list = map.get(t.nextDueDate) || [];
      list.push(t);
      map.set(t.nextDueDate, list);
    }
    return map;
  }, [db.maintenanceTasks]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 ui-surface-muted rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('list')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              tab === 'list' ? 'bg-[var(--surface)] ui-ink shadow-sm' : 'ui-muted'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            Elenco
          </button>
          <button
            type="button"
            onClick={() => setTab('calendar')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              tab === 'calendar' ? 'bg-[var(--surface)] ui-ink shadow-sm' : 'ui-muted'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" />
            Calendario
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              tab === 'history' ? 'bg-[var(--surface)] ui-ink shadow-sm' : 'ui-muted'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Storico ({db.maintenanceLogs.length})
          </button>
        </div>

        <button
          type="button"
          onClick={openNewTask}
          className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Nuova scadenza
        </button>
      </div>

      {tab === 'list' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ['tutte', 'Tutte'],
                  ['scaduta', 'Scadute'],
                  ['scadenza', 'In scadenza (30 gg)'],
                  ['programmata', 'Programmate'],
                  ['completata', 'Completate'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setStatusFilter(k)}
                  className={`px-3 py-1.5 rounded-md font-medium border transition-colors whitespace-nowrap ${
                    statusFilter === k
                      ? 'ui-accent-btn border-transparent'
                      : 'bg-[var(--surface)] ui-muted ui-border hover:text-[var(--ink)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ['tutte', 'Tutti i tipi'],
                  ['ordinaria', 'Ordinarie'],
                  ['straordinaria', 'Straordinarie'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTypeFilter(k)}
                  className={`px-3 py-1.5 rounded-md font-medium border transition-colors whitespace-nowrap ${
                    typeFilter === k
                      ? 'ui-accent-soft border-[var(--accent)]/40 font-semibold'
                      : 'bg-[var(--surface)] ui-muted ui-border hover:text-[var(--ink)]'
                  }`}
                >
                  {label}
                </button>
              ))}

              {systems.length > 0 && (
                <select
                  aria-label="Filtra per impianto"
                  value={systemFilter}
                  onChange={(e) => setSystemFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs border ui-border rounded-md bg-[var(--surface)] ui-ink"
                >
                  <option value="all">Tutti gli impianti</option>
                  {systems.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="w-8 h-8" />}
              title="Nessuna manutenzione in questa vista"
              description="Pianifica revisioni periodiche o interventi straordinari una tantum (caldaia, fotovoltaico, tetto, filtri, impianti)."
              actionLabel="Aggiungi scadenza"
              onAction={openNewTask}
            />
          ) : (
            <div className="ui-surface border rounded-xl overflow-hidden divide-y ui-divider">
              {filtered.map(({ task, info }) => {
                const isExtra = task.maintenanceType === 'straordinaria';
                return (
                <div key={task.id} className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:ui-surface-muted transition-colors">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <h3 className="text-sm font-semibold ui-ink">{task.title}</h3>
                      {isExtra && (
                        <span className="text-xs font-semibold ui-warn">
                          Straordinaria
                        </span>
                      )}
                      <span
                        className={`text-xs font-medium tabular-nums ${
                          info.status === 'scaduta'
                            ? 'ui-danger'
                            : info.status === 'scadenza'
                              ? 'ui-warn'
                              : info.status === 'completata'
                                ? 'ui-ok'
                                : 'ui-subtle'
                        }`}
                      >
                        {info.label}
                        {info.status === 'scaduta'
                          ? ` (${Math.abs(info.daysLeft)} gg)`
                          : info.status === 'scadenza'
                            ? ` (${info.daysLeft} gg)`
                            : ''}
                      </span>
                    </div>
                    {task.description && (
                      <p className="mt-1 text-xs ui-muted">{task.description}</p>
                    )}
                    <p className="mt-1.5 text-xs ui-subtle flex flex-wrap items-center gap-1.5 tabular-nums">
                      <span>{MAINTENANCE_TYPE_LABELS[task.maintenanceType || 'ordinaria']}</span>
                      <span aria-hidden="true">·</span>
                      <span>Cadenza: {FREQUENCY_LABELS[task.frequency]}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {task.frequency === 'una-tantum'
                          ? `Data prevista: ${formatDateIT(task.nextDueDate)}`
                          : `Prossima: ${formatDateIT(task.nextDueDate)}`}
                      </span>
                      {task.systemId && systemMap.has(task.systemId) && (
                        <>
                          <span aria-hidden="true">·</span>
                          {onOpenSystem ? (
                            <button
                              type="button"
                              onClick={() => onOpenSystem(task.systemId!)}
                              className="ui-accent-text hover:underline"
                            >
                              {systemMap.get(task.systemId)}
                            </button>
                          ) : (
                            <span>{systemMap.get(task.systemId)}</span>
                          )}
                        </>
                      )}
                      {task.roomId && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{roomMap.get(task.roomId)}</span>
                        </>
                      )}
                      {task.assetId && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{assetMap.get(task.assetId)}</span>
                        </>
                      )}
                      {task.maintainerId && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{maintainerMap.get(task.maintainerId)}</span>
                        </>
                      )}
                      {task.estimatedCostEur !== undefined && task.estimatedCostEur > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Stima {formatCurrency(task.estimatedCostEur, db.settings.currency)}</span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openCompleteModal(task)}
                      className="px-3 py-1.5 text-xs font-medium ui-accent-text border ui-border hover:ui-accent-soft rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Segna eseguita
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditTask(task)}
                      aria-label={`Modifica ${task.title}`}
                      className="p-1.5 ui-subtle hover:text-[var(--ink)] ui-row-hover rounded-md"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteTask(task)}
                      aria-label={`Elimina ${task.title}`}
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
      )}

      {tab === 'calendar' && (
        <div className="ui-surface border rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b ui-border">
            <h2 className="text-base font-semibold ui-ink capitalize">{monthLabel}</h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Mese precedente"
                onClick={() =>
                  setCalMonth((prev) =>
                    prev.month === 0 ? { year: prev.year - 1, month: 11 } : { ...prev, month: prev.month - 1 },
                  )
                }
                className="p-1.5 ui-muted ui-row-hover rounded-md"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const d = new Date();
                  setCalMonth({ year: d.getFullYear(), month: d.getMonth() });
                }}
                className="px-2.5 py-1 text-xs font-medium ui-muted ui-row-hover rounded-md"
              >
                Oggi
              </button>
              <button
                type="button"
                aria-label="Mese successivo"
                onClick={() =>
                  setCalMonth((prev) =>
                    prev.month === 11 ? { year: prev.year + 1, month: 0 } : { ...prev, month: prev.month + 1 },
                  )
                }
                className="p-1.5 ui-muted ui-row-hover rounded-md"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 border-b ui-border ui-surface-muted">
            {['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'].map((d) => (
              <div key={d} className="py-2 text-center text-xs font-medium ui-subtle">{d}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 divide-x divide-y ui-divider">
            {calCells.map((day, idx) => {
              if (day === null) {
                return <div key={`empty-${idx}`} className="min-h-[92px] ui-surface-muted" />;
              }
              const dateKey = `${calMonth.year}-${String(calMonth.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
              const isToday = dateKey === todayISO();
              const dayTasks = tasksByDate.get(dateKey) || [];
              return (
                <div key={dateKey} className={`min-h-[92px] p-2 ${isToday ? 'bg-[var(--accent-soft)]/60' : 'bg-[var(--surface)]'}`}>
                  <span className={`text-xs font-mono tabular-nums ${isToday ? 'font-bold ui-accent-text' : 'ui-subtle'}`}>
                    {day}
                  </span>
                  <div className="mt-1 space-y-1">
                    {dayTasks.map((t) => {
                      const info = getTaskInfo(t, 30);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => openCompleteModal(t)}
                          className={`w-full text-left px-1.5 py-1 rounded text-[11px] font-medium truncate transition-colors ${
                            info.status === 'scaduta'
                              ? 'bg-red-500/15 ui-danger'
                              : info.status === 'scadenza'
                                ? 'bg-amber-500/15 ui-warn'
                                : 'ui-surface-muted ui-ink'
                          }`}
                        >
                          {t.title}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'history' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
            {(
              [
                ['tutte', 'Tutti i tipi'],
                ['ordinaria', 'Ordinarie'],
                ['straordinaria', 'Straordinarie'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTypeFilter(k)}
                className={`px-3 py-1.5 rounded-md font-medium border transition-colors whitespace-nowrap ${
                  typeFilter === k
                    ? 'ui-accent-soft border-[var(--accent)]/40 font-semibold'
                    : 'bg-[var(--surface)] ui-muted ui-border hover:text-[var(--ink)]'
                }`}
              >
                {label}
              </button>
            ))}
            {systems.length > 0 && (
              <select
                aria-label="Filtra storico per impianto"
                value={systemFilter}
                onChange={(e) => setSystemFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border ui-border rounded-md bg-[var(--surface)] ui-ink"
              >
                <option value="all">Tutti gli impianti</option>
                {systems.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="ui-surface border rounded-xl overflow-hidden">
            {filteredLogs.length === 0 ? (
              <div className="p-10 text-center text-sm ui-subtle">
                Nessun intervento completato per i filtri selezionati.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b ui-border ui-surface-muted">
                      <th className="py-3 px-4 text-xs font-semibold ui-muted whitespace-nowrap">Data</th>
                      <th className="py-3 px-4 text-xs font-semibold ui-muted">Intervento</th>
                      <th className="py-3 px-4 text-xs font-semibold ui-muted whitespace-nowrap">Tipo</th>
                      <th className="py-3 px-4 text-xs font-semibold ui-muted whitespace-nowrap">Impianto</th>
                      <th className="py-3 px-4 text-xs font-semibold ui-muted whitespace-nowrap">Eseguito da</th>
                      <th className="py-3 px-4 text-xs font-semibold ui-muted text-right whitespace-nowrap">Costo</th>
                      <th className="py-3 px-4 text-xs font-semibold ui-muted">Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y ui-divider">
                    {filteredLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-3 px-4 text-sm ui-muted whitespace-nowrap tabular-nums">
                          {formatDateIT(log.completedDate)}
                        </td>
                        <td className="py-3 px-4 text-sm font-medium ui-ink">{log.taskTitle}</td>
                        <td className={`py-3 px-4 text-xs whitespace-nowrap ${log.maintenanceType === 'straordinaria' ? 'font-semibold ui-warn' : 'ui-subtle'}`}>
                          {MAINTENANCE_TYPE_LABELS[log.maintenanceType || 'ordinaria']}
                        </td>
                        <td className="py-3 px-4 text-xs ui-muted whitespace-nowrap">
                          {log.systemId && systemMap.has(log.systemId) ? (
                            onOpenSystem ? (
                              <button
                                type="button"
                                onClick={() => onOpenSystem(log.systemId!)}
                                className="ui-accent-text hover:underline"
                              >
                                {systemMap.get(log.systemId)}
                              </button>
                            ) : (
                              systemMap.get(log.systemId)
                            )
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-3 px-4 text-sm ui-muted whitespace-nowrap">{log.maintainerName || '—'}</td>
                        <td className="py-3 px-4 text-sm font-mono tabular-nums text-right ui-ink">
                          {formatCurrency(log.costEur, db.settings.currency)}
                        </td>
                        <td className="py-3 px-4 text-xs ui-subtle max-w-xs">{log.notes || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add/Edit Task Modal */}
      <Modal
        open={taskModalOpen}
        onClose={() => setTaskModalOpen(false)}
        title={editingTask ? 'Modifica manutenzione' : 'Nuova manutenzione programmata'}
        width="lg"
      >
        <form onSubmit={handleSaveTask} className="space-y-4">
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Titolo attività *</label>
            <input
              type="text"
              required
              value={taskForm.title}
              onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
              placeholder="es. Controllo pressione caldaia"
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Tipo intervento</label>
              <select
                value={taskForm.maintenanceType}
                onChange={(e) => setTaskForm({ ...taskForm, maintenanceType: e.target.value as MaintenanceType })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
              >
                <option value="ordinaria">Ordinaria</option>
                <option value="straordinaria">Straordinaria</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Frequenza</label>
              <select
                value={taskForm.frequency}
                onChange={(e) => setTaskForm({ ...taskForm, frequency: e.target.value as MaintenanceFrequency })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
              >
                {Object.entries(FREQUENCY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">
                {taskForm.frequency === 'una-tantum' ? 'Data prevista *' : 'Prossima scadenza *'}
              </label>
              <input
                type="date"
                required
                value={taskForm.nextDueDate}
                onChange={(e) => setTaskForm({ ...taskForm, nextDueDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Costo stimato (€)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={taskForm.estimatedCostEur}
                onChange={(e) => setTaskForm({ ...taskForm, estimatedCostEur: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Impianto</label>
              <select
                value={taskForm.systemId}
                onChange={(e) => setTaskForm({ ...taskForm, systemId: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
              >
                <option value="">Nessuno</option>
                {systems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Apparato / Garanzia</label>
              <select
                value={taskForm.assetId}
                onChange={(e) => setTaskForm({ ...taskForm, assetId: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
              >
                <option value="">Nessuno</option>
                {db.assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Stanza</label>
              <select
                value={taskForm.roomId}
                onChange={(e) => setTaskForm({ ...taskForm, roomId: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
              >
                <option value="">Generale</option>
                {db.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium ui-muted mb-1">Manutentore</label>
              <select
                value={taskForm.maintainerId}
                onChange={(e) => setTaskForm({ ...taskForm, maintainerId: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)]"
              >
                <option value="">Fai da te</option>
                {db.maintainers.map((m) => <option key={m.id} value={m.id}>{m.companyName}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Descrizione e istruzioni</label>
            <textarea
              rows={2}
              value={taskForm.description}
              onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })}
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setTaskModalOpen(false)} className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md">
              Annulla
            </button>
            <button type="submit" className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md">
              Salva scadenza
            </button>
          </div>
        </form>
      </Modal>

      {/* Complete Task Modal */}
      <Modal
        open={Boolean(completeModalTask)}
        onClose={() => setCompleteModalTask(null)}
        title="Registra intervento eseguito"
        subtitle={
          completeModalTask
            ? completeModalTask.frequency === 'una-tantum'
              ? `${completeModalTask.title} · Intervento una tantum: verrà salvato nello storico e segnato come completato.`
              : `${completeModalTask.title} · La prossima scadenza verrà ricalcolata automaticamente (${FREQUENCY_LABELS[completeModalTask.frequency]}).`
            : ''
        }
        width="md"
      >
        <form onSubmit={handleCompleteSubmit} className="space-y-4">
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
              <label className="block text-xs font-medium ui-muted mb-1">Costo effettivo (€)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={completeForm.costEur}
                onChange={(e) => setCompleteForm({ ...completeForm, costEur: e.target.value })}
                className="w-full px-3 py-2 text-sm border ui-border rounded-md font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Eseguito da</label>
            <input
              type="text"
              value={completeForm.maintainerName}
              onChange={(e) => setCompleteForm({ ...completeForm, maintainerName: e.target.value })}
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium ui-muted mb-1">Esito e note tecniche</label>
            <textarea
              rows={3}
              value={completeForm.notes}
              onChange={(e) => setCompleteForm({ ...completeForm, notes: e.target.value })}
              placeholder="Ricambi sostituiti, parametri letti, numero rapporto..."
              className="w-full px-3 py-2 text-sm border ui-border rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCompleteModalTask(null)} className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md">
              Annulla
            </button>
            <button type="submit" className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md">
              Conferma esecuzione
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
