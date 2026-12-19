import { useRef, useState } from 'react';
import { Check, Copy, Download, HardDrive, Upload } from 'lucide-react';
import type { DimoraDatabase, StorageStats } from '../types';
import { api } from '../lib/api';
import { formatBytes } from '../lib/format';

interface SettingsDockerViewProps {
  storage: StorageStats;
  onRefresh: () => Promise<void>;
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
  onToast,
}: SettingsDockerViewProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [dockerTab, setDockerTab] = useState<'ubuntu' | 'truenas'>('ubuntu');
  const importRef = useRef<HTMLInputElement>(null);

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
      onToast('Backup ripristinato correttamente');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'File di backup non valido', 'err');
    }
  };

  return (
    <div className="space-y-6">
      {/* Storage & Backup */}
      <section className="ui-surface border rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <HardDrive className="w-5 h-5 ui-accent-text mt-0.5 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-lg font-medium ui-ink">Archivio e backup</h2>
              <p className="text-xs ui-subtle mt-0.5">
                Tutti i dati e gli allegati risiedono nella cartella persistente del container.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={async () => {
                try {
                  await api.exportBackup();
                  onToast('Backup esportato');
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Errore esportazione backup', 'err');
                }
              }}
              className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Esporta backup JSON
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
              className="px-4 py-2 text-sm font-medium ui-ink ui-surface-muted border ui-border hover:opacity-90 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              Importa JSON
            </button>
          </div>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x ui-divider text-sm border-t ui-border pt-4">
          <div className="py-2 sm:pr-6">
            <dt className="text-xs ui-subtle">Database JSON</dt>
            <dd className="mt-1 font-mono tabular-nums ui-ink">{formatBytes(storage.dbSizeBytes)}</dd>
          </div>
          <div className="py-2 sm:px-6">
            <dt className="text-xs ui-subtle">File caricati (PDF/Img)</dt>
            <dd className="mt-1 font-mono tabular-nums ui-ink">
              {storage.uploadsCount} · {formatBytes(storage.uploadsSizeBytes)}
            </dd>
          </div>
          <div className="py-2 sm:pl-6 min-w-0">
            <dt className="text-xs ui-subtle">Percorso volume</dt>
            <dd className="mt-1 font-mono text-xs ui-muted truncate" title={storage.dataDir}>
              {storage.dataDir}
            </dd>
          </div>
        </dl>
      </section>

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
