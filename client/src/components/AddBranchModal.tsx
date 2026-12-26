import React, { useEffect, useState } from 'react';
import { Crosshair, Loader2, X } from 'lucide-react';
import type { SchoolRecord } from '../../../shared/types.ts';
import { apiFetch } from '../lib/api.ts';
import { useToast } from './ToastProvider.tsx';

export type SchoolOption = SchoolRecord & { campusCount: number };

function suggestCampusCode(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) {
    return words[0].slice(0, 4).toUpperCase();
  }
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

interface AddBranchModalProps {
  open: boolean;
  schools: SchoolOption[];
  initialSchoolId?: string | null;
  onClose: () => void;
  onCreated: () => Promise<void> | void;
}

export function AddBranchModal({
  open,
  schools,
  initialSchoolId,
  onClose,
  onCreated,
}: AddBranchModalProps) {
  const { notify } = useToast();

  const [schoolId, setSchoolId] = useState('');
  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [codeTouched, setCodeTouched] = useState(false);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [landmark, setLandmark] = useState('');
  const [phone, setPhone] = useState('');
  const [poAddress, setPoAddress] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const resolved =
      (initialSchoolId ? schools.find((s) => s.id === initialSchoolId) : undefined) ??
      schools[0] ??
      null;
    setSchoolId(resolved?.id ?? '');
    setBranchName('');
    setBranchCode('');
    setCodeTouched(false);
    setCoords(null);
    setLocating(false);
    setLocationError(null);
    setLandmark('');
    setPhone('');
    setPoAddress('');
  }, [open, initialSchoolId, schools]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const targetSchool = schools.find((s) => s.id === schoolId) ?? schools[0] ?? null;
  if (!targetSchool) return null;
  const willUpgrade = targetSchool.operatingModel === 'STANDALONE';

  const handleCaptureLocation = () => {
    if (!navigator.geolocation) {
      setLocationError('Location services are not supported in this browser.');
      return;
    }
    setLocating(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));
        setCoords({ lat, lng });
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setLocationError(
            'Location permission denied. Allow location access to capture coordinates.'
          );
        } else if (err.code === err.TIMEOUT) {
          setLocationError('Timed out while fetching location. Please try again.');
        } else {
          setLocationError('Unable to determine your current location.');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = branchName.trim();
    const trimmedCode = branchCode.trim().toUpperCase();
    if (!trimmedName || !trimmedCode) {
      notify('error', 'Enter both a branch name and code.');
      return;
    }
    setSubmitting(true);
    let upgradedApplied = false;
    try {
      if (willUpgrade) {
        await apiFetch(`/schools/${targetSchool.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ operatingModel: 'MULTI_CAMPUS' }),
        });
        upgradedApplied = true;
      }
      await apiFetch(`/schools/${targetSchool.id}/campuses`, {
        method: 'POST',
        body: JSON.stringify({
          name: trimmedName,
          code: trimmedCode,
          ...(coords
            ? {
                latitude: coords.lat,
                longitude: coords.lng,
                location: `${coords.lat.toFixed(6)}, ${coords.lng.toFixed(6)}`,
              }
            : {}),
          ...(landmark.trim() ? { nearestLandmark: landmark.trim() } : {}),
          ...(phone.trim() ? { phoneNumber: phone.trim() } : {}),
          ...(poAddress.trim() ? { poAddress: poAddress.trim() } : {}),
        }),
      });
      onClose();
      await onCreated();
      notify(
        'success',
        willUpgrade
          ? `Branch "${trimmedName}" added and ${targetSchool.name} switched to multi-campus.`
          : `Branch "${trimmedName}" added to ${targetSchool.name}.`
      );
    } catch (err) {
      if (upgradedApplied) {
        await onCreated();
      }
      notify('error', err instanceof Error ? err.message : 'Unable to create branch / campus.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-campus-modal-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div>
            <h2
              id="add-campus-modal-title"
              className="font-display text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Add branch / campus
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Create a new branch under {targetSchool.name}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            disabled={submitting}
            onClick={onClose}
            className="p-1.5 -mr-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {schools.length > 1 && (
            <div>
              <label
                htmlFor="campus-school-select"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                School *
              </label>
              <select
                id="campus-school-select"
                value={targetSchool.id}
                onChange={(e) => setSchoolId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
              >
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            </div>
          )}

          {willUpgrade && (
            <div className="rounded-lg border border-[#228B22]/25 bg-[#228B22]/5 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              Adding this branch will automatically switch{' '}
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {targetSchool.name}
              </span>{' '}
              from Standalone to Multi-Campus mode.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2">
              <label
                htmlFor="campus-name-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Branch *
              </label>
              <input
                id="campus-name-input"
                type="text"
                required
                autoFocus
                maxLength={100}
                value={branchName}
                onChange={(e) => {
                  const nextName = e.target.value;
                  setBranchName(nextName);
                  if (!codeTouched) {
                    setBranchCode(suggestCampusCode(nextName));
                  }
                }}
                placeholder="e.g. Westlands Branch"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
              />
            </div>
            <div>
              <label
                htmlFor="campus-code-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Code *
              </label>
              <input
                id="campus-code-input"
                type="text"
                required
                maxLength={24}
                value={branchCode}
                onChange={(e) => {
                  setCodeTouched(true);
                  setBranchCode(e.target.value.toUpperCase());
                }}
                placeholder="e.g. WST"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Location (GPS Coordinates)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={locating || submitting}
                  onClick={handleCaptureLocation}
                  className="h-8 px-3 text-xs font-medium rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/6 transition-colors inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {locating ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Locating…</span>
                    </>
                  ) : (
                    <>
                      <Crosshair className="w-3.5 h-3.5" />
                      <span>{coords ? 'Refresh' : 'Use location'}</span>
                    </>
                  )}
                </button>
                {coords && !locating && (
                  <button
                    type="button"
                    aria-label="Clear coordinates"
                    onClick={() => {
                      setCoords(null);
                      setLocationError(null);
                    }}
                    className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label
                  htmlFor="campus-latitude-input"
                  className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                >
                  Latitude
                </label>
                <input
                  id="campus-latitude-input"
                  type="text"
                  readOnly
                  value={coords ? coords.lat.toFixed(6) : ''}
                  placeholder="Not captured"
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300 placeholder:text-slate-400 placeholder:font-sans focus:outline-none cursor-default"
                />
              </div>
              <div>
                <label
                  htmlFor="campus-longitude-input"
                  className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                >
                  Longitude
                </label>
                <input
                  id="campus-longitude-input"
                  type="text"
                  readOnly
                  value={coords ? coords.lng.toFixed(6) : ''}
                  placeholder="Not captured"
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300 placeholder:text-slate-400 placeholder:font-sans focus:outline-none cursor-default"
                />
              </div>
            </div>
            {locationError ? (
              <p className="text-[11px] text-red-600 dark:text-red-400">{locationError}</p>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Latitude and longitude are captured automatically from your device location and cannot be entered manually.
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="campus-landmark-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Nearest Landmark
            </label>
            <input
              id="campus-landmark-input"
              type="text"
              maxLength={160}
              value={landmark}
              onChange={(e) => setLandmark(e.target.value)}
              placeholder="e.g. Opposite Sarit Centre"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="campus-phone-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Phone Number
              </label>
              <input
                id="campus-phone-input"
                type="tel"
                maxLength={40}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. +254 712 345 678"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
              />
            </div>
            <div>
              <label
                htmlFor="campus-po-address-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                P.O. Address
              </label>
              <input
                id="campus-po-address-input"
                type="text"
                maxLength={160}
                value={poAddress}
                onChange={(e) => setPoAddress(e.target.value)}
                placeholder="e.g. P.O. Box 12345-00100"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {submitting ? 'Adding branch…' : 'Add branch / campus'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
