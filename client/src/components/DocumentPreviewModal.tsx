import React, { useEffect, useRef, useState } from 'react';
import { Download, FileText, Loader2, Printer, X, ZoomIn, ZoomOut } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface DocumentPreviewItem {
  title?: string;
  name: string;
  mimeType: string;
  sizeBytes?: number;
  dataUrl: string;
}

export const DOCUMENT_FORMAT_LABELS: Record<string, string> = {
  'application/pdf': 'PDF',
  'image/png': 'PNG',
  'image/jpeg': 'JPG',
  'image/webp': 'WEBP',
};

const ZOOM_STEPS = [75, 100, 125, 150, 200] as const;
type ZoomStep = (typeof ZOOM_STEPS)[number];

const IMAGE_ZOOM_CLASSES: Record<ZoomStep, string> = {
  75: 'max-w-[75%]',
  100: 'max-w-full',
  125: 'w-[125%] max-w-none',
  150: 'w-[150%] max-w-none',
  200: 'w-[200%] max-w-none',
};

export function formatDocumentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function safeDocumentDataUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return /^data:(application\/pdf|image\/(?:png|jpeg|webp));base64,[A-Za-z0-9+/=]+$/.test(url)
    ? url
    : null;
}

function decodeBase64ToBytes(dataUrl: string): Uint8Array | null {
  const match = /^data:[^;]+;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  try {
    const binary = window.atob(match[1]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function printImageDataUrls(imageUrls: string[], title: string): void {
  const validUrls = imageUrls.filter((u) =>
    /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(u)
  );
  if (validUrls.length === 0) return;

  const iframe = window.document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.className = 'fixed w-0 h-0 border-0 opacity-0 pointer-events-none';
  window.document.body.appendChild(iframe);

  const cleanup = () => {
    window.setTimeout(() => {
      iframe.remove();
    }, 1000);
  };

  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    cleanup();
    return;
  }

  doc.open();
  doc.write('<!doctype html><html><head><meta charset="utf-8"><title></title></head><body></body></html>');
  doc.close();
  doc.title = title;

  const styleEl = doc.createElement('style');
  styleEl.textContent = `
    @page { margin: 8mm; }
    html, body { margin: 0; padding: 0; background: #fff; }
    .page {
      display: flex;
      align-items: center;
      justify-content: center;
      page-break-after: always;
      break-after: page;
    }
    .page:last-child { page-break-after: auto; break-after: auto; }
    img { max-width: 100%; max-height: 98vh; width: auto; height: auto; display: block; }
  `;
  doc.head.appendChild(styleEl);

  const loadPromises = validUrls.map((src) => {
    const wrapper = doc.createElement('div');
    wrapper.className = 'page';
    const img = doc.createElement('img');
    const promise = new Promise<void>((resolve) => {
      img.onload = () => resolve();
      img.onerror = () => resolve();
    });
    img.src = src;
    img.alt = title;
    wrapper.appendChild(img);
    doc.body.appendChild(wrapper);
    return promise;
  });

  void Promise.all(loadPromises).then(() => {
    win.addEventListener('afterprint', cleanup, { once: true });
    win.focus();
    win.print();
    window.setTimeout(cleanup, 60_000);
  });
}

interface DocumentPreviewModalProps {
  document: DocumentPreviewItem | null;
  onClose: () => void;
}

export function DocumentPreviewModal({ document, onClose }: DocumentPreviewModalProps) {
  const safeDataUrl = document ? safeDocumentDataUrl(document.dataUrl) : null;
  const isPdf = document?.mimeType === 'application/pdf';
  const isImage = Boolean(document && /^image\/(png|jpeg|webp)$/.test(document.mimeType));

  const pdfContainerRef = useRef<HTMLDivElement | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfRendering, setPdfRendering] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [zoom, setZoom] = useState<ZoomStep>(100);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    setZoom(100);
    setPdfError(null);
    setPageCount(0);
  }, [document?.dataUrl]);

  useEffect(() => {
    if (!document || !isPdf || !safeDataUrl) {
      setPdfDoc(null);
      setPdfLoading(false);
      return;
    }

    const bytes = decodeBase64ToBytes(safeDataUrl);
    if (!bytes) {
      setPdfDoc(null);
      setPdfError('Unable to decode this PDF file.');
      setPdfLoading(false);
      return;
    }

    let cancelled = false;
    setPdfLoading(true);
    setPdfError(null);

    const loadingTask = pdfjsLib.getDocument({ data: bytes });
    void loadingTask.promise
      .then((docProxy) => {
        if (cancelled) return;
        setPdfDoc(docProxy);
        setPageCount(docProxy.numPages);
      })
      .catch(() => {
        if (!cancelled) {
          setPdfDoc(null);
          setPdfError('Unable to render this PDF. You can still download it below.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setPdfLoading(false);
        }
      });

    return () => {
      cancelled = true;
      void loadingTask.destroy();
    };
  }, [document, isPdf, safeDataUrl]);

  useEffect(() => {
    const container = pdfContainerRef.current;
    if (!isPdf || !pdfDoc || !container) return;

    let cancelled = false;
    const activeTasks: pdfjsLib.RenderTask[] = [];
    setPdfRendering(true);

    const renderAllPages = async () => {
      const containerWidth = Math.max(container.clientWidth - 32, 320);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const zoomFactor = zoom / 100;
      const frag = window.document.createDocumentFragment();

      for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
        if (cancelled) return;
        const page = await pdfDoc.getPage(pageNum);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const fitScale = Math.min(containerWidth / baseViewport.width, 1.8);
        const cssScale = Math.max(fitScale * zoomFactor, 0.5);
        const renderViewport = page.getViewport({ scale: cssScale * dpr });
        const displayViewport = page.getViewport({ scale: cssScale });

        const pageWrap = window.document.createElement('div');
        pageWrap.className = 'flex flex-col items-center gap-1.5';

        const canvas = window.document.createElement('canvas');
        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        canvas.style.width = `${Math.floor(displayViewport.width)}px`;
        canvas.style.height = `${Math.floor(displayViewport.height)}px`;
        canvas.className =
          'block rounded-md border border-slate-200 dark:border-slate-700 bg-white shadow-sm';

        const ctx = canvas.getContext('2d');
        if (!ctx) continue;

        const task = page.render({
          canvas,
          canvasContext: ctx,
          viewport: renderViewport,
        });
        activeTasks.push(task);
        await task.promise;
        if (cancelled) return;

        pageWrap.appendChild(canvas);

        if (pdfDoc.numPages > 1) {
          const caption = window.document.createElement('span');
          caption.className = 'font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400';
          caption.textContent = `Page ${pageNum} of ${pdfDoc.numPages}`;
          pageWrap.appendChild(caption);
        }

        frag.appendChild(pageWrap);
      }

      if (!cancelled) {
        container.replaceChildren(frag);
      }
    };

    void renderAllPages()
      .catch((err: unknown) => {
        if (
          !cancelled &&
          !(err instanceof Error && err.name === 'RenderingCancelledException')
        ) {
          setPdfError('Unable to render one or more PDF pages. Try downloading the file instead.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setPdfRendering(false);
        }
      });

    return () => {
      cancelled = true;
      for (const task of activeTasks) {
        task.cancel();
      }
    };
  }, [isPdf, pdfDoc, zoom]);

  useEffect(() => {
    if (!document) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [document, onClose]);

  if (!document) return null;

  const formatLabel = DOCUMENT_FORMAT_LABELS[document.mimeType] ?? 'FILE';
  const heading = document.title?.trim() || document.name;
  const zoomIndex = ZOOM_STEPS.indexOf(zoom);
  const canZoomOut = zoomIndex > 0;
  const canZoomIn = zoomIndex < ZOOM_STEPS.length - 1;
  const canPrint = Boolean(safeDataUrl && (isImage || (isPdf && pdfDoc && !pdfError)));

  const handlePrint = async () => {
    if (!safeDataUrl || printing) return;
    setPrinting(true);
    try {
      if (isImage) {
        printImageDataUrls([safeDataUrl], heading);
        return;
      }
      if (isPdf && pdfDoc) {
        const pageImages: string[] = [];
        for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
          const page = await pdfDoc.getPage(pageNum);
          const viewport = page.getViewport({ scale: 2 });
          const canvas = window.document.createElement('canvas');
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;
          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          pageImages.push(canvas.toDataURL('image/png'));
        }
        printImageDataUrls(pageImages, heading);
      }
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 sm:p-6 bg-slate-950/65 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="document-preview-modal-title"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-2xl animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 sm:px-6 py-4 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span
              aria-hidden="true"
              className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-[#1B6E1B] dark:text-[#4ade80] flex items-center justify-center shrink-0"
            >
              <FileText className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2
                id="document-preview-modal-title"
                className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
              >
                {heading}
              </h2>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500 dark:text-slate-400 min-w-0">
                <span className="truncate">{document.name}</span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600 shrink-0">
                  ·
                </span>
                <span className="font-mono uppercase shrink-0">{formatLabel}</span>
                {typeof document.sizeBytes === 'number' && (
                  <>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600 shrink-0">
                      ·
                    </span>
                    <span className="font-mono tabular-nums shrink-0">
                      {formatDocumentSize(document.sizeBytes)}
                    </span>
                  </>
                )}
                {isPdf && pageCount > 0 && (
                  <>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600 shrink-0">
                      ·
                    </span>
                    <span className="font-mono tabular-nums shrink-0">
                      {pageCount} {pageCount === 1 ? 'page' : 'pages'}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {safeDataUrl && (isImage || (isPdf && pageCount > 0)) && (
              <div className="hidden sm:flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
                <button
                  type="button"
                  disabled={!canZoomOut}
                  onClick={() => canZoomOut && setZoom(ZOOM_STEPS[zoomIndex - 1])}
                  aria-label="Zoom out"
                  className="w-8 h-8 inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300 border-x border-slate-200 dark:border-slate-700 select-none">
                  {zoom}%
                </span>
                <button
                  type="button"
                  disabled={!canZoomIn}
                  onClick={() => canZoomIn && setZoom(ZOOM_STEPS[zoomIndex + 1])}
                  aria-label="Zoom in"
                  className="w-8 h-8 inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <button
              type="button"
              aria-label="Close document preview"
              onClick={onClose}
              className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-[260px] overflow-auto bg-slate-100/80 dark:bg-slate-950 p-4 sm:p-6">
          {!safeDataUrl ? (
            <div className="max-w-sm mx-auto text-center py-14 space-y-2">
              <FileText className="w-8 h-8 mx-auto text-slate-400" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Preview unavailable
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                This file format or payload cannot be previewed safely.
              </p>
            </div>
          ) : isImage ? (
            <div className="min-h-full flex items-center justify-center">
              <img
                src={safeDataUrl}
                alt={document.name}
                className={`${IMAGE_ZOOM_CLASSES[zoom]} max-h-[68vh] h-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 object-contain shadow-sm`}
              />
            </div>
          ) : isPdf ? (
            <div className="relative w-full">
              {(pdfLoading || (pdfRendering && pageCount === 0)) && (
                <div className="flex flex-col items-center justify-center py-16 gap-2.5 text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin text-[#228B22]" />
                  <span className="text-xs font-medium">Rendering PDF preview…</span>
                </div>
              )}
              {pdfError && !pdfLoading && (
                <div className="max-w-sm mx-auto text-center py-14 space-y-2">
                  <FileText className="w-8 h-8 mx-auto text-slate-400" aria-hidden="true" />
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    Unable to render PDF preview
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{pdfError}</p>
                </div>
              )}
              <div
                ref={pdfContainerRef}
                className={`flex flex-col items-center gap-5 w-full ${
                  pdfLoading || pdfError ? 'hidden' : ''
                }`}
              />
            </div>
          ) : (
            <div className="max-w-sm mx-auto text-center py-14 space-y-2">
              <FileText className="w-8 h-8 mx-auto text-slate-400" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Unsupported file format
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                You can download this file to open it on your device.
              </p>
            </div>
          )}
        </div>

        <div className="px-5 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            {safeDataUrl && (
              <>
                <button
                  type="button"
                  disabled={!canPrint || printing}
                  onClick={() => void handlePrint()}
                  className="h-9 px-3.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  {printing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Printer className="w-3.5 h-3.5" />
                  )}
                  <span>{printing ? 'Preparing…' : 'Print'}</span>
                </button>
                <a
                  href={safeDataUrl}
                  download={document.name}
                  className="h-9 px-3.5 text-xs font-medium rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </a>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#228B22]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
