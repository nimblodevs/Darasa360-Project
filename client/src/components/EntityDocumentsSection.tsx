import React, { useRef, useState } from 'react';
import { Eye, FileText, Loader2, Plus, Trash2, Upload } from 'lucide-react';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import {
  DOCUMENT_FORMAT_LABELS,
  formatDocumentSize,
  safeDocumentDataUrl,
  type DocumentPreviewItem,
} from './DocumentPreviewModal.tsx';
import { useToast } from './ToastProvider.tsx';

export interface EntityDocumentItem {
  id: string;
  type: string;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
  uploadedAt: string;
}

export interface EntityDocumentTypeOption {
  value: string;
  label: string;
}

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);
const MAX_BYTES = 2 * 1024 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Unable to read file contents.'));
      }
    };
    reader.onerror = () => reject(new Error('Unable to read file contents.'));
    reader.readAsDataURL(file);
  });
}

function formatUploadedDate(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

interface EntityDocumentsSectionProps {
  title?: string;
  emptyDescription?: string;
  standalone?: boolean;
  documents: EntityDocumentItem[];
  typeOptions: EntityDocumentTypeOption[];
  canManage: boolean;
  onPreview: (doc: DocumentPreviewItem) => void;
  onUpload?: (payload: {
    type: string;
    name: string;
    mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
    sizeBytes: number;
    dataUrl: string;
  }) => Promise<void>;
  onDelete?: (documentId: string) => Promise<void>;
}

export function EntityDocumentsSection({
  title = 'Documents',
  emptyDescription = 'No documents uploaded yet.',
  standalone = false,
  documents,
  typeOptions,
  canManage,
  onPreview,
  onUpload,
  onDelete,
}: EntityDocumentsSectionProps) {
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedType, setSelectedType] = useState(typeOptions[0]?.value ?? 'OTHER');
  const [uploading, setUploading] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<EntityDocumentItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const labelByType = new Map(typeOptions.map((o) => [o.value, o.label]));

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUpload) return;

    const mime = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
    if (!ALLOWED_MIME_TYPES.has(mime)) {
      notify('error', 'Only PDF, PNG, JPG, or WebP files are allowed.');
      return;
    }
    if (file.size <= 0) {
      notify('error', 'The selected file is empty.');
      return;
    }
    if (file.size > MAX_BYTES) {
      notify('error', 'Document must be 2 MB or smaller.');
      return;
    }

    setUploading(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      await onUpload({
        type: selectedType,
        name: file.name,
        mimeType: mime as 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp',
        sizeBytes: file.size,
        dataUrl,
      });
      setUploadOpen(false);
      notify('success', 'Document uploaded.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to upload document.');
    } finally {
      setUploading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || !onDelete) return;
    setDeleting(true);
    try {
      await onDelete(pendingDelete.id);
      setPendingDelete(null);
      notify('success', 'Document removed.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove document.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section
      className={
        standalone
          ? 'space-y-3'
          : 'mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 space-y-3'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            {title}
          </h3>
          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {documents.length}
          </span>
        </div>
        {canManage && onUpload && documents.length < 12 && (
          <button
            type="button"
            onClick={() => setUploadOpen((prev) => !prev)}
            className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{uploadOpen ? 'Cancel' : 'Add document'}</span>
          </button>
        )}
      </div>

      {uploadOpen && canManage && onUpload && (
        <div className="rounded-xl border border-dashed border-[#228B22]/40 bg-[#228B22]/[0.03] dark:bg-[#228B22]/[0.08] p-4 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[200px]">
            <label
              htmlFor="entity-doc-type"
              className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
            >
              Document type
            </label>
            <select
              id="entity-doc-type"
              value={selectedType}
              disabled={uploading}
              onChange={(e) => setSelectedType(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30"
            >
              {typeOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => void handleFileChange(e)}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
          >
            {uploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span>{uploading ? 'Uploading…' : 'Choose file & upload'}</span>
          </button>
          <p className="w-full text-[11px] text-slate-500 dark:text-slate-400">
            Accepted formats: PDF, PNG, JPG, or WebP (max 2 MB per file).
          </p>
        </div>
      )}

      {documents.length === 0 ? (
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 px-4 py-6 text-center">
          <FileText className="w-6 h-6 mx-auto text-slate-300 dark:text-slate-600 mb-1.5" aria-hidden="true" />
          <p className="text-xs text-slate-500 dark:text-slate-400">{emptyDescription}</p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden bg-slate-50/40 dark:bg-slate-950/30">
          {documents.map((doc) => {
            const safeHref = safeDocumentDataUrl(doc.dataUrl);
            const formatLabel = DOCUMENT_FORMAT_LABELS[doc.mimeType] ?? 'FILE';
            const docTitle = labelByType.get(doc.type) ?? 'Supporting document';
            const uploadedDate = formatUploadedDate(doc.uploadedAt);
            return (
              <li
                key={doc.id}
                className="px-4 py-3 flex items-center justify-between gap-3 bg-white dark:bg-slate-900/60"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    aria-hidden="true"
                    className="w-9 h-9 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-center text-slate-500 dark:text-slate-400 shrink-0"
                  >
                    <FileText className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {docTitle}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 min-w-0">
                      <span className="truncate">{doc.name}</span>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600 shrink-0">·</span>
                      <span className="font-mono uppercase shrink-0">{formatLabel}</span>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600 shrink-0">·</span>
                      <span className="font-mono tabular-nums shrink-0">{formatDocumentSize(doc.sizeBytes)}</span>
                      {uploadedDate && (
                        <>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600 shrink-0">·</span>
                          <span className="shrink-0">{uploadedDate}</span>
                        </>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {safeHref && (
                    <button
                      type="button"
                      onClick={() =>
                        onPreview({
                          title: docTitle,
                          name: doc.name,
                          mimeType: doc.mimeType,
                          sizeBytes: doc.sizeBytes,
                          dataUrl: safeHref,
                        })
                      }
                      aria-label={`Preview ${doc.name}`}
                      className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview</span>
                    </button>
                  )}
                  {canManage && onDelete && (
                    <button
                      type="button"
                      onClick={() => setPendingDelete(doc)}
                      aria-label={`Remove ${doc.name}`}
                      className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 hover:border-red-200 dark:hover:border-red-900 inline-flex items-center justify-center transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Remove document?"
        description={
          pendingDelete
            ? `"${pendingDelete.name}" will be permanently removed from this record.`
            : ''
        }
        confirmLabel="Remove"
        destructive
        busy={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </section>
  );
}
