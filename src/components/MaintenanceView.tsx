import React, { useMemo, useState } from 'react';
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
import type { DimoraDatabase, MaintenanceFrequency, MaintenanceTask } from '../types';
import { api } from '../lib/api';
import { FREQUENCY_LABELS, formatCurrency, formatDateIT, getTaskInfo, todayISO } from '../lib/format';
import { Modal } from './ui/Modal';
import { EmptyState } from './ui/EmptyState';

interface MaintenanceViewProps {
  db: DimoraDatabase;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

export function MaintenanceView({ db, onRefresh, onToast }: MaintenanceViewProps) {
  const [tab, setTab] = useState<'list' | 'calendar' | 'history'>('list');
  const [statusFilter, setStatusFilter] = useState<'tutte' | 'scaduta' | 'scadenza' | 'programmata'>('tutte');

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
    frequency: 'annuale' as MaintenanceFrequency,
    nextDueDate: todayISO(),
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

  const roomMap = useMemo(() => new Map(db.rooms.map((r) => [r.id, r.name])), [db.rooms]);
  const assetMap = useMemo(() => new Map(db.assets.map((a) => [a.id, a.name])), [db.assets]);
  const maintainerMap = useMemo(() => new Map(db.maintainers.map((m) => [m.id, m.companyName])), [db.maintainers]);

  const enriched = useMemo(
    () =>
      db.maintenanceTasks
        .map((task) => ({ task, info: getTaskInfo(task, 30) }))
        .sort((a, b) => a.info.daysLeft - b.info.daysLeft),
    [db.maintenanceTasks],
  );

  const filtered = enriched.filter(
    ({ info }) => statusFilter === 'tutte' || info.status === statusFilter,
  );

  const openNewTask = () => {
    setEditingTask(null);
    setTaskForm({
      title: '',
      description: '',
      frequency: 'annuale',
      nextDueDate: todayISO(),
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
      frequency: task.frequency,
      nextDueDate: task.nextDueDate,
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
      const payload = {
        title: taskForm.title.trim(),
        description: taskForm.description.trim() || undefined,
        frequency: taskForm.frequency,
        nextDueDate: taskForm.nextDueDate,
        assetId: taskForm.assetId || undefined,
        roomId: taskForm.roomId || undefined,
        maintainerId: taskForm.maintainerId || undefined,
        estimatedCostEur: taskForm.estimatedCostEur !== '' ? Number(taskForm.estimatedCostEur) : undefined,
        priority: taskForm.priority,
      };
      if (editingTask) {
        await api.updateTask(editingTask.id, payload);
        onToast('Attività aggiornata');
      } else {
        await api.createTask(payload);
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
      setCompleteModalTask(null);
      onToast('Intervento registrato e prossima scadenza aggiornata');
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
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('list')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              tab === 'list' ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#475569]'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            Elenco
          </button>
          <button
            type="button"
            onClick={() => setTab('calendar')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              tab === 'calendar' ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#475569]'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" />
            Calendario
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              tab === 'history' ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#475569]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Storico ({db.maintenanceLogs.length})
          </button>
        </div>

        <button
          type="button"
          onClick={openNewTask}
          className="px-4 py-2 text-sm font-medium text-white bg-[#1E4D6B] hover:bg-[#163B52] rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Nuova scadenza
        </button>
      </div>

      {tab === 'list' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {(
              [
                ['tutte', 'Tutte'],
                ['scaduta', 'Scadute'],
                ['scadenza', 'In scadenza (30 gg)'],
                ['programmata', 'Programmate'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setStatusFilter(k)}
                className={`px-3 py-1.5 rounded-md font-medium border transition-colors whitespace-nowrap ${
                  statusFilter === k
                    ? 'bg-[#0F172A] text-white border-[#0F172A]'
                    : 'bg-white text-[#475569] border-[#E2E6EC] hover:text-[#0F172A]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="w-8 h-8" />}
              title="Nessuna manutenzione in questa vista"
              description="Pianifica revisioni periodiche come caldaia, filtri clima, quadro elettrico o pulizia elettrodomestici."
              actionLabel="Aggiungi scadenza"
              onAction={openNewTask}
            />
          ) : (
            <div className="bg-white border border-[#E2E6EC] rounded-lg overflow-hidden divide-y divide-[#E2E6EC]">
              {filtered.map(({ task, info }) => (
                <div key={task.id} className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <h3 className="text-sm font-semibold text-[#0F172A]">{task.title}</h3>
                      <span
                        className={`text-xs font-medium tabular-nums ${
                          info.status === 'scaduta'
                            ? 'text-[#B91C1C]'
                            : info.status === 'scadenza'
                              ? 'text-[#B45309]'
                              : info.status === 'completata'
                                ? 'text-[#15803D]'
                                : 'text-[#64748B]'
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
                      <p className="mt-1 text-xs text-[#475569]">{task.description}</p>
                    )}
                    <p className="mt-1.5 text-xs text-[#64748B] flex flex-wrap items-center gap-1.5 tabular-nums">
                      <span>Cadenza: {FREQUENCY_LABELS[task.frequency]}</span>
                      <span aria-hidden="true">·</span>
                      <span>Prossima: {formatDateIT(task.nextDueDate)}</span>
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
                      className="px-3 py-1.5 text-xs font-medium text-[#1E4D6B] border border-[#E2E6EC] hover:bg-[#ECF3F7] rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Segna eseguita
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditTask(task)}
                      aria-label={`Modifica ${task.title}`}
                      className="p-1.5 text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100 rounded-md"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteTask(task)}
                      aria-label={`Elimina ${task.title}`}
                      className="p-1.5 text-[#64748B] hover:text-[#B91C1C] hover:bg-red-50 rounded-md"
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

      {tab === 'calendar' && (
        <div className="bg-white border border-[#E2E6EC] rounded-lg overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E6EC]">
            <h2 className="text-base font-semibold text-[#0F172A] capitalize">{monthLabel}</h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Mese precedente"
                onClick={() =>
                  setCalMonth((prev) =>
                    prev.month === 0 ? { year: prev.year - 1, month: 11 } : { ...prev, month: prev.month - 1 },
                  )
                }
                className="p-1.5 text-[#475569] hover:bg-slate-100 rounded-md"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const d = new Date();
                  setCalMonth({ year: d.getFullYear(), month: d.getMonth() });
                }}
                className="px-2.5 py-1 text-xs font-medium text-[#475569] hover:bg-slate-100 rounded-md"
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
                className="p-1.5 text-[#475569] hover:bg-slate-100 rounded-md"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 border-b border-[#E2E6EC] bg-slate-50/70">
            {['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'].map((d) => (
              <div key={d} className="py-2 text-center text-xs font-medium text-[#64748B]">{d}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 divide-x divide-y divide-[#E2E6EC]">
            {calCells.map((day, idx) => {
              if (day === null) {
                return <div key={`empty-${idx}`} className="min-h-[92px] bg-[#F8FAFC]" />;
              }
              const dateKey = `${calMonth.year}-${String(calMonth.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
              const isToday = dateKey === todayISO();
              const dayTasks = tasksByDate.get(dateKey) || [];
              return (
                <div key={dateKey} className={`min-h-[92px] p-2 ${isToday ? 'bg-[#ECF3F7]/50' : 'bg-white'}`}>
                  <span className={`text-xs font-mono tabular-nums ${isToday ? 'font-bold text-[#1E4D6B]' : 'text-[#64748B]'}`}>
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
                              ? 'bg-red-50 text-[#B91C1C]'
                              : info.status === 'scadenza'
                                ? 'bg-amber-50 text-[#B45309]'
                                : 'bg-slate-100 text-[#0F172A]'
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
        <div className="bg-white border border-[#E2E6EC] rounded-lg overflow-hidden">
          {db.maintenanceLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#64748B]">
              Nessun intervento completato registrato.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E6EC] bg-slate-50/70">
                    <th className="py-3 px-4 text-xs font-semibold text-[#475569] whitespace-nowrap">Data</th>
                    <th className="py-3 px-4 text-xs font-semibold text-[#475569]">Intervento</th>
                    <th className="py-3 px-4 text-xs font-semibold text-[#475569] whitespace-nowrap">Eseguito da</th>
                    <th className="py-3 px-4 text-xs font-semibold text-[#475569] text-right whitespace-nowrap">Costo</th>
                    <th className="py-3 px-4 text-xs font-semibold text-[#475569]">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6EC]">
                  {db.maintenanceLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-3 px-4 text-sm text-[#475569] whitespace-nowrap tabular-nums">
                        {formatDateIT(log.completedDate)}
                      </td>
                      <td className="py-3 px-4 text-sm font-medium text-[#0F172A]">{log.taskTitle}</td>
                      <td className="py-3 px-4 text-sm text-[#475569] whitespace-nowrap">{log.maintainerName || '—'}</td>
                      <td className="py-3 px-4 text-sm font-mono tabular-nums text-right text-[#0F172A]">
                        {formatCurrency(log.costEur, db.settings.currency)}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#64748B] max-w-xs">{log.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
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
            <label className="block text-xs font-medium text-[#475569] mb-1">Titolo attività *</label>
            <input
              type="text"
              required
              value={taskForm.title}
              onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
              placeholder="es. Controllo pressione caldaia"
              className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">Frequenza</label>
              <select
                value={taskForm.frequency}
                onChange={(e) => setTaskForm({ ...taskForm, frequency: e.target.value as MaintenanceFrequency })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md bg-white"
              >
                {Object.entries(FREQUENCY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">Prossima scadenza *</label>
              <input
                type="date"
                required
                value={taskForm.nextDueDate}
                onChange={(e) => setTaskForm({ ...taskForm, nextDueDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">Costo stimato (€)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={taskForm.estimatedCostEur}
                onChange={(e) => setTaskForm({ ...taskForm, estimatedCostEur: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">Impianto / Apparato</label>
              <select
                value={taskForm.assetId}
                onChange={(e) => setTaskForm({ ...taskForm, assetId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md bg-white"
              >
                <option value="">Nessuno</option>
                {db.assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">Stanza</label>
              <select
                value={taskForm.roomId}
                onChange={(e) => setTaskForm({ ...taskForm, roomId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md bg-white"
              >
                <option value="">Generale</option>
                {db.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">Manutentore</label>
              <select
                value={taskForm.maintainerId}
                onChange={(e) => setTaskForm({ ...taskForm, maintainerId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md bg-white"
              >
                <option value="">Fai da te</option>
                {db.maintainers.map((m) => <option key={m.id} value={m.id}>{m.companyName}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#475569] mb-1">Descrizione e istruzioni</label>
            <textarea
              rows={2}
              value={taskForm.description}
              onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setTaskModalOpen(false)} className="px-4 py-2 text-sm font-medium text-[#475569] hover:bg-slate-100 rounded-md">
              Annulla
            </button>
            <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-[#1E4D6B] hover:bg-[#163B52] rounded-md">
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
            ? `${completeModalTask.title} · La prossima scadenza verrà ricalcolata automaticamente (${FREQUENCY_LABELS[completeModalTask.frequency]}).`
            : ''
        }
        width="md"
      >
        <form onSubmit={handleCompleteSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">Data esecuzione *</label>
              <input
                type="date"
                required
                value={completeForm.completedDate}
                onChange={(e) => setCompleteForm({ ...completeForm, completedDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">Costo effettivo (€)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={completeForm.costEur}
                onChange={(e) => setCompleteForm({ ...completeForm, costEur: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#475569] mb-1">Eseguito da</label>
            <input
              type="text"
              value={completeForm.maintainerName}
              onChange={(e) => setCompleteForm({ ...completeForm, maintainerName: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#475569] mb-1">Esito e note tecniche</label>
            <textarea
              rows={3}
              value={completeForm.notes}
              onChange={(e) => setCompleteForm({ ...completeForm, notes: e.target.value })}
              placeholder="Ricambi sostituiti, parametri letti, numero rapporto..."
              className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCompleteModalTask(null)} className="px-4 py-2 text-sm font-medium text-[#475569] hover:bg-slate-100 rounded-md">
              Annulla
            </button>
            <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-[#1E4D6B] hover:bg-[#163B52] rounded-md">
              Conferma esecuzione
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
