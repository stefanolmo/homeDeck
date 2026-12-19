import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  FileText,
  Home,
  Layers,
  Map as MapIcon,
  Menu,
  Moon,
  Search,
  Server,
  ShieldCheck,
  Sun,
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

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
      return 'dark';
    }
    return 'light';
  });

  const [section, setSection] = useState<NavSection>('overview');
  const [navPayload, setNavPayload] = useState<{ collectionId?: string; roomId?: string }>({});
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [searchOpen, setSearchOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');

  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'err' } | null>(null);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', next === 'dark');
      try {
        localStorage.setItem('home-deck-theme', next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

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
      <div className="min-h-screen ui-canvas flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <p className="text-2xl font-medium ui-ink font-[var(--font-display)]">Home Deck</p>
          <p className="text-sm ui-subtle">Caricamento archivio domestico...</p>
        </div>
      </div>
    );
  }

  if (loadError || !db || !storage) {
    return (
      <div className="min-h-screen ui-canvas flex items-center justify-center p-6">
        <div className="max-w-md w-full ui-surface border rounded-xl p-6 text-center space-y-3">
          <h1 className="text-xl font-medium ui-ink">Impossibile avviare Home Deck</h1>
          <p className="text-sm ui-subtle">{loadError || 'Errore di comunicazione con il server locale.'}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              refresh();
            }}
            className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg"
          >
            Riprova
          </button>
        </div>
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="h-16 px-6 flex items-center justify-between border-b ui-border shrink-0">
        <button
          type="button"
          onClick={() => handleNavigate('overview')}
          className="text-xl font-semibold tracking-tight ui-ink font-[var(--font-display)] whitespace-nowrap"
        >
          Home Deck
        </button>
        <button
          type="button"
          aria-label="Chiudi menu"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1 ui-subtle hover:ui-ink"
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
              className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 text-sm rounded-lg transition-colors text-left whitespace-nowrap ${
                active
                  ? 'ui-accent-soft font-semibold'
                  : 'ui-muted hover:ui-ink ui-row-hover font-medium'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{label}</span>
              </span>
              {id === 'maintenance' && overdueCount > 0 && (
                <span className="text-xs font-mono tabular-nums ui-danger font-semibold shrink-0">
                  {overdueCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-4 py-4 border-t ui-border space-y-3 shrink-0">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Passa al tema chiaro' : 'Passa al tema scuro'}
          className="w-full px-3 py-2 text-xs font-medium ui-muted hover:ui-ink ui-surface-muted border ui-border rounded-lg flex items-center justify-between transition-colors whitespace-nowrap"
        >
          <span className="inline-flex items-center gap-2">
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {theme === 'dark' ? 'Tema chiaro' : 'Tema scuro'}
          </span>
          <span className="ui-subtle">{theme === 'dark' ? 'Chiaro' : 'Scuro'}</span>
        </button>

        <div className="px-1 text-xs ui-subtle">
          <p className="font-medium ui-ink truncate">{db.settings.houseName}</p>
          <p className="mt-0.5 tabular-nums truncate">
            {db.rooms.length} stanze · {db.documents.length} documenti
          </p>
        </div>
      </div>
    </div>
  );

  const meta = SECTION_META[section];

  return (
    <div className="min-h-screen ui-canvas flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[256px] shrink-0 ui-surface border-r ui-border sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-[#151311]/50 backdrop-blur-[2px] flex"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <aside className="w-[272px] max-w-[85vw] h-full ui-surface border-r ui-border shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 ui-surface border-b ui-border sticky top-0 z-30 px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Apri menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 ui-muted hover:ui-ink ui-row-hover rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <p className="text-sm font-semibold ui-ink truncate">{meta.title}</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="px-3 py-1.5 text-xs ui-muted ui-surface-muted border ui-border hover:ui-ink rounded-lg inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Cerca in casa...</span>
              <span className="hidden md:inline font-mono text-[10px] ui-subtle">Ctrl+K</span>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Attiva tema chiaro' : 'Attiva tema scuro'}
              title={theme === 'dark' ? 'Attiva tema chiaro' : 'Attiva tema scuro'}
              className="p-2 ui-muted hover:ui-ink ui-surface-muted border ui-border rounded-lg transition-colors shrink-0"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-8 py-6 sm:py-8">
          {section !== 'overview' && (
            <div className="mb-6">
              <h1 className="text-2xl sm:text-3xl font-medium ui-ink">{meta.title}</h1>
              <p className="mt-1 text-sm ui-subtle">{meta.subtitle}</p>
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
              theme={theme}
              onToggleTheme={toggleTheme}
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
            <Search className="w-4 h-4 ui-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              autoFocus
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="es. Caldaia, PLA, Miles Davis, Viessmann..."
              className="w-full pl-9 pr-3 py-2.5 text-sm border ui-border rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30"
            />
          </div>

          {!globalQuery.trim() ? (
            <p className="text-xs ui-subtle py-4 text-center">
              Digita almeno una parola chiave per cercare in tutto il registro domestico.
            </p>
          ) : searchResults.length === 0 ? (
            <p className="text-xs ui-subtle py-4 text-center">
              Nessun risultato per “{globalQuery}”.
            </p>
          ) : (
            <div className="divide-y ui-divider max-h-80 overflow-y-auto border ui-border rounded-lg">
              {searchResults.map((hit) => (
                <button
                  key={`${hit.group}-${hit.id}`}
                  type="button"
                  onClick={() => handleNavigate(hit.target, hit.payload)}
                  className="w-full px-4 py-2.5 text-left ui-row-hover flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium ui-ink truncate">{hit.title}</p>
                    <p className="text-xs ui-subtle truncate">{hit.subtitle}</p>
                  </div>
                  <span className="text-xs ui-accent-text shrink-0">{hit.group}</span>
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
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg text-sm font-medium shadow-lg border ${
            toast.tone === 'err'
              ? 'bg-[#9E2A2B] text-white border-[#7F1D1D]'
              : 'bg-[#1F1B16] dark:bg-[#F3EFE9] text-[#FAF6F0] dark:text-[#1F1B16] border-[#352F29] dark:border-[#DDD6CA]'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
