import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  Eye,
  FileImage,
  FileText,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { DimoraDatabase, DocumentCategory, HouseDocument } from '../types';
import { api } from '../lib/api';
import { formatBytes, formatDateIT, isSafeHref } from '../lib/format';
import { Modal } from './ui/Modal';
import { EmptyState } from './ui/EmptyState';

interface DocumentsViewProps {
  db: DimoraDatabase;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'ok' | 'err') => void;
}

const DOC_CATEGORIES: DocumentCategory[] = [
  'Manuale istruzioni',
  'Garanzia e ricevuta',
  'Impianto e certificazione',
  'Casa e catasto',
  'Planimetria',
  'Contratto e assicurazione',
];

export function DocumentsView({ db, onRefresh, onToast }: DocumentsViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [search, setSearch] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<HouseDocument | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState({
    title: '',
    category: 'Manuale istruzioni' as DocumentCategory,
    roomId: '',
    assetId: '',
    notes: '',
  });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const roomMap = useMemo(() => new Map(db.rooms.map((r) => [r.id, r.name])), [db.rooms]);
  const assetMap = useMemo(() => new Map(db.assets.map((a) => [a.id, a.name])), [db.assets]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.documents
      .filter((d) => !categoryFilter || d.category === categoryFilter)
      .filter((d) => {
        if (!q) return true;
        return [d.title, d.originalName, d.category, d.notes]
          .filter(Boolean)
          .some((s) => String(s).toLowerCase().includes(q));
      });
  }, [db.documents, categoryFilter, search]);

  const openUploadWithFile = (picked?: File) => {
    if (picked) {
      setFile(picked);
      setForm((prev) => ({
        ...prev,
        title: prev.title || picked.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '),
      }));
    }
    setUploadOpen(true);
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      onToast('Seleziona un file PDF o immagine', 'err');
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('title', form.title.trim() || file.name);
      fd.append('category', form.category);
      if (form.roomId) fd.append('roomId', form.roomId);
      if (form.assetId) fd.append('assetId', form.assetId);
      if (form.notes.trim()) fd.append('notes', form.notes.trim());
      await api.uploadDocument(fd);
      await onRefresh();
      setUploadOpen(false);
      setFile(null);
      setForm({ title: '', category: 'Manuale istruzioni', roomId: '', assetId: '', notes: '' });
      onToast('Documento archiviato');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore caricamento file', 'err');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (doc: HouseDocument) => {
    try {
      await api.deleteDocument(doc.id);
      if (previewDoc?.id === doc.id) setPreviewDoc(null);
      await onRefresh();
      onToast('Documento eliminato');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Errore eliminazione', 'err');
    }
  };

  return (
    <div className="space-y-6">
      {/* Drag & drop quick upload zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          const dropped = e.dataTransfer.files?.[0];
          if (dropped) openUploadWithFile(dropped);
        }}
        className={`border border-dashed rounded-lg px-6 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
          dragActive ? 'border-[#1E4D6B] bg-[#ECF3F7]' : 'border-slate-300 bg-white'
        }`}
      >
        <div>
          <p className="text-sm font-semibold text-[#0F172A]">Archivio manuali e documenti di casa</p>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Trascina qui PDF, fatture, certificazioni impianti o foto (JPG, PNG, WebP · max 25 MB).
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const picked = e.target.files?.[0];
              if (picked) openUploadWithFile(picked);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-4 py-2 text-sm font-medium text-white bg-[#1E4D6B] hover:bg-[#163B52] rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            Carica file
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cerca titolo, nome file o note..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#E2E6EC] rounded-md focus:outline-none focus:border-[#1E4D6B]"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-[#E2E6EC] rounded-md sm:w-64"
        >
          <option value="">Tutte le categorie</option>
          {DOC_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>

      {/* Documents List */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<FileText className="w-8 h-8" />}
          title="Nessun documento trovato"
          description="Carica manuali di istruzione, schede tecniche, visure catastali e certificati di conformità."
          actionLabel="Carica documento"
          onAction={() => setUploadOpen(true)}
        />
      ) : (
        <div className="bg-white border border-[#E2E6EC] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E6EC] bg-slate-50/70">
                  <th className="py-3 px-4 text-xs font-semibold text-[#475569]">Documento</th>
                  <th className="py-3 px-4 text-xs font-semibold text-[#475569] whitespace-nowrap">Categoria</th>
                  <th className="py-3 px-4 text-xs font-semibold text-[#475569] whitespace-nowrap">Collegamento</th>
                  <th className="py-3 px-4 text-xs font-semibold text-[#475569] text-right whitespace-nowrap">Dimensione</th>
                  <th className="py-3 px-4 text-xs font-semibold text-[#475569] whitespace-nowrap">Caricato</th>
                  <th className="py-3 px-4 text-xs font-semibold text-[#475569] text-right whitespace-nowrap">Azioni</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {filtered.map((doc) => {
                  const isPdf = doc.mimeType === 'application/pdf';
                  const downloadUrl = isSafeHref(doc.url)
                    ? doc.url.startsWith('/api/files/')
                      ? `${doc.url}?download=1`
                      : doc.url
                    : undefined;

                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 min-w-[240px]">
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(doc)}
                          className="flex items-start gap-2.5 text-left group"
                        >
                          {isPdf ? (
                            <FileText className="w-4 h-4 text-[#B91C1C] mt-0.5 shrink-0" />
                          ) : (
                            <FileImage className="w-4 h-4 text-[#1E4D6B] mt-0.5 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[#0F172A] group-hover:text-[#1E4D6B] truncate">
                              {doc.title}
                            </p>
                            <p className="text-xs text-[#64748B] truncate font-mono">{doc.originalName}</p>
                          </div>
                        </button>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#475569] whitespace-nowrap">{doc.category}</td>
                      <td className="py-3.5 px-4 text-xs text-[#64748B] whitespace-nowrap">
                        {[
                          doc.roomId ? roomMap.get(doc.roomId) : '',
                          doc.assetId ? assetMap.get(doc.assetId) : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-right text-[#64748B] whitespace-nowrap">
                        {formatBytes(doc.sizeBytes)}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#64748B] whitespace-nowrap tabular-nums">
                        {formatDateIT(doc.uploadedAt)}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(doc)}
                            aria-label={`Anteprima ${doc.title}`}
                            className="p-1.5 text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100 rounded-md"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {downloadUrl && (
                            <a
                              href={downloadUrl}
                              download={doc.originalName}
                              aria-label={`Scarica ${doc.title}`}
                              className="p-1.5 text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100 rounded-md inline-flex"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDelete(doc)}
                            aria-label={`Elimina ${doc.title}`}
                            className="p-1.5 text-[#64748B] hover:text-[#B91C1C] hover:bg-red-50 rounded-md"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Upload Metadata Modal */}
      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Archivia documento o manuale"
        subtitle="I file vengono salvati nella cartella persistente /data/uploads."
        width="md"
      >
        <form onSubmit={handleUpload} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#475569] mb-1">File (PDF, JPG, PNG, WebP) *</label>
            <input
              type="file"
              required={!file}
              accept="application/pdf,image/jpeg,image/png,image/webp,image/gif"
              onChange={(e) => {
                const picked = e.target.files?.[0] || null;
                setFile(picked);
                if (picked && !form.title) {
                  setForm((prev) => ({
                    ...prev,
                    title: picked.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '),
                  }));
                }
              }}
              className="w-full text-sm text-[#475569] file:mr-3 file:py-2 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-medium file:bg-[#ECF3F7] file:text-[#1E4D6B]"
            />
            {file && (
              <p className="mt-1 text-xs text-[#64748B] font-mono tabular-nums">
                {file.name} · {formatBytes(file.size)}
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#475569] mb-1">Titolo documento *</label>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="es. Manuale caldaia Viessmann Vitodens 100"
              className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">Categoria</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as DocumentCategory })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md bg-white"
              >
                {DOC_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1">Stanza</label>
              <select
                value={form.roomId}
                onChange={(e) => setForm({ ...form, roomId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md bg-white"
              >
                <option value="">Nessuna</option>
                {db.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#475569] mb-1">Impianto / Elettrodomestico collegato</label>
            <select
              value={form.assetId}
              onChange={(e) => setForm({ ...form, assetId: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md bg-white"
            >
              <option value="">Nessuno</option>
              {db.assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#475569] mb-1">Note</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-[#E2E6EC] rounded-md"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setUploadOpen(false)} className="px-4 py-2 text-sm font-medium text-[#475569] hover:bg-slate-100 rounded-md">
              Annulla
            </button>
            <button type="submit" disabled={uploading} className="px-4 py-2 text-sm font-medium text-white bg-[#1E4D6B] hover:bg-[#163B52] rounded-md disabled:opacity-60">
              {uploading ? 'Caricamento...' : 'Salva documento'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Preview Modal */}
      <Modal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        title={previewDoc?.title || ''}
        subtitle={previewDoc ? `${previewDoc.category} · ${formatBytes(previewDoc.sizeBytes)}` : ''}
        width="xl"
      >
        {previewDoc && isSafeHref(previewDoc.url) && (
          <div className="space-y-4">
            {previewDoc.mimeType === 'application/pdf' ? (
              <iframe
                title={previewDoc.title}
                src={previewDoc.url}
                className="w-full h-[65vh] border border-[#E2E6EC] rounded-md bg-slate-50"
              />
            ) : (
              <div className="flex justify-center bg-[#F8FAFC] border border-[#E2E6EC] rounded-md p-3">
                <img
                  src={previewDoc.url}
                  alt={previewDoc.title}
                  referrerPolicy="no-referrer"
                  className="max-h-[65vh] w-auto object-contain rounded"
                />
              </div>
            )}
            {previewDoc.notes && <p className="text-sm text-[#475569]">{previewDoc.notes}</p>}
          </div>
        )}
      </Modal>
    </div>
  );
}
