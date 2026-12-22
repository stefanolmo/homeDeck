import { ArrowRight, CheckCircle2, FileText, MapPin } from 'lucide-react';
import type { DimoraDatabase } from '../types';
import { formatDateIT, getTaskInfo, getWarrantyInfo, isSafeHref } from '../lib/format';
import { CollectionIcon } from './ui/CollectionIcon';

export type NavSection =
  | 'overview'
  | 'floorplan'
  | 'inventories'
  | 'warranties'
  | 'systems'
  | 'vault'
  | 'vehicles'
  | 'contracts'
  | 'maintenance'
  | 'maintainers'
  | 'documents'
  | 'settings'
  | 'docker';

interface OverviewViewProps {
  db: DimoraDatabase;
  onNavigate: (
    section: NavSection,
    payload?: {
      collectionId?: string;
      roomId?: string;
      roomFilterId?: string;
      tab?: 'plan' | 'containers';
      containerId?: string;
      vehicleId?: string;
      systemId?: string;
      contractId?: string;
      vaultEntryId?: string;
    },
  ) => void;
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

  const recentDocs = db.documents.slice(0, 4);
  const heroSrc =
    db.settings.heroImageUrl && isSafeHref(db.settings.heroImageUrl)
      ? db.settings.heroImageUrl
      : '/src/assets/images/home_overview_hero_1797682976038.jpg';

  return (
    <div className="space-y-8">
      {/* Warm Architectural Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 ui-surface border rounded-xl overflow-hidden items-stretch shadow-[0_8px_30px_-18px_rgba(31,27,22,0.18)]">
        <div className="lg:col-span-5 p-7 lg:p-9 flex flex-col justify-between gap-7">
          <div>
            <p className="text-xs font-medium ui-subtle">
              {[
                db.settings.address || 'Registro domestico personale',
                db.settings.ownerName
                  ? `${db.settings.ownerName.includes(',') ? 'Intestatari' : 'Intestatario'}: ${db.settings.ownerName}`
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <h1 className="mt-2.5 text-3xl lg:text-[2.15rem] font-medium ui-ink leading-[1.15]">
              {db.settings.houseName}
            </h1>
            <p className="mt-3.5 text-sm ui-muted leading-relaxed max-w-md">
              Tutta la casa in un unico posto: planimetrie interattive, inventari su misura, scadenze di garanzia, manutenzioni e manuali tecnici.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('floorplan')}
              className="px-4 py-2.5 text-sm font-medium ui-accent-btn rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <MapPin className="w-4 h-4" />
              Apri planimetria
            </button>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="px-4 py-2.5 text-sm font-medium ui-ink ui-surface-muted hover:opacity-90 border ui-border rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Carica manuale PDF
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 relative min-h-[240px] lg:min-h-[320px] xl:min-h-[360px] 2xl:min-h-[420px] ui-surface-muted">
          <img
            src={heroSrc}
            alt={`Copertina di ${db.settings.houseName}`}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover lg:h-full"
          />
          <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#1A1612]/75 via-[#1A1612]/25 to-transparent flex items-end px-6 pb-4">
            <p className="text-xs font-medium text-[#FAF6F0] tabular-nums">
              {db.rooms.length} stanze · {totalSqm} m² censiti
            </p>
          </div>
        </div>
      </section>

      {/* 4-column KPI strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 ui-surface border rounded-xl overflow-hidden divide-y lg:divide-y-0 lg:divide-x ui-divider">
        <button
          type="button"
          onClick={() => onNavigate('floorplan')}
          className="p-5 sm:p-6 text-left ui-row-hover transition-colors"
        >
          <p className="text-xs font-medium ui-subtle">Stanze e locali</p>
          <p className="mt-2 text-[1.7rem] font-medium ui-ink font-[var(--font-display)] tabular-nums leading-none">{db.rooms.length}</p>
          <p className="mt-2 text-xs ui-subtle tabular-nums">{db.floorPlans.length} planimetria · {totalSqm} m²</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventories')}
          className="p-5 sm:p-6 text-left ui-row-hover transition-colors"
        >
          <p className="text-xs font-medium ui-subtle">Elementi in inventario</p>
          <p className="mt-2 text-[1.7rem] font-medium ui-ink font-[var(--font-display)] tabular-nums leading-none">{totalItems}</p>
          <p className="mt-2 text-xs ui-subtle tabular-nums">{db.collections.length} inventari attivi</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('warranties')}
          className="p-5 sm:p-6 text-left ui-row-hover transition-colors"
        >
          <p className="text-xs font-medium ui-subtle">Garanzie attive</p>
          <p className="mt-2 text-[1.7rem] font-medium ui-ink font-[var(--font-display)] tabular-nums leading-none">{activeWarrantiesCount}</p>
          <p className="mt-2 text-xs ui-subtle tabular-nums">su {db.assets.length} impianti e apparati</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('maintenance')}
          className="p-5 sm:p-6 text-left ui-row-hover transition-colors"
        >
          <p className="text-xs font-medium ui-subtle">Scadenze imminenti</p>
          <p className={`mt-2 text-[1.7rem] font-medium font-[var(--font-display)] tabular-nums leading-none ${dueTasks.some((t) => t.info.status === 'scaduta') ? 'ui-danger' : 'ui-ink'}`}>
            {dueTasks.length}
          </p>
          <p className="mt-2 text-xs ui-subtle tabular-nums">entro i prossimi 30 giorni</p>
        </button>
      </section>

      {/* Two-column operational tables */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Urgent Maintenance */}
        <div className="lg:col-span-7 ui-surface border rounded-xl overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-6 py-4 border-b ui-border">
            <div>
              <h2 className="text-lg font-medium ui-ink">Manutenzioni da programmare</h2>
              <p className="text-xs ui-subtle mt-0.5">Interventi scaduti o in scadenza entro 30 giorni</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('maintenance')}
              className="text-xs font-medium ui-accent-text hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              Vedi tutte
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {dueTasks.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <p className="text-sm font-medium ui-ink">Nessuna scadenza urgente</p>
              <p className="text-xs ui-subtle mt-1">Tutte le manutenzioni programmate sono in regola.</p>
            </div>
          ) : (
            <div className="divide-y ui-divider">
              {dueTasks.slice(0, 5).map(({ task, info }) => (
                <div key={task.id} className="px-6 py-4 flex items-center justify-between gap-4 ui-row-hover transition-colors">
                  <div className="min-w-0">
                    <p className="text-sm font-medium ui-ink truncate">{task.title}</p>
                    <p className="mt-0.5 text-xs ui-subtle flex flex-wrap items-center gap-1.5 tabular-nums">
                      <span>{task.roomId ? roomMap.get(task.roomId) || 'Casa' : 'Generale'}</span>
                      <span aria-hidden="true">·</span>
                      <span>Scadenza {formatDateIT(task.nextDueDate)}</span>
                      <span aria-hidden="true">·</span>
                      <span className={info.status === 'scaduta' ? 'ui-danger font-medium' : 'ui-warn font-medium'}>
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
                    className="px-3 py-1.5 text-xs font-medium ui-accent-soft hover:opacity-90 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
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
        <div className="lg:col-span-5 ui-surface border rounded-xl overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-6 py-4 border-b ui-border">
            <div>
              <h2 className="text-lg font-medium ui-ink">Stato garanzie</h2>
              <p className="text-xs ui-subtle mt-0.5">Coperture scadute o prossime al termine</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('warranties')}
              className="text-xs font-medium ui-accent-text hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              Registro
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {expiringWarranties.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <p className="text-sm font-medium ui-ink">Tutte le garanzie sono ampie</p>
              <p className="text-xs ui-subtle mt-1">Nessun apparecchio in scadenza entro {db.settings.warningDaysAhead} giorni.</p>
            </div>
          ) : (
            <div className="divide-y ui-divider">
              {expiringWarranties.map(({ asset, info }) => (
                <div key={asset.id} className="px-6 py-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium ui-ink truncate">{asset.name}</p>
                    <p className="mt-0.5 text-xs ui-subtle truncate tabular-nums">
                      {asset.brand} {asset.model} · Termine {formatDateIT(info.expiryDate)}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-semibold whitespace-nowrap shrink-0 tabular-nums ${
                      info.status === 'scaduta' ? 'ui-danger' : 'ui-warn'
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
        <div className="lg:col-span-7 ui-surface border rounded-xl overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-6 py-4 border-b ui-border">
            <div>
              <h2 className="text-lg font-medium ui-ink">Inventari</h2>
              <p className="text-xs ui-subtle mt-0.5">Collezioni su misura con campi definiti dall’utente</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventories')}
              className="text-xs font-medium ui-accent-text hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              Gestisci
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 ui-divider">
            {db.collections.map((col, idx) => {
              const count = db.items.filter((i) => i.collectionId === col.id).reduce((s, i) => s + i.quantity, 0);
              return (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => onNavigate('inventories', { collectionId: col.id })}
                  className={`p-5 text-left ui-row-hover transition-colors flex flex-col justify-between gap-3 ${
                    idx % 2 === 1 ? 'sm:border-l ui-border' : ''
                  } ${idx >= 2 ? 'sm:border-t ui-border' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="p-2 rounded-lg ui-accent-soft shrink-0">
                        <CollectionIcon name={col.icon} className="w-4 h-4" />
                      </span>
                      <span className="text-sm font-semibold ui-ink truncate">{col.name}</span>
                    </div>
                    <span className="text-xs font-mono tabular-nums ui-subtle shrink-0">{count}</span>
                  </div>
                  <p className="text-xs ui-subtle line-clamp-2">{col.description || `${col.fields.length} campi personalizzati`}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 ui-surface border rounded-xl overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-6 py-4 border-b ui-border">
            <div>
              <h2 className="text-lg font-medium ui-ink">Documenti e manuali</h2>
              <p className="text-xs ui-subtle mt-0.5">Ultimi allegati caricati in archivio</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="text-xs font-medium ui-accent-text hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              Archivio
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {recentDocs.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <p className="text-sm ui-subtle">Nessun documento caricato</p>
            </div>
          ) : (
            <div className="divide-y ui-divider">
              {recentDocs.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => onNavigate('documents')}
                  className="w-full px-6 py-4 text-left ui-row-hover transition-colors flex items-center gap-3"
                >
                  <FileText className="w-4 h-4 ui-accent-text shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium ui-ink truncate">{doc.title}</p>
                    <p className="text-xs ui-subtle truncate">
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
