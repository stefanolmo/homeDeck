import { ArrowRight, CheckCircle2, FileText, MapPin } from 'lucide-react';
import type { DimoraDatabase } from '../types';
import { formatCurrency, formatDateIT, getTaskInfo, getWarrantyInfo } from '../lib/format';
import { CollectionIcon } from './ui/CollectionIcon';

export type NavSection =
  | 'overview'
  | 'floorplan'
  | 'inventories'
  | 'warranties'
  | 'maintenance'
  | 'maintainers'
  | 'documents'
  | 'settings';

interface OverviewViewProps {
  db: DimoraDatabase;
  onNavigate: (section: NavSection, payload?: { collectionId?: string; roomId?: string }) => void;
  onCompleteTask: (taskId: string) => void;
}

export function OverviewView({ db, onNavigate, onCompleteTask }: OverviewViewProps) {
  const totalItems = db.items.reduce((acc, item) => acc + item.quantity, 0);
  const totalSqm = db.rooms.reduce((acc, r) => acc + (r.areaSqm || 0), 0);

  const assetInfos = db.assets.map((asset) => ({
    asset,
    info: getWarrantyInfo(asset, db.settings.warningDaysAhead),
  }));
  const activeWarrantiesCount = assetInfos.filter((a) => a.info.status !== 'scaduta').length;
  const expiringWarranties = assetInfos
    .filter((a) => a.info.status === 'scadenza' || a.info.status === 'scaduta')
    .sort((a, b) => a.info.daysLeft - b.info.daysLeft)
    .slice(0, 5);

  const taskInfos = db.maintenanceTasks.map((task) => ({
    task,
    info: getTaskInfo(task, 30),
  }));
  const dueTasks = taskInfos
    .filter((t) => t.info.status === 'scaduta' || t.info.status === 'scadenza')
    .sort((a, b) => a.info.daysLeft - b.info.daysLeft);

  const roomMap = new Map(db.rooms.map((r) => [r.id, r.name]));
  const totalCatalogValue =
    db.items.reduce((acc, i) => acc + (i.valueEur || 0) * i.quantity, 0) +
    db.assets.reduce((acc, a) => acc + (a.purchasePriceEur || 0), 0);

  const recentDocs = db.documents.slice(0, 4);

  return (
    <div className="space-y-8">
      {/* Architectural Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 bg-white border border-[#E2E6EC] rounded-lg overflow-hidden items-stretch">
        <div className="lg:col-span-5 p-6 lg:p-8 flex flex-col justify-between gap-6">
          <div>
            <p className="text-xs font-medium text-[#64748B]">
              {db.settings.address || 'Registro domestico locale'}
            </p>
            <h1 className="mt-2 text-2xl lg:text-3xl font-semibold tracking-tight text-[#0F172A] leading-tight">
              {db.settings.houseName}
            </h1>
            <p className="mt-3 text-sm text-[#475569] leading-relaxed max-w-md">
              Archivio centralizzato per stanze, planimetrie, inventari personalizzati, scadenze di garanzia, manutenzioni programmate e manuali tecnici.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('floorplan')}
              className="px-4 py-2 text-sm font-medium text-white bg-[#1E4D6B] hover:bg-[#163B52] rounded-md transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <MapPin className="w-4 h-4" />
              Apri planimetria
            </button>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="px-4 py-2 text-sm font-medium text-[#0F172A] bg-white hover:bg-slate-50 border border-[#E2E6EC] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              Carica manuale PDF
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 relative min-h-[220px] lg:min-h-[280px] bg-slate-200">
          <img
            src="/src/assets/images/home_overview_hero_1797682976038.jpg"
            alt="Interno contemporaneo della casa"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover lg:h-full"
          />
          <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-slate-950/60 to-transparent flex items-end px-6 pb-4">
            <p className="text-xs font-medium text-white/95 tabular-nums">
              {db.rooms.length} stanze · {totalSqm} m² censiti · Valore registrato {formatCurrency(totalCatalogValue, db.settings.currency)}
            </p>
          </div>
        </div>
      </section>

      {/* 4-column KPI strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-[#E2E6EC] rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-[#E2E6EC]">
        <button
          type="button"
          onClick={() => onNavigate('floorplan')}
          className="p-5 text-left hover:bg-slate-50/70 transition-colors"
        >
          <p className="text-xs font-medium text-[#64748B]">Stanze e locali</p>
          <p className="mt-2 text-2xl font-semibold text-[#0F172A] font-mono tabular-nums">{db.rooms.length}</p>
          <p className="mt-1 text-xs text-[#64748B] tabular-nums">{db.floorPlans.length} planimetria · {totalSqm} m²</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventories')}
          className="p-5 text-left hover:bg-slate-50/70 transition-colors"
        >
          <p className="text-xs font-medium text-[#64748B]">Elementi in inventario</p>
          <p className="mt-2 text-2xl font-semibold text-[#0F172A] font-mono tabular-nums">{totalItems}</p>
          <p className="mt-1 text-xs text-[#64748B] tabular-nums">{db.collections.length} inventari attivi</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('warranties')}
          className="p-5 text-left hover:bg-slate-50/70 transition-colors"
        >
          <p className="text-xs font-medium text-[#64748B]">Garanzie attive</p>
          <p className="mt-2 text-2xl font-semibold text-[#0F172A] font-mono tabular-nums">{activeWarrantiesCount}</p>
          <p className="mt-1 text-xs text-[#64748B] tabular-nums">su {db.assets.length} impianti e apparati</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('maintenance')}
          className="p-5 text-left hover:bg-slate-50/70 transition-colors"
        >
          <p className="text-xs font-medium text-[#64748B]">Scadenze imminenti</p>
          <p className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${dueTasks.some((t) => t.info.status === 'scaduta') ? 'text-[#B91C1C]' : 'text-[#0F172A]'}`}>
            {dueTasks.length}
          </p>
          <p className="mt-1 text-xs text-[#64748B] tabular-nums">entro i prossimi 30 giorni</p>
        </button>
      </section>

      {/* Two-column operational tables */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Urgent Maintenance */}
        <div className="lg:col-span-7 bg-white border border-[#E2E6EC] rounded-lg overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#E2E6EC]">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">Manutenzioni da programmare</h2>
              <p className="text-xs text-[#64748B] mt-0.5">Interventi scaduti o in scadenza entro 30 giorni</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('maintenance')}
              className="text-xs font-medium text-[#1E4D6B] hover:text-[#163B52] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              Vedi tutte
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {dueTasks.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm font-medium text-[#0F172A]">Nessuna scadenza urgente</p>
              <p className="text-xs text-[#64748B] mt-1">Tutte le manutenzioni programmate sono in regola.</p>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E6EC]">
              {dueTasks.slice(0, 5).map(({ task, info }) => (
                <div key={task.id} className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#0F172A] truncate">{task.title}</p>
                    <p className="mt-0.5 text-xs text-[#64748B] flex flex-wrap items-center gap-1.5 tabular-nums">
                      <span>{task.roomId ? roomMap.get(task.roomId) || 'Casa' : 'Generale'}</span>
                      <span aria-hidden="true">·</span>
                      <span>Scadenza {formatDateIT(task.nextDueDate)}</span>
                      <span aria-hidden="true">·</span>
                      <span className={info.status === 'scaduta' ? 'text-[#B91C1C] font-medium' : 'text-[#B45309] font-medium'}>
                        {info.daysLeft < 0
                          ? `In ritardo di ${Math.abs(info.daysLeft)} gg`
                          : info.daysLeft === 0
                            ? 'Scade oggi'
                            : `Tra ${info.daysLeft} gg`}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onCompleteTask(task.id)}
                    className="px-3 py-1.5 text-xs font-medium text-[#1E4D6B] hover:bg-[#ECF3F7] border border-[#E2E6EC] rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Eseguita
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Warranties attention */}
        <div className="lg:col-span-5 bg-white border border-[#E2E6EC] rounded-lg overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#E2E6EC]">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">Stato garanzie</h2>
              <p className="text-xs text-[#64748B] mt-0.5">Coperture scadute o prossime al termine</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('warranties')}
              className="text-xs font-medium text-[#1E4D6B] hover:text-[#163B52] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              Registro
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {expiringWarranties.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm font-medium text-[#0F172A]">Tutte le garanzie sono ampie</p>
              <p className="text-xs text-[#64748B] mt-1">Nessun apparecchio in scadenza entro {db.settings.warningDaysAhead} giorni.</p>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E6EC]">
              {expiringWarranties.map(({ asset, info }) => (
                <div key={asset.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#0F172A] truncate">{asset.name}</p>
                    <p className="mt-0.5 text-xs text-[#64748B] truncate tabular-nums">
                      {asset.brand} {asset.model} · Termine {formatDateIT(info.expiryDate)}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-medium whitespace-nowrap shrink-0 tabular-nums ${
                      info.status === 'scaduta' ? 'text-[#B91C1C]' : 'text-[#B45309]'
                    }`}
                  >
                    {info.status === 'scaduta' ? 'Scaduta' : `${info.daysLeft} gg`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Customizable Inventories & Recent Documents */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-[#E2E6EC] rounded-lg overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#E2E6EC]">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">Inventari personalizzati</h2>
              <p className="text-xs text-[#64748B] mt-0.5">Collezioni su misura con campi definiti dall’utente</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventories')}
              className="text-xs font-medium text-[#1E4D6B] hover:text-[#163B52] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              Gestisci
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 divide-[#E2E6EC]">
            {db.collections.map((col, idx) => {
              const count = db.items.filter((i) => i.collectionId === col.id).reduce((s, i) => s + i.quantity, 0);
              return (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => onNavigate('inventories', { collectionId: col.id })}
                  className={`p-5 text-left hover:bg-slate-50/80 transition-colors flex flex-col justify-between gap-3 ${
                    idx % 2 === 1 ? 'sm:border-l border-[#E2E6EC]' : ''
                  } ${idx >= 2 ? 'sm:border-t border-[#E2E6EC]' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CollectionIcon name={col.icon} className="w-4 h-4 text-[#1E4D6B] shrink-0" />
                      <span className="text-sm font-semibold text-[#0F172A] truncate">{col.name}</span>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-[#64748B] shrink-0">{count}</span>
                  </div>
                  <p className="text-xs text-[#64748B] line-clamp-2">{col.description || `${col.fields.length} campi personalizzati`}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-[#E2E6EC] rounded-lg overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#E2E6EC]">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">Documenti e manuali</h2>
              <p className="text-xs text-[#64748B] mt-0.5">Ultimi allegati caricati in archivio</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="text-xs font-medium text-[#1E4D6B] hover:text-[#163B52] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              Archivio
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {recentDocs.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm text-[#64748B]">Nessun documento caricato</p>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E6EC]">
              {recentDocs.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => onNavigate('documents')}
                  className="w-full px-5 py-3.5 text-left hover:bg-slate-50/70 transition-colors flex items-center gap-3"
                >
                  <FileText className="w-4 h-4 text-[#64748B] shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[#0F172A] truncate">{doc.title}</p>
                    <p className="text-xs text-[#64748B] truncate">
                      {doc.category} · {formatDateIT(doc.uploadedAt)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
