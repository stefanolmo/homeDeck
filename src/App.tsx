import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Car,
  FileText,
  Home,
  KeyRound,
  Layers,
  LogOut,
  Map as MapIcon,
  Menu,
  Moon,
  ReceiptText,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Sun,
  Users,
  X,
  Zap,
} from 'lucide-react';
import type { DimoraDatabase, StorageStats, UserPublic } from './types';
import { api, setUnauthorizedHandler } from './lib/api';
import { daysUntil, getTaskInfo } from './lib/format';
import { OverviewView, type NavSection } from './components/OverviewView';
import { FloorPlanView } from './components/FloorPlanView';
import { InventoriesView } from './components/InventoriesView';
import { WarrantiesView } from './components/WarrantiesView';
import { SystemsView } from './components/SystemsView';
import { VaultView } from './components/VaultView';
import { VehiclesView } from './components/VehiclesView';
import { ContractsView } from './components/ContractsView';
import { MaintenanceView } from './components/MaintenanceView';
import { MaintainersView } from './components/MaintainersView';
import { DocumentsView } from './components/DocumentsView';
import { SettingsView } from './components/SettingsView';
import { SettingsDockerView } from './components/SettingsDockerView';
import { AuthScreen } from './components/AuthScreen';
import { HomeDeckLogo } from './components/ui/HomeDeckLogo';
import { Modal } from './components/ui/Modal';

const NAV_ITEMS: Array<{ id: NavSection; label: string; Icon: typeof Home }> = [
  { id: 'overview', label: 'Panoramica', Icon: Home },
  { id: 'floorplan', label: 'Stanze e planimetrie', Icon: MapIcon },
  { id: 'inventories', label: 'Inventari', Icon: Layers },
  { id: 'warranties', label: 'Garanzie e apparati', Icon: ShieldCheck },
  { id: 'systems', label: 'Impianti', Icon: Zap },
  { id: 'vault', label: 'Accessi e dispositivi', Icon: KeyRound },
  { id: 'vehicles', label: 'Automobili', Icon: Car },
  { id: 'contracts', label: 'Contratti e utenze', Icon: ReceiptText },
  { id: 'maintenance', label: 'Manutenzioni', Icon: CalendarClock },
  { id: 'maintainers', label: 'Manutentori', Icon: Users },
  { id: 'documents', label: 'Documenti e manuali', Icon: FileText },
  { id: 'settings', label: 'Impostazioni', Icon: Settings },
  { id: 'docker', label: 'Docker e backup', Icon: Server },
];

const SECTION_META: Record<NavSection, { title: string; subtitle: string }> = {
  overview: { title: 'Panoramica', subtitle: 'Riepilogo generale, scadenze e accesso rapido.' },
  floorplan: { title: 'Stanze e planimetrie', subtitle: 'Mappa interattiva dei locali con segnaposto e schede collegate.' },
  inventories: { title: 'Inventari', subtitle: 'Gestisci collezioni e oggetti di casa con campi e immagini su misura.' },
  warranties: { title: 'Garanzie ed elettrodomestici', subtitle: 'Monitoraggio scadenze, seriali, fornitori e manuali di impianti e apparati.' },
  systems: { title: 'Impianti di casa', subtitle: 'Elettrico, idraulico, pavimento radiante e fotovoltaico: mappe tecniche, foto di cantiere ed emergenze.' },
  vault: { title: 'Accessi e dispositivi', subtitle: 'Cassaforte cifrata con Master Password per router, switch, Wi-Fi, inverter e pompa di calore collegati agli impianti.' },
  vehicles: { title: 'Automobili', subtitle: 'Dati auto, foto, proprietario, tagliandi, revisioni, assicurazione e storico interventi.' },
  contracts: { title: 'Contratti e utenze', subtitle: 'Luce, gas, acqua, internet, mutuo, tasse e assicurazione casa: costi, scadenze, preavvisi e storico pagamenti.' },
  maintenance: { title: 'Scheduler manutenzioni', subtitle: 'Scadenzario periodico con vista calendario e storico interventi.' },
  maintainers: { title: 'Rubrica manutentori', subtitle: 'Contatti diretti e note di intervento dei tecnici di fiducia.' },
  documents: { title: 'Archivio documenti e manuali', subtitle: 'Conservazione locale sicura di PDF, ricevute, certificati e planimetrie.' },
  settings: { title: 'Impostazioni', subtitle: 'Immagine di copertina della casa, profilo abitazione, notifiche e tema interfaccia.' },
  docker: { title: 'Docker e backup', subtitle: 'Archivio locale, esportazione dati e file per Ubuntu 26.04 e TrueNAS SCALE.' },
};

export default function App() {
  const [authState, setAuthState] = useState<'loading' | 'setup' | 'login' | 'authenticated'>('loading');
  const [currentUser, setCurrentUser] = useState<UserPublic | null>(null);
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [passwordResetEnabled, setPasswordResetEnabled] = useState(false);
  const [pendingResetToken, setPendingResetToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const url = new URL(window.location.href);
      const token = url.searchParams.get('resetToken');
      if (token && /^[a-f0-9]{64}$/i.test(token.trim())) {
        url.searchParams.delete('resetToken');
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
        return token.trim();
      }
    } catch {
      // ignore invalid URL
    }
    return null;
  });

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
  const [navPayload, setNavPayload] = useState<{
    collectionId?: string;
    roomId?: string;
    roomFilterId?: string;
    tab?: 'plan' | 'containers';
    containerId?: string;
    vehicleId?: string;
    systemId?: string;
    contractId?: string;
    vaultEntryId?: string;
  }>({});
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
      if (Array.isArray(data.users)) {
        setUsers(data.users);
      }
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Impossibile caricare i dati');
    } finally {
      setLoading(false);
    }
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      const status = await api.authStatus();
      setPasswordResetEnabled(Boolean(status.passwordResetEnabled));
      if (status.needsSetup) {
        setAuthState('setup');
        setCurrentUser(null);
        setLoading(false);
        return;
      }
      if (pendingResetToken) {
        setAuthState('login');
        setCurrentUser(null);
        setLoading(false);
        return;
      }
      if (!status.authenticated || !status.user) {
        setAuthState('login');
        setCurrentUser(null);
        setLoading(false);
        return;
      }
      setCurrentUser(status.user);
      setAuthState('authenticated');
      await refresh();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Impossibile contattare il server');
      setLoading(false);
    }
  }, [refresh, pendingResetToken]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setCurrentUser(null);
      setDb(null);
      setStorage(null);
      setAuthState('login');
      showToast('Sessione scaduta. Accedi di nuovo.', 'err');
    });
    checkAuth();
    return () => setUnauthorizedHandler(null);
  }, [checkAuth, showToast]);

  const handleAuthenticated = async (user: UserPublic) => {
    setCurrentUser(user);
    setAuthState('authenticated');
    setLoading(true);
    setSection('overview');
    await refresh();
  };

  const handleLogout = async () => {
    await api.authLogout();
    setCurrentUser(null);
    setDb(null);
    setStorage(null);
    setUsers([]);
    setAuthState('login');
    showToast('Disconnesso');
  };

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

  const handleNavigate = (
    next: NavSection,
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
  ) => {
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

  const overdueVehiclesCount = useMemo(() => {
    if (!db) return 0;
    let count = 0;
    for (const v of db.vehicles || []) {
      for (const dl of v.deadlines || []) {
        if (dl.dueDate && daysUntil(dl.dueDate) < 0) count += 1;
      }
    }
    return count;
  }, [db]);

  const urgentContractsCount = useMemo(() => {
    if (!db) return 0;
    let count = 0;
    for (const c of db.contracts || []) {
      if (c.status !== 'attivo') continue;
      if (c.nextDueDate && daysUntil(c.nextDueDate) < 0) {
        count += 1;
        continue;
      }
      if (c.renewalDate && c.noticeDays !== undefined) {
        const noticeLeft = daysUntil(c.renewalDate) - c.noticeDays;
        if (noticeLeft <= 0 && daysUntil(c.renewalDate) >= 0) {
          count += 1;
        }
      }
    }
    return count;
  }, [db]);

  const searchResults = useMemo(() => {
    if (!db || !globalQuery.trim()) return [];
    const q = globalQuery.trim().toLowerCase();
    const hits: Array<{
      id: string;
      group: string;
      title: string;
      subtitle: string;
      target: NavSection;
      payload?: {
        collectionId?: string;
        roomId?: string;
        tab?: 'plan' | 'containers';
        containerId?: string;
        vehicleId?: string;
        systemId?: string;
        contractId?: string;
      };
    }> = [];

    const roomMap = new Map(db.rooms.map((r) => [r.id, r.name]));
    const containerMap = new Map((db.storageContainers || []).map((c) => [c.id, c]));

    for (const r of db.rooms) {
      if (r.name.toLowerCase().includes(q) || r.type.toLowerCase().includes(q)) {
        hits.push({ id: r.id, group: 'Stanze', title: r.name, subtitle: `${r.type} · ${r.floor}`, target: 'floorplan', payload: { roomId: r.id, tab: 'plan' } });
      }
    }
    for (const c of db.storageContainers || []) {
      const rName = c.roomId ? roomMap.get(c.roomId) || '' : '';
      if (`${c.name} ${c.type} ${rName} ${c.notes || ''}`.toLowerCase().includes(q)) {
        hits.push({
          id: c.id,
          group: 'Contenitori',
          title: c.name,
          subtitle: [c.type, rName].filter(Boolean).join(' · '),
          target: 'floorplan',
          payload: { tab: 'containers', containerId: c.id },
        });
      }
    }
    const colMap = new Map(db.collections.map((c) => [c.id, c.name]));
    for (const i of db.items) {
      const rName = i.roomId ? roomMap.get(i.roomId) || '' : '';
      const cntName = i.storageContainerId ? containerMap.get(i.storageContainerId)?.name || '' : '';
      const match =
        i.name.toLowerCase().includes(q) ||
        cntName.toLowerCase().includes(q) ||
        (i.storagePosition || '').toLowerCase().includes(q) ||
        Object.values(i.fields).some((v) => String(v).toLowerCase().includes(q));
      if (match) {
        const location = [rName, cntName, i.storagePosition].filter(Boolean).join(' → ');
        hits.push({
          id: i.id,
          group: colMap.get(i.collectionId) || 'Inventario',
          title: i.name,
          subtitle: location || `Quantità ${i.quantity}`,
          target: 'inventories',
          payload: { collectionId: i.collectionId },
        });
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
    for (const v of db.vehicles || []) {
      const hay = `${v.name} ${v.brand} ${v.model} ${v.plate} ${v.ownerName || ''} ${v.vin || ''}`.toLowerCase();
      if (hay.includes(q)) {
        hits.push({
          id: v.id,
          group: 'Automobili',
          title: v.name,
          subtitle: [v.plate, v.brand, v.ownerName].filter(Boolean).join(' · '),
          target: 'vehicles',
          payload: { vehicleId: v.id },
        });
      }
      for (const dl of v.deadlines || []) {
        if (`${dl.title} ${dl.category} ${dl.provider || ''} ${dl.policyNumber || ''}`.toLowerCase().includes(q)) {
          hits.push({
            id: `${v.id}-${dl.id}`,
            group: 'Automobili',
            title: `${v.name} — ${dl.title}`,
            subtitle: [v.plate, dl.category, dl.dueDate || ''].filter(Boolean).join(' · '),
            target: 'vehicles',
            payload: { vehicleId: v.id },
          });
        }
      }
    }
    for (const sys of db.systems || []) {
      const specsText = Object.entries(sys.keySpecs || {}).map(([k, v]) => `${k} ${v}`).join(' ');
      if (`${sys.name} ${sys.type} ${sys.summary || ''} ${sys.emergencyInfo || ''} ${specsText}`.toLowerCase().includes(q)) {
        hits.push({
          id: sys.id,
          group: 'Impianti',
          title: sys.name,
          subtitle: sys.type,
          target: 'systems',
          payload: { systemId: sys.id },
        });
      }
      for (const row of sys.mapRows || []) {
        if (`${row.code || ''} ${row.label} ${row.zone || ''} ${row.spec || ''}`.toLowerCase().includes(q)) {
          hits.push({
            id: `${sys.id}-${row.id}`,
            group: sys.type,
            title: `${row.code ? `${row.code} · ` : ''}${row.label}`,
            subtitle: [sys.name, row.spec || row.zone || ''].filter(Boolean).join(' · '),
            target: 'systems',
            payload: { systemId: sys.id },
          });
        }
      }
    }
    for (const c of db.contracts || []) {
      const hay = `${c.name} ${c.provider} ${c.category} ${c.planName || ''} ${c.contractCode || ''} ${c.meterCode || ''} ${c.ownerName || ''}`.toLowerCase();
      if (hay.includes(q)) {
        hits.push({
          id: c.id,
          group: 'Contratti',
          title: c.name,
          subtitle: [c.provider, c.category, c.contractCode || c.meterCode || ''].filter(Boolean).join(' · '),
          target: 'contracts',
          payload: { contractId: c.id },
        });
      }
    }
    for (const d of db.documents) {
      if (`${d.title} ${d.originalName} ${d.category}`.toLowerCase().includes(q)) {
        hits.push({ id: d.id, group: 'Documenti', title: d.title, subtitle: d.category, target: 'documents' });
      }
    }
    return hits.slice(0, 18);
  }, [db, globalQuery]);

  if (authState === 'setup' || authState === 'login') {
    return (
      <AuthScreen
        mode={authState}
        theme={theme}
        passwordResetEnabled={passwordResetEnabled}
        initialResetToken={pendingResetToken}
        onResetTokenConsumed={() => setPendingResetToken(null)}
        onBackupRestored={(hasUsers) => {
          if (hasUsers) {
            setAuthState('login');
          }
          void checkAuth();
        }}
        onToggleTheme={toggleTheme}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  if (loading || authState === 'loading') {
    return (
      <div className="min-h-screen ui-canvas flex items-center justify-center p-6">
        <div className="text-center space-y-2 flex flex-col items-center">
          <HomeDeckLogo className="w-10 h-10 mb-1" />
          <p className="text-2xl font-medium ui-ink font-[var(--font-display)]">Home Deck</p>
          <p className="text-sm ui-subtle">Caricamento archivio domestico...</p>
        </div>
      </div>
    );
  }

  if (loadError || !db || !storage || !currentUser) {
    return (
      <div className="min-h-screen ui-canvas flex items-center justify-center p-6">
        <div className="max-w-md w-full ui-surface border rounded-xl p-6 text-center space-y-3">
          <h1 className="text-xl font-medium ui-ink">Impossibile avviare Home Deck</h1>
          <p className="text-sm ui-subtle">{loadError || 'Errore di comunicazione con il server locale.'}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setLoadError(null);
              checkAuth();
            }}
            className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg"
          >
            Riprova
          </button>
        </div>
      </div>
    );
  }

  const visibleNavItems = NAV_ITEMS.filter(
    (item) => (item.id !== 'docker' && item.id !== 'vault') || currentUser.role === 'admin',
  );

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="h-16 px-6 flex items-center justify-between border-b ui-border shrink-0">
        <button
          type="button"
          onClick={() => handleNavigate('overview')}
          className="inline-flex items-center gap-2.5 text-xl font-semibold tracking-tight ui-ink font-[var(--font-display)] whitespace-nowrap"
        >
          <HomeDeckLogo className="w-7 h-7 shrink-0" />
          <span>Home Deck</span>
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
        {visibleNavItems.map(({ id, label, Icon }) => {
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
              {id === 'vehicles' && overdueVehiclesCount > 0 && (
                <span className="text-xs font-mono tabular-nums ui-danger font-semibold shrink-0">
                  {overdueVehiclesCount}
                </span>
              )}
              {id === 'contracts' && urgentContractsCount > 0 && (
                <span className="text-xs font-mono tabular-nums ui-danger font-semibold shrink-0">
                  {urgentContractsCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-4 py-4 border-t ui-border space-y-3 shrink-0">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-full ui-accent-soft flex items-center justify-center text-xs font-semibold shrink-0">
              {((currentUser.name?.trim().slice(0, 1) || '') + (currentUser.lastName?.trim().slice(0, 1) || '')).toUpperCase() || '?'}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold ui-ink truncate">
                {[currentUser.name, currentUser.lastName].filter(Boolean).join(' ')}
              </p>
              <p className="text-[11px] ui-subtle truncate">
                {currentUser.role === 'admin' ? 'Amministratore' : 'Membro'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Esci"
            title="Esci"
            className="p-1.5 ui-subtle hover:text-[var(--status-danger)] hover:bg-red-500/15 rounded-md transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>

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
        <header className="h-16 ui-surface border-b ui-border sticky top-0 z-30 px-4 sm:px-6 lg:px-8 2xl:px-10 flex items-center justify-between gap-4">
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

        <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 2xl:px-10 py-6 sm:py-8">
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
              initialTab={navPayload.tab}
              initialContainerId={navPayload.containerId}
              onNavigateToInventory={(collectionId, roomId) =>
                handleNavigate('inventories', { collectionId, roomFilterId: roomId })
              }
              onRefresh={refresh}
              onToast={showToast}
            />
          )}
          {section === 'inventories' && (
            <InventoriesView
              db={db}
              initialCollectionId={navPayload.collectionId}
              initialRoomFilter={navPayload.roomFilterId}
              onOpenContainer={(containerId) => handleNavigate('floorplan', { tab: 'containers', containerId })}
              onRefresh={refresh}
              onToast={showToast}
            />
          )}
          {section === 'warranties' && (
            <WarrantiesView db={db} onRefresh={refresh} onToast={showToast} />
          )}
          {section === 'systems' && (
            <SystemsView
              db={db}
              isAdmin={currentUser.role === 'admin'}
              initialSystemId={navPayload.systemId}
              onNavigateSection={(target) => handleNavigate(target)}
              onOpenVault={(systemId, entryId) =>
                handleNavigate('vault', { systemId, vaultEntryId: entryId })
              }
              onOpenMaintenance={(systemId) => handleNavigate('maintenance', { systemId })}
              onRefresh={refresh}
              onToast={showToast}
            />
          )}
          {section === 'vault' && currentUser.role === 'admin' && (
            <VaultView
              db={db}
              initialSystemId={navPayload.systemId}
              initialEntryId={navPayload.vaultEntryId}
              onOpenSystem={(systemId) => handleNavigate('systems', { systemId })}
              onToast={showToast}
            />
          )}
          {section === 'vehicles' && (
            <VehiclesView
              db={db}
              users={users}
              initialVehicleId={navPayload.vehicleId}
              onRefresh={refresh}
              onToast={showToast}
            />
          )}
          {section === 'contracts' && (
            <ContractsView
              db={db}
              users={users}
              initialContractId={navPayload.contractId}
              onNavigateSection={(target) => handleNavigate(target)}
              onRefresh={refresh}
              onToast={showToast}
            />
          )}
          {section === 'maintenance' && (
            <MaintenanceView
              db={db}
              initialSystemId={navPayload.systemId}
              onOpenSystem={(systemId) => handleNavigate('systems', { systemId })}
              onRefresh={refresh}
              onToast={showToast}
            />
          )}
          {section === 'maintainers' && (
            <MaintainersView db={db} onRefresh={refresh} onToast={showToast} />
          )}
          {section === 'documents' && (
            <DocumentsView db={db} onRefresh={refresh} onToast={showToast} />
          )}
          {section === 'settings' && (
            <SettingsView
              db={db}
              users={users}
              currentUser={currentUser}
              theme={theme}
              onToggleTheme={toggleTheme}
              onUserUpdated={(updated) => setCurrentUser(updated)}
              onRefresh={refresh}
              onToast={showToast}
            />
          )}
          {section === 'docker' && currentUser.role === 'admin' && (
            <SettingsDockerView
              storage={storage}
              onRefresh={refresh}
              onReloginRequired={() => {
                setCurrentUser(null);
                setDb(null);
                setStorage(null);
                setUsers([]);
                setAuthState('login');
              }}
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
