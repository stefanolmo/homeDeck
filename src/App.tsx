import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  FileText,
  Home,
  Layers,
  Map as MapIcon,
  Menu,
  Search,
  Server,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type { DimoraDatabase, StorageStats } from './types';
import { api } from './lib/api';
import { getTaskInfo } from './lib/format';
import { OverviewView, type NavSection } from './components/OverviewView';
import { FloorPlanView } from './components/FloorPlanView';
import { InventoriesView } from './components/InventoriesView';
import { WarrantiesView } from './components/WarrantiesView';
import { MaintenanceView } from './components/MaintenanceView';
import { MaintainersView } from './components/MaintainersView';
import { DocumentsView } from './components/DocumentsView';
import { SettingsDockerView } from './components/SettingsDockerView';
import { Modal } from './components/ui/Modal';

const NAV_ITEMS: Array<{ id: NavSection; label: string; Icon: typeof Home }> = [
  { id: 'overview', label: 'Panoramica', Icon: Home },
  { id: 'floorplan', label: 'Stanze e planimetrie', Icon: MapIcon },
  { id: 'inventories', label: 'Inventari', Icon: Layers },
  { id: 'warranties', label: 'Garanzie e apparati', Icon: ShieldCheck },
  { id: 'maintenance', label: 'Manutenzioni', Icon: CalendarClock },
  { id: 'maintainers', label: 'Manutentori', Icon: Users },
  { id: 'documents', label: 'Documenti e manuali', Icon: FileText },
  { id: 'settings', label: 'Docker e backup', Icon: Server },
];

const SECTION_META: Record<NavSection, { title: string; subtitle: string }> = {
  overview: { title: 'Panoramica', subtitle: 'Riepilogo generale, scadenze e accesso rapido.' },
  floorplan: { title: 'Stanze e planimetrie', subtitle: 'Mappa interattiva dei locali con segnaposto e schede collegate.' },
  inventories: { title: 'Inventari personalizzabili', subtitle: 'Crea collezioni su misura per oggetti, filamenti 3D, musica, libri e altro.' },
  warranties: { title: 'Garanzie ed elettrodomestici', subtitle: 'Monitoraggio scadenze, seriali, fornitori e manuali di impianti e apparati.' },
  maintenance: { title: 'Scheduler manutenzioni', subtitle: 'Scadenzario periodico con vista calendario e storico interventi.' },
  maintainers: { title: 'Rubrica manutentori', subtitle: 'Contatti diretti e note di intervento dei tecnici di fiducia.' },
  documents: { title: 'Archivio documenti e manuali', subtitle: 'Conservazione locale sicura di PDF, ricevute, certificati e planimetrie.' },
  settings: { title: 'Docker e backup', subtitle: 'Impostazioni abitazione, esportazione dati e file per Ubuntu 26.04 e TrueNAS SCALE.' },
};

export default function App() {
  const [db, setDb] = useState<DimoraDatabase | null>(null);
  const [storage, setStorage] = useState<StorageStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [section, setSection] = useState<NavSection>('overview');
  const [navPayload, setNavPayload] = useState<{ collectionId?: string; roomId?: string }>({});
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [searchOpen, setSearchOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');

  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'err' } | null>(null);

  const showToast = useCallback((msg: string, tone: 'ok' | 'err' = 'ok') => {
    setToast({ msg, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 3200);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await api.bootstrap();
      setDb(data.db);
      setStorage(data.storage);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Impossibile caricare i dati');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Keyboard shortcut Ctrl/Cmd + K for global search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleNavigate = (next: NavSection, payload?: { collectionId?: string; roomId?: string }) => {
    setSection(next);
    setNavPayload(payload || {});
    setMobileMenuOpen(false);
    setSearchOpen(false);
  };

  const handleQuickCompleteTask = async (taskId: string) => {
    try {
      await api.completeTask(taskId, {});
      await refresh();
      showToast('Manutenzione segnata come eseguita e riprogrammata');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Errore registrazione', 'err');
    }
  };

  const overdueCount = useMemo(() => {
    if (!db) return 0;
    return db.maintenanceTasks.filter((t) => getTaskInfo(t, 30).status === 'scaduta').length;
  }, [db]);

  const searchResults = useMemo(() => {
    if (!db || !globalQuery.trim()) return [];
    const q = globalQuery.trim().toLowerCase();
    const hits: Array<{ id: string; group: string; title: string; subtitle: string; target: NavSection; payload?: { collectionId?: string; roomId?: string } }> = [];

    for (const r of db.rooms) {
      if (r.name.toLowerCase().includes(q) || r.type.toLowerCase().includes(q)) {
        hits.push({ id: r.id, group: 'Stanze', title: r.name, subtitle: `${r.type} · ${r.floor}`, target: 'floorplan', payload: { roomId: r.id } });
      }
    }
    const colMap = new Map(db.collections.map((c) => [c.id, c.name]));
    for (const i of db.items) {
      const match = i.name.toLowerCase().includes(q) || Object.values(i.fields).some((v) => String(v).toLowerCase().includes(q));
      if (match) {
        hits.push({ id: i.id, group: colMap.get(i.collectionId) || 'Inventario', title: i.name, subtitle: `Quantità ${i.quantity}`, target: 'inventories', payload: { collectionId: i.collectionId } });
      }
    }
    for (const a of db.assets) {
      if (`${a.name} ${a.brand} ${a.model} ${a.serialNumber || ''}`.toLowerCase().includes(q)) {
        hits.push({ id: a.id, group: 'Garanzie', title: a.name, subtitle: `${a.brand} ${a.model}`, target: 'warranties' });
      }
    }
    for (const t of db.maintenanceTasks) {
      if (t.title.toLowerCase().includes(q)) {
        hits.push({ id: t.id, group: 'Manutenzioni', title: t.title, subtitle: `Scadenza ${t.nextDueDate}`, target: 'maintenance' });
      }
    }
    for (const m of db.maintainers) {
      if (`${m.companyName} ${m.specialty} ${m.contactName || ''}`.toLowerCase().includes(q)) {
        hits.push({ id: m.id, group: 'Manutentori', title: m.companyName, subtitle: m.specialty, target: 'maintainers' });
      }
    }
    for (const d of db.documents) {
      if (`${d.title} ${d.originalName} ${d.category}`.toLowerCase().includes(q)) {
        hits.push({ id: d.id, group: 'Documenti', title: d.title, subtitle: d.category, target: 'documents' });
      }
    }
    return hits.slice(0, 18);
  }, [db, globalQuery]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <p className="text-lg font-semibold text-[#0F172A] font-[var(--font-display)]">Dimora</p>
          <p className="text-sm text-[#64748B]">Caricamento archivio domestico...</p>
        </div>
      </div>
    );
  }

  if (loadError || !db || !storage) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[#E2E6EC] rounded-lg p-6 text-center space-y-3">
          <h1 className="text-lg font-semibold text-[#0F172A]">Impossibile avviare Dimora</h1>
          <p className="text-sm text-[#64748B]">{loadError || 'Errore di comunicazione con il server locale.'}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              refresh();
            }}
            className="px-4 py-2 text-sm font-medium text-white bg-[#1E4D6B] hover:bg-[#163B52] rounded-md"
          >
            Riprova
          </button>
        </div>
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="h-16 px-6 flex items-center justify-between border-b border-[#E2E6EC] shrink-0">
        <button
          type="button"
          onClick={() => handleNavigate('overview')}
          className="text-lg font-bold tracking-tight text-[#0F172A] font-[var(--font-display)] whitespace-nowrap"
        >
          Dimora
        </button>
        <button
          type="button"
          aria-label="Chiudi menu"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1 text-[#64748B] hover:text-[#0F172A]"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {NAV_ITEMS.map(({ id, label, Icon }) => {
          const active = section === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleNavigate(id)}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 text-sm rounded-md transition-colors text-left whitespace-nowrap ${
                active
                  ? 'bg-[#ECF3F7] text-[#1E4D6B] font-semibold'
                  : 'text-[#475569] hover:text-[#0F172A] hover:bg-slate-100/80 font-medium'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{label}</span>
              </span>
              {id === 'maintenance' && overdueCount > 0 && (
                <span className="text-xs font-mono tabular-nums text-[#B91C1C] font-semibold shrink-0">
                  {overdueCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-5 py-4 border-t border-[#E2E6EC] text-xs text-[#64748B] shrink-0">
        <p className="font-medium text-[#334155] truncate">{db.settings.houseName}</p>
        <p className="mt-0.5 tabular-nums truncate">
          {db.rooms.length} stanze · {db.documents.length} documenti
        </p>
      </div>
    </div>
  );

  const meta = SECTION_META[section];

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#0F172A] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[252px] shrink-0 bg-white border-r border-[#E2E6EC] sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-slate-900/40 flex"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <aside className="w-[268px] max-w-[85vw] h-full bg-white border-r border-[#E2E6EC] shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-[#E2E6EC] sticky top-0 z-30 px-4 sm:px-8 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Apri menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-[#475569] hover:text-[#0F172A] hover:bg-slate-100 rounded-md"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#0F172A] truncate">{meta.title}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="px-3 py-1.5 text-xs text-[#64748B] bg-[#F6F7F9] hover:bg-slate-200/70 border border-[#E2E6EC] rounded-md inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Cerca in casa...</span>
            <span className="hidden md:inline font-mono text-[10px] text-[#64748B]">Ctrl+K</span>
          </button>
        </header>

        <main className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-8 py-6 sm:py-8">
          {section !== 'overview' && (
            <div className="mb-6">
              <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">{meta.title}</h1>
              <p className="mt-1 text-sm text-[#64748B]">{meta.subtitle}</p>
            </div>
          )}

          {section === 'overview' && (
            <OverviewView
              db={db}
              onNavigate={handleNavigate}
              onCompleteTask={handleQuickCompleteTask}
            />
          )}
          {section === 'floorplan' && (
            <FloorPlanView
              db={db}
              initialRoomId={navPayload.roomId}
              onRefresh={refresh}
              onToast={showToast}
            />
          )}
          {section === 'inventories' && (
            <InventoriesView
              db={db}
              initialCollectionId={navPayload.collectionId}
              onRefresh={refresh}
              onToast={showToast}
            />
          )}
          {section === 'warranties' && (
            <WarrantiesView db={db} onRefresh={refresh} onToast={showToast} />
          )}
          {section === 'maintenance' && (
            <MaintenanceView db={db} onRefresh={refresh} onToast={showToast} />
          )}
          {section === 'maintainers' && (
            <MaintainersView db={db} onRefresh={refresh} onToast={showToast} />
          )}
          {section === 'documents' && (
            <DocumentsView db={db} onRefresh={refresh} onToast={showToast} />
          )}
          {section === 'settings' && (
            <SettingsDockerView
              db={db}
              storage={storage}
              onRefresh={refresh}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {/* Global Search Modal */}
      <Modal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        title="Ricerca rapida"
        subtitle="Cerca tra stanze, inventari, garanzie, manutenzioni, tecnici e documenti."
        width="md"
      >
        <div className="space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              autoFocus
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="es. Caldaia, PLA, Miles Davis, Viessmann..."
              className="w-full pl-9 pr-3 py-2.5 text-sm border border-[#E2E6EC] rounded-md focus:outline-none focus:border-[#1E4D6B]"
            />
          </div>

          {!globalQuery.trim() ? (
            <p className="text-xs text-[#64748B] py-4 text-center">
              Digita almeno una parola chiave per cercare in tutto il registro domestico.
            </p>
          ) : searchResults.length === 0 ? (
            <p className="text-xs text-[#64748B] py-4 text-center">
              Nessun risultato per “{globalQuery}”.
            </p>
          ) : (
            <div className="divide-y divide-[#E2E6EC] max-h-80 overflow-y-auto border border-[#E2E6EC] rounded-md">
              {searchResults.map((hit) => (
                <button
                  key={`${hit.group}-${hit.id}`}
                  type="button"
                  onClick={() => handleNavigate(hit.target, hit.payload)}
                  className="w-full px-4 py-2.5 text-left hover:bg-slate-50 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#0F172A] truncate">{hit.title}</p>
                    <p className="text-xs text-[#64748B] truncate">{hit.subtitle}</p>
                  </div>
                  <span className="text-xs text-[#1E4D6B] shrink-0">{hit.group}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </Modal>

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-md text-sm font-medium shadow-lg border ${
            toast.tone === 'err'
              ? 'bg-[#B91C1C] text-white border-[#991B1B]'
              : 'bg-[#0F172A] text-white border-slate-800'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
