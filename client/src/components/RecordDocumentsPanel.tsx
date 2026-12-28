import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  CheckCircle2,
  Circle,
  Download,
  Eye,
  FileImage,
  FileText,
  FolderOpen,
  Loader2,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import {
  DOCUMENT_FORMAT_LABELS,
  formatDocumentSize,
  safeDocumentDataUrl,
  type DocumentPreviewItem,
} from './DocumentPreviewModal.tsx';
import type { EntityDocumentItem, EntityDocumentTypeOption } from './EntityDocumentsSection.tsx';
import { useToast } from './ToastProvider.tsx';

export interface RecordDocumentTypeOption extends EntityDocumentTypeOption {
  category: string;
}

export interface RecordChecklistItem {
  id: string;
  label: string;
  detail: string;
  status: string;
  complete: boolean;
  /** When set and incomplete, renders an inline Upload button that pre-selects this document type. */
  uploadType?: string;
}

interface RecordDocumentsPanelProps {
  title?: string;
  subtitle?: string;
  documents: EntityDocumentItem[];
  typeOptions: RecordDocumentTypeOption[];
  categories: string[];
  checklist: RecordChecklistItem[];
  checklistTitle?: string;
  checklistSubtitle?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  maxDocuments?: number;
  canManage: boolean;
  onPreview: (doc: DocumentPreviewItem) => void;
  onUpload: (payload: {
    type: string;
    name: string;
    mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
    sizeBytes: number;
    dataUrl: string;
  }) => Promise<void>;
  onDelete: (documentId: string) => Promise<void>;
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
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function RecordDocumentsPanel({
  title = 'Documents',
  subtitle = 'Store and verify supporting files for this record',
  documents,
  typeOptions,
  categories,
  checklist,
  checklistTitle = 'Record readiness',
  checklistSubtitle = 'Identity & compliance checklist',
  emptyTitle = 'No documents on file',
  emptyDescription = 'Upload PDF, PNG, JPG, or WebP files (max 2 MB each) to keep records complete.',
  maxDocuments = 12,
  canManage,
  onPreview,
  onUpload,
  onDelete,
}: RecordDocumentsPanelProps) {
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadSectionRef = useRef<HTMLDivElement | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedType, setSelectedType] = useState(typeOptions[0]?.value ?? 'OTHER');
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'newest' | 'name'>('newest');

  const [pendingDelete, setPendingDelete] = useState<EntityDocumentItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const typeMetaByValue = useMemo(
    () => new Map(typeOptions.map((opt) => [opt.value, opt])),
    [typeOptions]
  );

  const totalBytes = useMemo(
    () => documents.reduce((sum, doc) => sum + (doc.sizeBytes || 0), 0),
    [documents]
  );

  const atLimit = documents.length >= maxDocuments;

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = documents.filter((doc) => {
      const meta = typeMetaByValue.get(doc.type);
      const docCategory = meta?.category ?? 'Other';
      if (activeCategory !== 'All' && docCategory !== activeCategory) {
        return false;
      }
      if (!q) return true;
      const typeLabel = meta?.label ?? '';
      return (
        doc.name.toLowerCase().includes(q) ||
        typeLabel.toLowerCase().includes(q) ||
        docCategory.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'name') {
        return a.name.localeCompare(b.name);
      }
      return (b.uploadedAt ?? '').localeCompare(a.uploadedAt ?? '');
    });
  }, [documents, searchQuery, activeCategory, sortBy, typeMetaByValue]);

  const completedChecklistCount = useMemo(
    () => checklist.filter((item) => item.complete).length,
    [checklist]
  );
  const completionPct =
    checklist.length > 0 ? Math.round((completedChecklistCount / checklist.length) * 100) : 0;

  const openUploaderForType = (typeValue?: string) => {
    if (!canManage || atLimit) return;
    if (typeValue && typeMetaByValue.has(typeValue)) {
      setSelectedType(typeValue);
    }
    setUploadError(null);
    setUploadOpen(true);
    window.requestAnimationFrame(() => {
      uploadSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const processFile = async (file: File) => {
    setUploadError(null);
    const mime = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
    if (!ALLOWED_MIME_TYPES.has(mime)) {
      setUploadError('Only PDF, PNG, JPG, or WebP files are supported.');
      return;
    }
    if (file.size <= 0) {
      setUploadError('The selected file is empty.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setUploadError('File exceeds the 2 MB size limit. Compress or resize and try again.');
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
      setUploadError(null);
      notify('success', `"${file.name}" uploaded.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to upload document.';
      setUploadError(message);
      notify('error', message);
    } finally {
      setUploading(false);
    }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void processFile(file);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (uploading || !canManage || atLimit) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await onDelete(pendingDelete.id);
      notify('success', `"${pendingDelete.name}" removed.`);
      setPendingDelete(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove document.');
    } finally {
      setDeleting(false);
    }
  };

  const hasActiveFilters = searchQuery.trim().length > 0 || activeCategory !== 'All';
  const filterTabs = ['All', ...categories];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Main Column: Document Library */}
      <section className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              {title}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              <span>{subtitle}</span>
              {documents.length > 0 && (
                <>
                  <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-600">
                    ·
                  </span>
                  <span className="font-mono tabular-nums">
                    {documents.length}/{maxDocuments} files
                  </span>
                  <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-600">
                    ·
                  </span>
                  <span className="font-mono tabular-nums">
                    {formatDocumentSize(totalBytes)}
                  </span>
                </>
              )}
            </p>
          </div>

          {canManage && !atLimit && (
            <button
              type="button"
              onClick={() => {
                setUploadError(null);
                setUploadOpen((prev) => !prev);
              }}
              className={`h-9 px-3.5 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                uploadOpen
                  ? 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  : 'bg-[#228B22] hover:bg-[#1B6E1B] text-white'
              }`}
            >
              {uploadOpen ? (
                <>
                  <X className="w-3.5 h-3.5" />
                  <span>Close</span>
                </>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload document</span>
                </>
              )}
            </button>
          )}
        </div>

        {/* Inline Upload Drawer */}
        {uploadOpen && canManage && !atLimit && (
          <div
            ref={uploadSectionRef}
            className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-950/40 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-5">
                <label
                  htmlFor="record-doc-type"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Document type
                </label>
                <select
                  id="record-doc-type"
                  value={selectedType}
                  disabled={uploading}
                  onChange={(e) => {
                    setSelectedType(e.target.value);
                    setUploadError(null);
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]"
                >
                  {typeOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-7">
                <div
                  role="button"
                  tabIndex={0}
                  onDragEnter={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragActive(true);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragActive(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragActive(false);
                  }}
                  onDrop={handleDrop}
                  onClick={() => {
                    if (!uploading) fileInputRef.current?.click();
                  }}
                  onKeyDown={(e) => {
                    if (!uploading && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  aria-label="Choose or drop a file to upload"
                  className={`h-10 px-3.5 rounded-lg border border-dashed flex items-center justify-between gap-3 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                    dragActive
                      ? 'border-[#228B22] bg-[#228B22]/[0.07]'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#228B22]/60'
                  } ${uploading ? 'opacity-65 cursor-wait' : ''}`}
                >
                  <span className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 min-w-0 truncate">
                    {uploading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#228B22] shrink-0" />
                    ) : (
                      <Upload className="w-3.5 h-3.5 text-[#1B6E1B] dark:text-[#4ade80] shrink-0" />
                    )}
                    <span className="truncate">
                      {uploading
                        ? 'Uploading document…'
                        : dragActive
                          ? 'Drop file to upload'
                          : 'Drop file here or click to browse'}
                    </span>
                  </span>
                  <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                    PDF / IMG · 2 MB
                  </span>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={handleFileInput}
                />
              </div>
            </div>

            {uploadError && (
              <p className="text-xs font-medium text-red-600 dark:text-red-400">{uploadError}</p>
            )}
          </div>
        )}

        {/* Filter & Search Toolbar */}
        {documents.length > 0 && (
          <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 min-w-0 flex-1">
              <div className="relative flex-1 min-w-[180px] max-w-xs">
                <Search
                  className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search documents"
                  aria-label="Search documents"
                  className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22]"
                />
              </div>

              <div
                role="tablist"
                aria-label="Filter documents by category"
                className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-x-auto max-w-full"
              >
                {filterTabs.map((category) => {
                  const selected = activeCategory === category;
                  return (
                    <button
                      key={category}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setActiveCategory(category)}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        selected
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {category}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSortBy((prev) => (prev === 'newest' ? 'name' : 'newest'))}
              className="h-9 px-2.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span>{sortBy === 'newest' ? 'Newest first' : 'Name A–Z'}</span>
            </button>
          </div>
        )}

        {/* Document List or Empty State */}
        {documents.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
              <FolderOpen className="w-5 h-5" />
            </div>
            <h4 className="mt-3.5 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              {emptyTitle}
            </h4>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
              {emptyDescription}
            </p>
            {canManage && !atLimit && (
              <button
                type="button"
                onClick={() => openUploaderForType()}
                className="mt-5 h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload first document</span>
              </button>
            )}
          </div>
        ) : filteredDocuments.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No matching documents
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Try a different filename, document type, or category filter.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setActiveCategory('All');
                }}
                className="mt-4 h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {filteredDocuments.map((doc) => {
              const safeHref = safeDocumentDataUrl(doc.dataUrl);
              const meta = typeMetaByValue.get(doc.type);
              const docTitle = meta?.label ?? 'Supporting document';
              const categoryLabel = meta?.category ?? 'Other';
              const formatLabel = DOCUMENT_FORMAT_LABELS[doc.mimeType] ?? 'FILE';
              const isPdf = doc.mimeType === 'application/pdf';
              const uploadedDate = formatUploadedDate(doc.uploadedAt);

              return (
                <div
                  key={doc.id}
                  className="px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <span
                      aria-hidden="true"
                      className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                        isPdf
                          ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400'
                          : 'bg-emerald-50 dark:bg-emerald-950/40 text-[#1B6E1B] dark:text-[#4ade80]'
                      }`}
                    >
                      {isPdf ? (
                        <FileText className="w-4.5 h-4.5" />
                      ) : (
                        <FileImage className="w-4.5 h-4.5" />
                      )}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {docTitle}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
                        <span className="truncate max-w-[240px]">{doc.name}</span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span>{categoryLabel}</span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span className="font-mono">{formatLabel}</span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatDocumentSize(doc.sizeBytes)}
                        </span>
                        {uploadedDate && (
                          <>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                              ·
                            </span>
                            <span className="whitespace-nowrap">{uploadedDate}</span>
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
                        className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Preview</span>
                      </button>
                    )}

                    {safeHref && (
                      <a
                        href={safeHref}
                        download={doc.name}
                        aria-label={`Download ${doc.name}`}
                        title={`Download ${doc.name}`}
                        className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                    )}

                    {canManage && (
                      <button
                        type="button"
                        onClick={() => setPendingDelete(doc)}
                        aria-label={`Remove ${doc.name}`}
                        title={`Remove ${doc.name}`}
                        className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 hover:border-red-200 dark:hover:border-red-900 hover:bg-red-50/70 dark:hover:bg-red-950/30 inline-flex items-center justify-center transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Right Rail: Record Readiness Checklist */}
      <aside className="lg:col-span-4 lg:sticky lg:top-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                {checklistTitle}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {checklistSubtitle}
              </p>
            </div>
            <span className="font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0">
              {completedChecklistCount} / {checklist.length}
            </span>
          </div>

          <div
            role="progressbar"
            aria-valuenow={completionPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${checklistTitle} progress`}
            className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
          >
            <div
              className="h-full rounded-full bg-[#228B22] dark:bg-[#4ade80] transition-all duration-200"
              style={{ width: `${completionPct}%` }}
            />
          </div>
        </div>

        <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {checklist.map((item) => {
            const canQuickUpload = !item.complete && Boolean(item.uploadType) && canManage && !atLimit;
            return (
              <li
                key={item.id}
                className="px-5 py-3 flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {item.complete ? (
                    <CheckCircle2
                      className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  ) : (
                    <Circle
                      className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                      {item.label}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {item.detail}
                    </p>
                  </div>
                </div>

                {canQuickUpload ? (
                  <button
                    type="button"
                    onClick={() => openUploaderForType(item.uploadType)}
                    className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline underline-offset-4 whitespace-nowrap shrink-0 mt-0.5"
                  >
                    Upload
                  </button>
                ) : (
                  <span
                    className={`text-[11px] whitespace-nowrap shrink-0 mt-0.5 ${
                      item.complete
                        ? 'font-medium text-[#1B6E1B] dark:text-[#4ade80]'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {item.status}
                  </span>
                )}
              </li>
            );
          })}
        </ul>

        <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
          <span>PDF, PNG, JPG, WebP</span>
          <span className="font-mono tabular-nums">Max 2 MB · {maxDocuments} files</span>
        </div>
      </aside>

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
    </div>
  );
}
