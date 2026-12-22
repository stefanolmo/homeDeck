import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import {
  BookOpen,
  Camera,
  Check,
  Disc3,
  ImagePlus,
  Keyboard,
  Loader2,
  Search,
  VideoOff,
} from 'lucide-react';
import type { CatalogLookupKind, CatalogLookupResult } from '../types';
import { api } from '../lib/api';
import { Modal } from './ui/Modal';

interface BarcodeScannerModalProps {
  open: boolean;
  collectionName: string;
  defaultKind: CatalogLookupKind;
  onClose: () => void;
  onSelect: (result: CatalogLookupResult, localCoverUrl?: string) => void;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

function createBarcodeReader(): BrowserMultiFormatReader {
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
  ]);
  return new BrowserMultiFormatReader(hints);
}

function isAllowedPreviewCover(url?: string): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    return h === 'covers.openlibrary.org' || h === 'coverartarchive.org';
  } catch {
    return false;
  }
}

export function BarcodeScannerModal({
  open,
  collectionName,
  defaultKind,
  onClose,
  onSelect,
  onToast,
}: BarcodeScannerModalProps) {
  const [tab, setTab] = useState<'camera' | 'photo' | 'manual'>('camera');
  const [kind, setKind] = useState<CatalogLookupKind>(defaultKind);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');

  const [manualInput, setManualInput] = useState('');
  const [searchMode, setSearchMode] = useState<'barcode' | 'text'>('barcode');

  const [loading, setLoading] = useState(false);
  const [decodingPhoto, setDecodingPhoto] = useState(false);
  const [savingCover, setSavingCover] = useState(false);
  const [saveCoverChecked, setSaveCoverChecked] = useState(true);

  const [detectedBarcode, setDetectedBarcode] = useState<string | null>(null);
  const [results, setResults] = useState<CatalogLookupResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [brokenCovers, setBrokenCovers] = useState<Set<string>>(new Set());

  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastDecodedRef = useRef<string>('');

  const stopCamera = useCallback(() => {
    try {
      controlsRef.current?.stop();
    } catch {
      // ignore stop race
    }
    controlsRef.current = null;
    if (videoRef.current?.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (open) {
      setKind(defaultKind);
      setCameraError(null);
      setSearchError(null);
      setResults([]);
      setDetectedBarcode(null);
      setManualInput('');
      setBrokenCovers(new Set());
      lastDecodedRef.current = '';
      // Default to photo/manual if camera API is not available (e.g. plain HTTP on mobile)
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setTab('photo');
      } else {
        setTab('camera');
      }
    } else {
      stopCamera();
    }
  }, [open, defaultKind, stopCamera]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (tab !== 'camera') {
      stopCamera();
    }
  }, [tab, stopCamera]);

  const runBarcodeLookup = useCallback(
    async (rawCode: string, activeKind: CatalogLookupKind) => {
      const cleaned = rawCode.trim();
      if (!cleaned) return;
      setLoading(true);
      setSearchError(null);
      setResults([]);
      setDetectedBarcode(cleaned);
      setBrokenCovers(new Set());
      try {
        const res = await api.lookupBarcode(cleaned, activeKind);
        setDetectedBarcode(res.barcode);
        setResults(res.results);
        if (res.results.length === 0) {
          setSearchError(
            `Nessun risultato trovato per il codice ${res.barcode}. Prova a cambiare fonte (Libro / Vinile o CD) o a cercare per titolo/artista nella scheda "Codice o testo".`,
          );
        }
      } catch (err) {
        setSearchError(err instanceof Error ? err.message : 'Errore durante la ricerca.');
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const startCamera = useCallback(async (preferredDeviceId?: string) => {
    setCameraError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Accesso fotocamera non disponibile in questo browser. Su telefono o rete locale serve HTTPS: usa la scheda "Da foto" per scattare una foto del codice oppure "Codice o testo".',
      );
      return;
    }

    stopCamera();
    try {
      const reader = createBarcodeReader();
      let videoDevices: MediaDeviceInfo[] = [];
      try {
        videoDevices = await BrowserMultiFormatReader.listVideoInputDevices();
      } catch {
        // permission not granted yet; decodeFromConstraints will prompt
      }
      if (videoDevices.length > 0) {
        setDevices(videoDevices);
      }

      const backCamera = videoDevices.find((d) =>
        /back|rear|environment|posteriore/i.test(d.label),
      );
      const targetDevice = preferredDeviceId || selectedDeviceId || backCamera?.deviceId;

      if (!videoRef.current) return;
      setCameraActive(true);

      const controls = await reader.decodeFromVideoDevice(
        targetDevice || undefined,
        videoRef.current,
        (result) => {
          if (!result) return;
          const text = result.getText().trim();
          if (!text || text === lastDecodedRef.current) return;
          lastDecodedRef.current = text;
          stopCamera();
          void runBarcodeLookup(text, kind);
        },
      );
      controlsRef.current = controls;

      // Refresh device labels after permission is granted
      try {
        const refreshed = await BrowserMultiFormatReader.listVideoInputDevices();
        if (refreshed.length > 0) setDevices(refreshed);
      } catch {
        // ignore
      }
    } catch (err) {
      stopCamera();
      const msg = err instanceof Error ? err.message : '';
      if (/permission|denied|notallowed/i.test(msg)) {
        setCameraError(
          'Permesso fotocamera negato. Abilita la fotocamera per questo sito oppure usa "Da foto" o "Codice o testo".',
        );
      } else if (/secure|https/i.test(msg)) {
        setCameraError(
          'La fotocamera in diretta richiede una connessione HTTPS. Usa la scheda "Da foto" (funziona anche in HTTP).',
        );
      } else {
        setCameraError(
          'Impossibile avviare la fotocamera. Verifica che non sia in uso da un’altra app oppure usa "Da foto" o "Codice o testo".',
        );
      }
    }
  }, [kind, runBarcodeLookup, selectedDeviceId, stopCamera]);

  const handlePhotoPicked = async (file?: File) => {
    if (!file) return;
    setDecodingPhoto(true);
    setCameraError(null);
    setSearchError(null);
    const objectUrl = URL.createObjectURL(file);
    try {
      const reader = createBarcodeReader();
      const result = await reader.decodeFromImageUrl(objectUrl);
      const code = result.getText().trim();
      if (!code) {
        setSearchError('Nessun codice a barre leggibile nella foto. Avvicinati di più e assicurati che la luce sia buona.');
      } else {
        await runBarcodeLookup(code, kind);
      }
    } catch {
      setSearchError('Codice a barre non riconosciuto nella foto. Prova a rifare la foto più nitida o inserisci il codice manualmente.');
    } finally {
      URL.revokeObjectURL(objectUrl);
      setDecodingPhoto(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = manualInput.trim();
    if (!q) return;

    if (searchMode === 'barcode') {
      await runBarcodeLookup(q, kind);
      return;
    }

    const effectiveKind: 'book' | 'music' = kind === 'music' ? 'music' : 'book';
    setLoading(true);
    setSearchError(null);
    setResults([]);
    setDetectedBarcode(null);
    setBrokenCovers(new Set());
    try {
      const res = await api.lookupSearch(q, effectiveKind);
      setResults(res.results);
      if (res.results.length === 0) {
        setSearchError(`Nessun risultato trovato per "${q}". Prova a semplificare il titolo o a cambiare tra Libro e Vinile / CD.`);
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Errore ricerca.');
    } finally {
      setLoading(false);
    }
  };

  const handlePickResult = async (result: CatalogLookupResult) => {
    let localCoverUrl: string | undefined;
    if (saveCoverChecked && result.coverUrl && !brokenCovers.has(result.id)) {
      setSavingCover(true);
      try {
        const res = await api.saveCatalogCover(result.coverUrl);
        if (res.imageUrl) {
          localCoverUrl = res.imageUrl;
        }
      } catch {
        onToast('Copertina non scaricabile, i dati verranno comunque inseriti', 'err');
      } finally {
        setSavingCover(false);
      }
    }
    stopCamera();
    onSelect(result, localCoverUrl);
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        stopCamera();
        onClose();
      }}
      title={`Scansiona codice a barre · ${collectionName}`}
      subtitle="Fonti gratuite senza chiavi: Open Library (libri) e MusicBrainz / Cover Art Archive (vinili e CD)."
      width="lg"
    >
      <div className="space-y-4">
        {/* Source kind selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b ui-border">
          <span className="text-xs font-medium ui-muted">Archivio da interrogare</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['auto', 'Automatico'],
                ['book', 'Libro (ISBN)'],
                ['music', 'Vinile / CD'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  kind === k
                    ? 'ui-accent-btn border-transparent'
                    : 'bg-[var(--surface)] ui-muted ui-border hover:ui-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Mode tabs */}
        <div className="flex items-center gap-1 p-1 ui-surface-muted rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('camera')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors ${
              tab === 'camera' ? 'bg-[var(--surface)] ui-ink shadow-sm' : 'ui-muted'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            Fotocamera
          </button>
          <button
            type="button"
            onClick={() => setTab('photo')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors ${
              tab === 'photo' ? 'bg-[var(--surface)] ui-ink shadow-sm' : 'ui-muted'
            }`}
          >
            <ImagePlus className="w-3.5 h-3.5" />
            Da foto
          </button>
          <button
            type="button"
            onClick={() => setTab('manual')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors ${
              tab === 'manual' ? 'bg-[var(--surface)] ui-ink shadow-sm' : 'ui-muted'
            }`}
          >
            <Keyboard className="w-3.5 h-3.5" />
            Codice o testo
          </button>
        </div>

        {/* Camera tab */}
        {tab === 'camera' && (
          <div className="space-y-3">
            <div className="relative rounded-xl overflow-hidden border ui-border bg-[#151311] aspect-[16/10] flex items-center justify-center">
              <video
                ref={videoRef}
                muted
                playsInline
                className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
              />
              {!cameraActive && (
                <div className="text-center p-6 space-y-3 max-w-sm">
                  <Camera className="w-8 h-8 text-[#A89F94] mx-auto" />
                  <p className="text-sm text-[#EDE7DF]">
                    Inquadra il codice a barre del libro, vinile o CD. La lettura parte in automatico.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      lastDecodedRef.current = '';
                      void startCamera();
                    }}
                    className="px-4 py-2 text-xs font-medium ui-accent-btn rounded-md inline-flex items-center gap-1.5"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Avvia fotocamera
                  </button>
                </div>
              )}
              {cameraActive && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-3/4 h-28 border-2 border-[var(--accent)]/80 rounded-lg shadow-[0_0_0_9999px_rgba(21,19,17,0.35)]" />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {devices.length > 1 && (
                  <select
                    aria-label="Seleziona fotocamera"
                    value={selectedDeviceId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedDeviceId(nextId);
                      if (cameraActive) {
                        void startCamera(nextId);
                      }
                    }}
                    className="px-2.5 py-1.5 text-xs border ui-border rounded-md bg-[var(--surface)] ui-ink max-w-[220px]"
                  >
                    <option value="">Fotocamera predefinita</option>
                    {devices.map((d, i) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || `Fotocamera ${i + 1}`}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {cameraActive && (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="px-3 py-1.5 text-xs font-medium ui-muted border ui-border ui-row-hover rounded-md inline-flex items-center gap-1.5"
                >
                  <VideoOff className="w-3.5 h-3.5" />
                  Ferma fotocamera
                </button>
              )}
            </div>

            {cameraError && (
              <p className="text-xs ui-warn bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                {cameraError}
              </p>
            )}
          </div>
        )}

        {/* Photo upload tab (works on HTTP mobile too!) */}
        {tab === 'photo' && (
          <div className="rounded-xl border border-dashed ui-border ui-surface-muted p-6 text-center space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const picked = e.target.files?.[0];
                void handlePhotoPicked(picked);
                e.target.value = '';
              }}
            />
            <ImagePlus className="w-8 h-8 ui-subtle mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-medium ui-ink">Scatta o carica una foto del codice a barre</p>
              <p className="text-xs ui-subtle max-w-md mx-auto">
                Ideale da telefono anche su rete locale HTTP (senza HTTPS). Inquadra bene le righe verticali del codice.
              </p>
            </div>
            <button
              type="button"
              disabled={decodingPhoto || loading}
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 text-xs font-medium ui-accent-btn rounded-md inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {decodingPhoto ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
              {decodingPhoto ? 'Lettura codice...' : 'Scegli o scatta foto'}
            </button>
          </div>
        )}

        {/* Manual barcode or text search (USB scanner + vintage vinyl) */}
        {tab === 'manual' && (
          <form onSubmit={handleManualSubmit} className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setSearchMode('barcode')}
                className={`px-3 py-1.5 rounded-md border font-medium ${
                  searchMode === 'barcode'
                    ? 'ui-accent-soft border-[var(--accent)]/40 font-semibold'
                    : 'bg-[var(--surface)] ui-muted ui-border'
                }`}
              >
                Codice ISBN / EAN / UPC
              </button>
              <button
                type="button"
                onClick={() => setSearchMode('text')}
                className={`px-3 py-1.5 rounded-md border font-medium ${
                  searchMode === 'text'
                    ? 'ui-accent-soft border-[var(--accent)]/40 font-semibold'
                    : 'bg-[var(--surface)] ui-muted ui-border'
                }`}
              >
                Titolo, autore o n° catalogo
              </button>
            </div>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 ui-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  autoFocus
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder={
                    searchMode === 'barcode'
                      ? 'es. 9788806220594 (funziona anche con lettori USB)'
                      : kind === 'music'
                        ? 'es. Pink Floyd Dark Side of the Moon'
                        : 'es. Il nome della rosa Umberto Eco'
                  }
                  className="w-full pl-9 pr-3 py-2 text-sm border ui-border rounded-md bg-[var(--surface)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <button
                type="submit"
                disabled={loading || !manualInput.trim()}
                className="px-4 py-2 text-sm font-medium ui-accent-btn rounded-md inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                Cerca
              </button>
            </div>
            {searchMode === 'text' && kind === 'auto' && (
              <p className="text-xs ui-subtle">
                Nella ricerca per testo verrà interrogato <strong>Open Library (Libri)</strong>. Se cerchi un disco o un vinile, seleziona <strong>Vinile / CD</strong> in alto.
              </p>
            )}
          </form>
        )}

        {/* Loading indicator */}
        {loading && (
          <div className="flex items-center gap-2 text-sm ui-muted py-3 justify-center">
            <Loader2 className="w-4 h-4 animate-spin ui-accent-text" />
            Ricerca in corso{detectedBarcode ? ` per ${detectedBarcode}` : ''}...
          </div>
        )}

        {/* Lookup error / not found */}
        {!loading && searchError && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs ui-warn">
            {searchError}
          </div>
        )}

        {/* Results */}
        {!loading && results.length > 0 && (
          <div className="space-y-3 pt-2 border-t ui-border">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium ui-muted">
                {results.length} {results.length === 1 ? 'risultato trovato' : 'risultati trovati'}
                {detectedBarcode ? ` · Codice ${detectedBarcode}` : ''}
              </p>
              <label className="inline-flex items-center gap-1.5 text-xs ui-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveCoverChecked}
                  onChange={(e) => setSaveCoverChecked(e.target.checked)}
                />
                Salva anche la copertina in locale
              </label>
            </div>

            <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
              {results.map((r) => {
                const showImg = isAllowedPreviewCover(r.coverUrl) && !brokenCovers.has(r.id);
                return (
                  <div
                    key={r.id}
                    className="p-3 rounded-xl border ui-border bg-[var(--surface)] flex items-start gap-3 hover:border-[var(--accent)]/50 transition-colors"
                  >
                    <div className="w-12 h-16 rounded-md overflow-hidden border ui-border ui-surface-muted shrink-0 flex items-center justify-center">
                      {showImg ? (
                        <img
                          src={r.coverUrl}
                          alt={r.title}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setBrokenCovers((prev) => new Set(prev).add(r.id))
                          }
                          className="w-full h-full object-cover"
                        />
                      ) : r.kind === 'music' ? (
                        <Disc3 className="w-5 h-5 ui-subtle" />
                      ) : (
                        <BookOpen className="w-5 h-5 ui-subtle" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold ui-ink leading-snug">{r.title}</p>
                      {r.author && <p className="text-xs ui-muted truncate">{r.author}</p>}
                      <p className="text-xs ui-subtle mt-1 flex flex-wrap items-center gap-1.5 tabular-nums">
                        <span>{r.source}</span>
                        {r.format && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{r.format}</span>
                          </>
                        )}
                        {r.year && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{r.year}</span>
                          </>
                        )}
                        {r.publisher && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[160px]">{r.publisher}</span>
                          </>
                        )}
                        {r.catalogNumber && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{r.catalogNumber}</span>
                          </>
                        )}
                        {r.pages && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{r.pages} pag.</span>
                          </>
                        )}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={savingCover}
                      onClick={() => void handlePickResult(r)}
                      className="px-3 py-1.5 text-xs font-medium ui-accent-btn rounded-md inline-flex items-center gap-1 shrink-0 disabled:opacity-60"
                    >
                      {savingCover ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      Usa
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
