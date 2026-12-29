import React, { useCallback, useEffect, useRef, useState } from 'react';
import Cropper, { type Area, type Point } from 'react-easy-crop';
import {
  CheckCircle2,
  Eraser,
  Loader2,
  PenTool,
  RotateCcw,
  ShieldCheck,
  ShieldOff,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { PAGE_HEADER_PRIMARY_BTN, PAGE_HEADER_SECONDARY_BTN } from './PageHeader.tsx';
import { useToast } from './ToastProvider.tsx';
import { apiFetch, apiFetchBlob } from '../lib/api.ts';

type CaptureMode = 'upload' | 'draw';

interface SignatureSummaryView {
  id: string;
  schoolId: string;
  campusId: string | null;
  userId: string;
  sha256Hex: string;
  width: number;
  height: number;
  sizeBytes: number;
  threshold: number;
  source: 'upload' | 'draw';
  status: 'active' | 'rotated' | 'revoked';
  previewEndpoint: string;
  createdAt: string;
  supersededAt: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
}

const THRESHOLD_MIN = 150;
const THRESHOLD_MAX = 230;
const THRESHOLD_DEFAULT = 195;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

async function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read the selected image.'));
    img.src = src;
  });
}

async function renderCroppedPngDataUrl(imageSrc: string, pixelCrop: Area): Promise<string> {
  const image = await loadImageElement(imageSrc);
  const canvas = document.createElement('canvas');
  const targetW = Math.max(1, Math.min(1200, Math.round(pixelCrop.width)));
  const targetH = Math.max(1, Math.min(400, Math.round(pixelCrop.height)));
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(
    image,
    pixelCrop.x,
    pixelCrop.y,
    pixelCrop.width,
    pixelCrop.height,
    0,
    0,
    targetW,
    targetH
  );
  return canvas.toDataURL('image/png');
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface StrokePoint {
  x: number;
  y: number;
}

interface Stroke {
  width: number;
  points: StrokePoint[];
}

export function SignatureStudio() {
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const currentStrokeRef = useRef<Stroke | null>(null);

  const [mode, setMode] = useState<CaptureMode>('upload');
  const [loading, setLoading] = useState(true);
  const [activeSig, setActiveSig] = useState<SignatureSummaryView | null>(null);
  const [history, setHistory] = useState<SignatureSummaryView[]>([]);
  const [activeImageUrl, setActiveImageUrl] = useState<string | null>(null);

  // Cropper state
  const [sourceImageUrl, setSourceImageUrl] = useState<string | null>(null);
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);

  // Draw canvas state
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [penWidth, setPenWidth] = useState<number>(3.2);

  // Shared preview & threshold state
  const [rawPngDataUrl, setRawPngDataUrl] = useState<string | null>(null);
  const [threshold, setThreshold] = useState<number>(THRESHOLD_DEFAULT);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Revoke dialog state
  const [revokeTarget, setRevokeTarget] = useState<SignatureSummaryView | null>(null);
  const [revoking, setRevoking] = useState(false);

  const revokeObjectUrl = (url: string | null) => {
    if (url) URL.revokeObjectURL(url);
  };

  // Load authenticated private signature bytes via blob URL (never public URLs)
  const loadPrivateImage = useCallback(async (sig: SignatureSummaryView | null) => {
    if (!sig) {
      setActiveImageUrl((prev) => {
        revokeObjectUrl(prev);
        return null;
      });
      return;
    }
    try {
      const { blob } = await apiFetchBlob(`/v1/signatures/${encodeURIComponent(sig.id)}/image`);
      const nextUrl = URL.createObjectURL(blob);
      setActiveImageUrl((prev) => {
        revokeObjectUrl(prev);
        return nextUrl;
      });
    } catch {
      setActiveImageUrl((prev) => {
        revokeObjectUrl(prev);
        return null;
      });
    }
  }, []);

  const fetchSignatures = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        active: SignatureSummaryView | null;
        history: SignatureSummaryView[];
      }>('/v1/signatures/me');
      setActiveSig(res.active);
      setHistory(res.history);
      await loadPrivateImage(res.active);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load signature records.');
    } finally {
      setLoading(false);
    }
  }, [loadPrivateImage, notify]);

  useEffect(() => {
    void fetchSignatures();
  }, [fetchSignatures]);

  useEffect(() => {
    return () => {
      setActiveImageUrl((prev) => {
        revokeObjectUrl(prev);
        return null;
      });
      setPreviewBlobUrl((prev) => {
        revokeObjectUrl(prev);
        return null;
      });
      setSourceImageUrl((prev) => {
        revokeObjectUrl(prev);
        return null;
      });
    };
  }, []);

  // Re-rasterize cropped image whenever crop region changes in upload mode
  useEffect(() => {
    if (mode !== 'upload' || !sourceImageUrl || !croppedAreaPixels) return;
    let cancelled = false;
    void renderCroppedPngDataUrl(sourceImageUrl, croppedAreaPixels)
      .then((dataUrl) => {
        if (!cancelled) setRawPngDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setPreviewError('Could not crop the selected image.');
      });
    return () => {
      cancelled = true;
    };
  }, [mode, sourceImageUrl, croppedAreaPixels]);

  // Redraw HTML5 canvas strokes cleanly
  const redrawCanvas = useCallback((list: Stroke[]) => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
    for (const stroke of list) {
      if (stroke.points.length === 0) continue;
      ctx.lineWidth = stroke.width;
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      if (stroke.points.length === 1) {
        ctx.lineTo(stroke.points[0].x + 0.1, stroke.points[0].y + 0.1);
      } else {
        for (let i = 1; i < stroke.points.length; i++) {
          ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
        }
      }
      ctx.stroke();
    }
  }, []);

  useEffect(() => {
    if (mode === 'draw') {
      redrawCanvas(strokes);
    }
  }, [mode, strokes, redrawCanvas]);

  const exportDrawnPng = useCallback((list: Stroke[]) => {
    if (list.length === 0) {
      setRawPngDataUrl(null);
      return;
    }
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    setRawPngDataUrl(canvas.toDataURL('image/png'));
  }, []);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
    const canvas = drawCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const pt = getCanvasPoint(e);
    currentStrokeRef.current = { width: penWidth * 2, points: [pt] };
    redrawCanvas([...strokes, currentStrokeRef.current]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !currentStrokeRef.current) return;
    const pt = getCanvasPoint(e);
    currentStrokeRef.current.points.push(pt);
    redrawCanvas([...strokes, currentStrokeRef.current]);
  };

  const handlePointerUp = () => {
    if (!isDrawingRef.current || !currentStrokeRef.current) return;
    isDrawingRef.current = false;
    const completed = currentStrokeRef.current;
    currentStrokeRef.current = null;
    const nextStrokes = [...strokes, completed];
    setStrokes(nextStrokes);
    redrawCanvas(nextStrokes);
    exportDrawnPng(nextStrokes);
  };

  const handleUndoStroke = () => {
    const next = strokes.slice(0, -1);
    setStrokes(next);
    redrawCanvas(next);
    exportDrawnPng(next);
  };

  const handleClearCanvas = () => {
    setStrokes([]);
    redrawCanvas([]);
    setRawPngDataUrl(null);
    setPreviewError(null);
    setPreviewBlobUrl((prev) => {
      revokeObjectUrl(prev);
      return null;
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!ALLOWED_TYPES.has(file.type)) {
      notify('error', 'Choose a PNG, JPEG, or WebP signature image.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      notify('error', 'Image must be 5 MB or smaller.');
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    setSourceImageUrl((prev) => {
      revokeObjectUrl(prev);
      return nextUrl;
    });
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setCroppedAreaPixels(null);
    setPreviewError(null);
  };

  // Debounced call to authenticated POST /api/v1/signatures/preview with Cache-Control: private, no-store
  useEffect(() => {
    if (!rawPngDataUrl) {
      setPreviewBlobUrl((prev) => {
        revokeObjectUrl(prev);
        return null;
      });
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setPreviewBusy(true);
      setPreviewError(null);
      void apiFetchBlob('/v1/signatures/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: rawPngDataUrl,
          threshold,
        }),
      })
        .then(({ blob }) => {
          if (cancelled) return;
          const nextUrl = URL.createObjectURL(blob);
          setPreviewBlobUrl((prev) => {
            revokeObjectUrl(prev);
            return nextUrl;
          });
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setPreviewBlobUrl((prev) => {
            revokeObjectUrl(prev);
            return null;
          });
          setPreviewError(err instanceof Error ? err.message : 'Preview failed.');
        })
        .finally(() => {
          if (!cancelled) setPreviewBusy(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [rawPngDataUrl, threshold]);

  const handleSaveSignature = async () => {
    if (!rawPngDataUrl) {
      notify('error', mode === 'upload' ? 'Upload and crop a signature image first.' : 'Draw your signature first.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{
        signature: SignatureSummaryView;
        rotatedSignatureId: string | null;
      }>('/v1/signatures', {
        method: 'POST',
        body: JSON.stringify({
          imageBase64: rawPngDataUrl,
          threshold,
          source: mode,
        }),
      });
      notify(
        'success',
        res.rotatedSignatureId
          ? 'Signature rotated. Past receipts and report cards keep their original signature ID.'
          : 'Active signature saved securely.'
      );
      setRawPngDataUrl(null);
      setSourceImageUrl((prev) => {
        revokeObjectUrl(prev);
        return null;
      });
      setStrokes([]);
      await fetchSignatures();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save signature.');
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeConfirm = async (reason?: string) => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      await apiFetch(`/v1/signatures/${encodeURIComponent(revokeTarget.id)}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason?.trim() || undefined }),
      });
      notify('success', 'Signature revoked and logged. Historical documents remain intact.');
      setRevokeTarget(null);
      await fetchSignatures();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to revoke signature.');
    } finally {
      setRevoking(false);
    }
  };

  const onModeSwitch = (nextMode: CaptureMode) => {
    setMode(nextMode);
    setRawPngDataUrl(null);
    setPreviewError(null);
    setPreviewBlobUrl((prev) => {
      revokeObjectUrl(prev);
      return null;
    });
  };

  return (
    <div className="space-y-6">
      {/* Current active signature card */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#1B6E1B]" />
              <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
                Active Official Signature
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              Stored privately with zero public URLs. Previews stream authenticated with{' '}
              <span className="font-mono">Cache-Control: private, no-store</span>.
            </p>
          </div>
          {activeSig && (
            <button
              type="button"
              onClick={() => setRevokeTarget(activeSig)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-900 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50"
            >
              <ShieldOff className="w-3.5 h-3.5" />
              <span>Revoke Signature</span>
            </button>
          )}
        </div>

        {loading ? (
          <div className="mt-5 flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading signature status...
          </div>
        ) : activeSig ? (
          <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-5 items-center">
            <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 h-28 flex items-center justify-center p-4">
              {activeImageUrl ? (
                <img
                  src={activeImageUrl}
                  alt="Active staff signature"
                  className="max-h-20 max-w-full object-contain dark:invert"
                />
              ) : (
                <span className="text-xs text-slate-400">Preview unavailable</span>
              )}
            </div>
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Signature ID</dt>
                <dd className="font-mono text-slate-900 dark:text-slate-100 truncate max-w-[240px]">
                  {activeSig.id}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">SHA-256</dt>
                <dd className="font-mono text-slate-700 dark:text-slate-300" title={activeSig.sha256Hex}>
                  {activeSig.sha256Hex.slice(0, 20)}...
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Capture / Threshold</dt>
                <dd className="font-mono text-slate-700 dark:text-slate-300">
                  {activeSig.source} · {activeSig.threshold}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">Uploaded</dt>
                <dd className="text-slate-700 dark:text-slate-300">{formatDate(activeSig.createdAt)}</dd>
              </div>
            </dl>
          </div>
        ) : (
          <div className="mt-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 text-xs text-slate-600 dark:text-slate-300">
            No active signature uploaded yet. Upload and crop a scan below or draw directly using the canvas pad.
          </div>
        )}
      </section>

      {/* Capture studio */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
              {activeSig ? 'Rotate Official Signature' : 'Capture Official Signature'}
            </h2>
            <p className="text-xs text-slate-500">
              Past receipts and published report cards keep their original pinned{' '}
              <span className="font-mono">signatureId</span>.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Signature capture method"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'upload'}
              onClick={() => onModeSwitch('upload')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                mode === 'upload'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload &amp; Crop</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'draw'}
              onClick={() => onModeSwitch('draw')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                mode === 'draw'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
              <span>Draw Signature</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left: Cropper or Canvas */}
          <div className="space-y-3">
            {mode === 'upload' ? (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
                {sourceImageUrl ? (
                  <div className="space-y-3">
                    <div className="relative h-56 w-full rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-900">
                      <Cropper
                        image={sourceImageUrl}
                        crop={crop}
                        zoom={zoom}
                        aspect={3}
                        onCropChange={setCrop}
                        onZoomChange={setZoom}
                        onCropComplete={(_area, areaPixels) => setCroppedAreaPixels(areaPixels)}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-4 text-xs">
                      <label className="flex items-center gap-2 flex-1">
                        <span className="text-slate-500 shrink-0">Zoom</span>
                        <input
                          type="range"
                          min={1}
                          max={3}
                          step={0.05}
                          value={zoom}
                          onChange={(e) => setZoom(Number(e.target.value))}
                          className="w-full accent-[#228B22]"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className={PAGE_HEADER_SECONDARY_BTN}
                      >
                        Change File
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full h-56 rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-[#228B22] bg-slate-50 dark:bg-slate-950/60 flex flex-col items-center justify-center gap-2 text-xs text-slate-600 dark:text-slate-300 transition-colors"
                  >
                    <Upload className="w-6 h-6 text-[#1B6E1B]" />
                    <span className="font-semibold">Click to upload signature image</span>
                    <span className="text-[11px] text-slate-500">
                      PNG, JPEG, or WebP on white paper · cropped automatically to 3:1
                    </span>
                  </button>
                )}
              </>
            ) : (
              <div className="space-y-3">
                <div className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white overflow-hidden">
                  <canvas
                    ref={drawCanvasRef}
                    width={900}
                    height={300}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    className="w-full h-48 cursor-crosshair touch-none block"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500">Pen</span>
                    {[2, 3.2, 4.8].map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setPenWidth(w)}
                        className={`px-2 py-1 rounded border text-[11px] font-mono ${
                          penWidth === w
                            ? 'border-[#1B6E1B] bg-[#228B22]/10 text-[#1B6E1B] font-semibold'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {w}px
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={strokes.length === 0}
                      onClick={handleUndoStroke}
                      className={PAGE_HEADER_SECONDARY_BTN}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Undo</span>
                    </button>
                    <button
                      type="button"
                      disabled={strokes.length === 0}
                      onClick={handleClearCanvas}
                      className={PAGE_HEADER_SECONDARY_BTN}
                    >
                      <Eraser className="w-3.5 h-3.5" />
                      <span>Clear</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right: Threshold slider (150-230) & live /preview output */}
          <div className="space-y-4 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#1B6E1B]" />
                  Background Removal Threshold
                </span>
                <span className="font-mono font-semibold text-[#1B6E1B]">{threshold}</span>
              </div>
              <input
                type="range"
                min={THRESHOLD_MIN}
                max={THRESHOLD_MAX}
                step={1}
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value))}
                className="w-full accent-[#228B22]"
              />
              <div className="flex justify-between text-[11px] font-mono text-slate-500">
                <span>150 (darker ink only)</span>
                <span>230 (keep faint strokes)</span>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>Processed transparent preview (/preview)</span>
                  {previewBusy && (
                    <span className="inline-flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" /> Processing...
                    </span>
                  )}
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white h-32 flex items-center justify-center p-4">
                  {previewBlobUrl ? (
                    <img
                      src={previewBlobUrl}
                      alt="Processed signature preview"
                      className="max-h-24 max-w-full object-contain"
                    />
                  ) : previewError ? (
                    <p className="text-xs text-rose-600 text-center">{previewError}</p>
                  ) : (
                    <p className="text-xs text-slate-400 text-center">
                      Upload or draw a signature to preview transparent ink extraction.
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={saving || previewBusy || !rawPngDataUrl || Boolean(previewError)}
                onClick={() => void handleSaveSignature()}
                className={PAGE_HEADER_PRIMARY_BTN}
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>{saving ? 'Saving...' : activeSig ? 'Save & Rotate Signature' : 'Save Active Signature'}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Immutable history */}
      {history.length > 0 && (
        <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-slate-100">
              Signature History &amp; Audit Fingerprint
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] uppercase text-slate-500">
                  <th className="py-2.5 px-6">Status</th>
                  <th className="py-2.5 px-3">Signature ID</th>
                  <th className="py-2.5 px-3">SHA-256</th>
                  <th className="py-2.5 px-3">Created</th>
                  <th className="py-2.5 px-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {history.map((item) => (
                  <tr key={item.id}>
                    <td className="py-3 px-6 font-semibold capitalize">
                      {item.status === 'active' ? (
                        <span className="text-emerald-700 dark:text-emerald-400">Active</span>
                      ) : item.status === 'revoked' ? (
                        <span className="text-rose-600 dark:text-rose-400">Revoked</span>
                      ) : (
                        <span className="text-slate-600 dark:text-slate-400">Rotated</span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                      {item.id}
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-500" title={item.sha256Hex}>
                      {item.sha256Hex.slice(0, 16)}...
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                      {formatDate(item.createdAt)}
                    </td>
                    <td className="py-3 px-6 text-right">
                      {item.status !== 'revoked' ? (
                        <button
                          type="button"
                          onClick={() => setRevokeTarget(item)}
                          className="inline-flex items-center gap-1 text-rose-600 hover:underline font-medium"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Revoke</span>
                        </button>
                      ) : (
                        <span className="text-slate-400">
                          {item.revokeReason ? item.revokeReason : 'Revoked'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Revoke Official Signature"
        description="This records a SIGNATURE_REVOKED audit event. Already issued receipts and published report cards will keep their immutable pinned signatureId."
        confirmLabel={revoking ? 'Revoking...' : 'Revoke Signature'}
        destructive
        busy={revoking}
        showReason
        reasonLabel="Reason"
        reasonPlaceholder="e.g., Signature compromised or replaced"
        reasonRequired={false}
        reasonMaxLength={300}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={(reason) => void handleRevokeConfirm(reason)}
      />
    </div>
  );
}
