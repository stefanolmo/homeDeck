import { useRef, useState } from 'react';
import { Archive, Check, Copy, Download, HardDrive, Loader2, Upload } from 'lucide-react';
import type { DimoraDatabase, StorageStats } from '../types';
import { api } from '../lib/api';
import { formatBytes } from '../lib/format';
import { Modal } from './ui/Modal';

interface SettingsDockerViewProps {
  storage: StorageStats;
  onRefresh: () => Promise<void>;
  onReloginRequired?: () => void;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

const UBUNTU_COMPOSE = `services:
  home-deck:
    build:
      context: .
      dockerfile: Dockerfile
    container_name: home-deck
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      NODE_ENV: production
      PORT: "3000"
      DATA_DIR: /data
      TZ: Europe/Rome
    volumes:
      - ./data:/data`;

const TRUENAS_COMPOSE = `services:
  home-deck:
    image: home-deck:latest
    container_name: home-deck
    restart: unless-stopped
    user: "1000:1000"
    ports:
      - "3080:3000"
    environment:
      NODE_ENV: production
      PORT: "3000"
      DATA_DIR: /data
      TZ: Europe/Rome
    volumes:
      - /mnt/pool/apps/home-deck/data:/data`;

export function SettingsDockerView({
  storage,
  onRefresh,
  onReloginRequired,
  onToast,
}: SettingsDockerViewProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [dockerTab, setDockerTab] = useState<'ubuntu' | 'truenas'>('ubuntu');
  const [exportingFull, setExportingFull] = useState(false);
  const [pendingRestoreFile, setPendingRestoreFile] = useState<File | null>(null);
  const [restoringFull, setRestoringFull] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const importFullRef = useRef<HTMLInputElement>(null);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
      onToast('Configurazione copiata');
    } catch {
      onToast('Copia non disponibile nel browser', 'err');
    }
  };

  const handleImportFile = async (file?: File) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as DimoraDatabase;
      await api.importBackup(parsed);
      await onRefresh();
      onToast('Backup JSON ripristinato correttamente');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'File di backup non valido', 'err');
    }
  };

  const handleExportFull = async () => {
    setExportingFull(true);
    try {
      await api.exportFullBackup();
      onToast('Backup completo (.tar.gz) scaricato');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore creazione backup completo', 'err');
    } finally {
      setExportingFull(false);
    }
  };

  const handleConfirmRestoreFull = async () => {
    if (!pendingRestoreFile) return;
    setRestoringFull(true);
    try {
      const res = await api.importFullBackup(pendingRestoreFile);
      setPendingRestoreFile(null);
      if (res.reloginRequired) {
        onToast('Backup completo ripristinato. Accedi con uno degli account ripristinati.');
        onReloginRequired?.();
        return;
      }
      await onRefresh();
      onToast(`Backup completo ripristinato (${res.restoredUploads} file allegati)`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ripristino backup completo non riuscito', 'err');
    } finally {
      setRestoringFull(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Storage & Backup */}
      <section className="ui-surface border rounded-xl p-6 space-y-5">
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <HardDrive className="w-5 h-5 ui-accent-text mt-0.5 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-lg font-medium ui-ink">Archivio e backup</h2>
              <p className="text-xs ui-subtle mt-0.5 leading-relaxed">
                Il <strong>backup completo (.tar.gz)</strong> include tutto: database, foto, planimetrie, PDF/manuali, account utente, impostazioni email e la <strong>cassaforte accessi cifrata</strong> (escluse le sessioni temporanee). Puoi ripristinarlo anche su un’installazione pulita direttamente dalla prima schermata di configurazione.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={exportingFull}
              onClick={handleExportFull}
              className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
            >
              {exportingFull ? <Loader2 className="w-4 h-4 animate-spin" /> : <Archive className="w-4 h-4" />}
              {exportingFull ? 'Preparazione archivio...' : 'Backup completo (.tar.gz)'}
            </button>
            <input
              ref={importFullRef}
              type="file"
              accept=".tar.gz,.tgz,application/gzip,application/x-gzip"
              className="hidden"
              onChange={(e) => {
                const picked = e.target.files?.[0];
                if (picked) setPendingRestoreFile(picked);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => importFullRef.current?.click()}
              className="px-4 py-2 text-sm font-medium ui-ink ui-surface-muted border ui-border hover:opacity-90 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              Ripristina completo
            </button>

            <span className="hidden sm:inline-block h-5 w-px bg-[var(--border)] mx-1" aria-hidden="true" />

            <button
              type="button"
              onClick={async () => {
                try {
                  await api.exportBackup();
                  onToast('Backup JSON esportato');
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Errore esportazione backup', 'err');
                }
              }}
              className="px-3.5 py-2 text-xs font-medium ui-muted hover:ui-ink ui-surface-muted border ui-border rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Solo JSON
            </button>
            <input
              ref={importRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                handleImportFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="px-3.5 py-2 text-xs font-medium ui-muted hover:ui-ink ui-surface-muted border ui-border rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Importa JSON
            </button>
          </div>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x ui-divider text-sm border-t ui-border pt-4">
          <div className="py-2 sm:pr-5">
            <dt className="text-xs ui-subtle">Database JSON</dt>
            <dd className="mt-1 font-mono tabular-nums ui-ink">{formatBytes(storage.dbSizeBytes)}</dd>
          </div>
          <div className="py-2 sm:px-5">
            <dt className="text-xs ui-subtle">File caricati (PDF/Img)</dt>
            <dd className="mt-1 font-mono tabular-nums ui-ink">
              {storage.uploadsCount} · {formatBytes(storage.uploadsSizeBytes)}
            </dd>
          </div>
          <div className="py-2 sm:px-5">
            <dt className="text-xs ui-subtle">Cassaforte accessi</dt>
            <dd className="mt-1 font-mono tabular-nums ui-ink">
              {storage.vaultExists ? formatBytes(storage.vaultSizeBytes || 0) : 'Non attiva'}
            </dd>
          </div>
          <div className="py-2 sm:pl-5 min-w-0">
            <dt className="text-xs ui-subtle">Percorso volume</dt>
            <dd className="mt-1 font-mono text-xs ui-muted truncate" title={storage.dataDir}>
              {storage.dataDir}
            </dd>
          </div>
        </dl>
      </section>

      <Modal
        open={Boolean(pendingRestoreFile)}
        onClose={() => {
          if (!restoringFull) setPendingRestoreFile(null);
        }}
        title="Ripristina backup completo"
        subtitle={
          pendingRestoreFile
            ? `Archivio selezionato: ${pendingRestoreFile.name} (${formatBytes(pendingRestoreFile.size)})`
            : undefined
        }
        width="md"
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-sm ui-danger leading-relaxed">
            Attenzione: questa operazione sostituirà <strong>tutti</strong> i dati attuali, le immagini, i PDF/documenti e (se inclusi nell’archivio) gli account utente, le impostazioni email e la cassaforte cifrata. Le sessioni attive verranno disconnesse.
          </div>
          <p className="text-xs ui-subtle leading-relaxed">
            Consiglio: prima di procedere, scarica un backup completo della configurazione attuale nel caso ti servisse tornare indietro.
          </p>
          <div className="flex justify-end gap-2 pt-2 border-t ui-border">
            <button
              type="button"
              disabled={restoringFull}
              onClick={() => setPendingRestoreFile(null)}
              className="px-4 py-2 text-sm font-medium ui-muted ui-row-hover rounded-md"
            >
              Annulla
            </button>
            <button
              type="button"
              disabled={restoringFull}
              onClick={handleConfirmRestoreFull}
              className="px-4 py-2 text-sm font-medium bg-[#9E2A2B] hover:bg-[#822223] text-white rounded-md disabled:opacity-60 inline-flex items-center gap-1.5"
            >
              {restoringFull && <Loader2 className="w-4 h-4 animate-spin" />}
              {restoringFull ? 'Ripristino in corso...' : 'Sovrascrivi e ripristina'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Docker Deployment Guide */}
      <section className="ui-surface border rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b ui-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-medium ui-ink">Deploy container Docker</h2>
            <p className="text-xs ui-subtle mt-0.5">
              I file <span className="font-mono">Dockerfile</span>, <span className="font-mono">docker-compose.yml</span> e <span className="font-mono">truenas-scale-compose.yaml</span> sono già inclusi nel progetto.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 ui-surface-muted border rounded-lg self-start">
            <button
              type="button"
              onClick={() => setDockerTab('ubuntu')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                dockerTab === 'ubuntu' ? 'bg-[var(--surface)] ui-ink shadow-sm border ui-border' : 'ui-muted'
              }`}
            >
              Ubuntu 26.04 (test)
            </button>
            <button
              type="button"
              onClick={() => setDockerTab('truenas')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                dockerTab === 'truenas' ? 'bg-[var(--surface)] ui-ink shadow-sm border ui-border' : 'ui-muted'
              }`}
            >
              TrueNAS SCALE (prod)
            </button>
          </div>
        </div>

        <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-3 text-sm ui-muted">
            {dockerTab === 'ubuntu' ? (
              <>
                <h3 className="font-semibold ui-ink">Avvio rapido su Ubuntu 26.04</h3>
                <ol className="list-decimal list-inside space-y-2 text-xs leading-relaxed ui-subtle">
                  <li>Crea la cartella persistente locale con proprietario UID/GID 1000: <span className="font-mono ui-ink">mkdir -p ./data/uploads && sudo chown -R 1000:1000 ./data</span></li>
                  <li>Costruisci e avvia il container: <span className="font-mono ui-ink">docker compose up -d --build</span></li>
                  <li>Verifica l’healthcheck su <span className="font-mono ui-ink">http://localhost:3000/api/health</span></li>
                  <li>Apri Home Deck nel browser alla porta 3000.</li>
                </ol>
              </>
            ) : (
              <>
                <h3 className="font-semibold ui-ink">Installazione su TrueNAS SCALE</h3>
                <ol className="list-decimal list-inside space-y-2 text-xs leading-relaxed ui-subtle">
                  <li>Crea un dataset ZFS dedicato (es. <span className="font-mono ui-ink">/mnt/pool/apps/home-deck/data</span>) assegnando i permessi a <span className="font-mono ui-ink">1000:1000</span> (oppure cambia <span className="font-mono ui-ink">user</span> in <span className="font-mono ui-ink">568:568</span> per l’utente TrueNAS <span className="font-mono">apps</span>).</li>
                  <li>Costruisci o carica l’immagine <span className="font-mono ui-ink">home-deck:latest</span> dal tuo ambiente Ubuntu o da un registry privato.</li>
                  <li>In <strong>Apps → Custom App → Install via YAML</strong>, incolla la configurazione accanto.</li>
                  <li>Attiva uno <em>Periodic Snapshot Task</em> giornaliero sul dataset ZFS per includere database e manuali PDF.</li>
                </ol>
              </>
            )}
          </div>

          <div className="lg:col-span-7 relative">
            <button
              type="button"
              onClick={() => handleCopy(dockerTab, dockerTab === 'ubuntu' ? UBUNTU_COMPOSE : TRUENAS_COMPOSE)}
              className="absolute top-3 right-3 px-2.5 py-1.5 text-xs font-medium bg-[#352F29] hover:bg-[#463E36] text-[#F3EFE9] rounded-md inline-flex items-center gap-1.5"
            >
              {copiedKey === dockerTab ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === dockerTab ? 'Copiato' : 'Copia YAML'}
            </button>
            <pre className="bg-[var(--code-bg)] text-[var(--code-ink)] p-5 rounded-xl overflow-x-auto text-xs font-mono leading-relaxed">
              {dockerTab === 'ubuntu' ? UBUNTU_COMPOSE : TRUENAS_COMPOSE}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}
