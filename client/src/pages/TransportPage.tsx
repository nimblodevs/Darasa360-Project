import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bus,
  CheckCircle2,
  Clock,
  MapPin,
  Plus,
  Route as RouteIcon,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { DatePicker, TimePicker } from '../components/ui/index.ts';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type TransportTab = 'routes' | 'vehicles' | 'subscriptions' | 'trips' | 'compliance';

interface VehicleRecord {
  id: string;
  campusId: string;
  registrationNumber: string;
  makeModel: string | null;
  capacity: number;
  driverStaffId: string | null;
  driverName: string | null;
  minderStaffId: string | null;
  minderName: string | null;
  psvInsuranceExpiry: string | null;
  ntsaInspectionExpiry: string | null;
  speedGovernorCertExpiry: string | null;
  tlbLicenseExpiry: string | null;
  status: 'ACTIVE' | 'MAINTENANCE' | 'RETIRED';
}

interface RouteStop {
  id: string;
  stopOrder: number;
  stopName: string;
  scheduledTime: string | null;
}

interface RouteWithStops {
  id: string;
  campusId: string;
  name: string;
  code: string | null;
  vehicleId: string | null;
  vehicleRegistration: string | null;
  driverName: string | null;
  minderName: string | null;
  direction: 'MORNING_PICKUP' | 'EVENING_DROP' | 'BOTH';
  termlyFeeCents: number;
  voteheadCode: string;
  isActive: boolean;
  activeSubscribersCount: number;
  stops: RouteStop[];
}

interface SubscriptionRecord {
  id: string;
  studentId: string;
  studentName: string;
  admissionNumber: string;
  routeId: string;
  routeName: string;
  stopId: string | null;
  stopName: string | null;
  termLabel: string;
  subscriptionType: 'ONE_WAY_MORNING' | 'ONE_WAY_EVENING' | 'TWO_WAY';
  feeCents: number;
  status: 'ACTIVE' | 'PAUSED' | 'CANCELLED';
  financeBilledInvoiceId: string | null;
}

interface TripRecord {
  id: string;
  routeId: string;
  routeName: string;
  vehicleRegistration: string | null;
  tripDate: string;
  direction: 'MORNING' | 'EVENING';
  status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  gateDepartureAt: string | null;
  gateArrivalAt: string | null;
}

interface BoardingLogRecord {
  id: string;
  tripId: string;
  studentId: string;
  studentName: string;
  admissionNumber: string;
  stopName: string | null;
  status: 'PENDING' | 'BOARDED' | 'ALIGHTED' | 'ABSENT' | 'HANDED_OVER';
  receivedByName: string | null;
  verifiedAuthorizedPickup: boolean;
  updatedAt: string;
}

interface ComplianceAlert {
  vehicleId: string;
  registrationNumber: string;
  certificateType: string;
  label: string;
  expiryDate: string;
  daysRemaining: number;
  severity: 'EXPIRED' | 'EXPIRING_SOON';
}

interface StudentOption {
  id: string;
  firstName: string;
  lastName: string;
  admissionNumber: string;
}

interface StaffOption {
  id: string;
  fullName: string;
}

function formatKes(cents: number): string {
  return `KES ${(cents / 100).toLocaleString('en-KE', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function formatTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' });
}

const VALID_TABS: TransportTab[] = ['routes', 'vehicles', 'subscriptions', 'trips', 'compliance'];

export function TransportPage() {
  const { activeContext, hasPermission } = useAuth();
  const { search, navigate } = useRouter();
  const { notify } = useToast();
  const schoolId = activeContext?.schoolId ?? '';

  const canManage = hasPermission('transport.manage');
  const canOperate = hasPermission('transport.trip.operate') || canManage;

  const currentTab = useMemo<TransportTab>(() => {
    const raw = new URLSearchParams(search).get('tab') as TransportTab | null;
    return raw && VALID_TABS.includes(raw) ? raw : 'routes';
  }, [search]);

  const setTab = (tab: TransportTab) => {
    navigate(`/app/transport?tab=${tab}`, true);
  };

  const [loading, setLoading] = useState(false);
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [routes, setRoutes] = useState<RouteWithStops[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [alerts, setAlerts] = useState<ComplianceAlert[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [staff, setStaff] = useState<StaffOption[]>([]);

  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [manifest, setManifest] = useState<{ trip: TripRecord; manifest: BoardingLogRecord[] } | null>(null);

  // Modals
  const [showVehicleModal, setShowVehicleModal] = useState(false);
  const [showRouteModal, setShowRouteModal] = useState(false);
  const [showSubModal, setShowSubModal] = useState(false);
  const [showTripModal, setShowTripModal] = useState(false);
  const [handoverTarget, setHandoverTarget] = useState<BoardingLogRecord | null>(null);
  const [handoverName, setHandoverName] = useState('');
  const [handoverId, setHandoverId] = useState('');

  // Form states
  const [vehicleForm, setVehicleForm] = useState({
    registrationNumber: '',
    makeModel: '',
    capacity: 33,
    driverStaffId: '',
    minderStaffId: '',
    psvInsuranceExpiry: '',
    ntsaInspectionExpiry: '',
    speedGovernorCertExpiry: '',
    tlbLicenseExpiry: '',
  });
  const [routeForm, setRouteForm] = useState({
    name: '',
    code: '',
    vehicleId: '',
    direction: 'BOTH' as 'MORNING_PICKUP' | 'EVENING_DROP' | 'BOTH',
    termlyFeeKes: 12000,
    firstStopName: '',
    firstStopTime: '06:30',
  });
  const [subForm, setSubForm] = useState({
    studentId: '',
    routeId: '',
    stopId: '',
    subscriptionType: 'TWO_WAY' as 'ONE_WAY_MORNING' | 'ONE_WAY_EVENING' | 'TWO_WAY',
    termLabel: `Term 1 ${new Date().getFullYear()}`,
  });
  const [tripForm, setTripForm] = useState({
    routeId: '',
    tripDate: new Date().toISOString().slice(0, 10),
    direction: 'MORNING' as 'MORNING' | 'EVENING',
  });

  const loadAll = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    try {
      const [vRes, rRes, sRes, tRes, aRes, stRes, sfRes] = await Promise.all([
        apiFetch<{ vehicles: VehicleRecord[] }>(`/v1/transport/schools/${schoolId}/vehicles`),
        apiFetch<{ routes: RouteWithStops[] }>(`/v1/transport/schools/${schoolId}/routes`),
        apiFetch<{ subscriptions: SubscriptionRecord[] }>(`/v1/transport/schools/${schoolId}/subscriptions`),
        apiFetch<{ trips: TripRecord[] }>(`/v1/transport/schools/${schoolId}/trips`),
        apiFetch<{ alerts: ComplianceAlert[] }>(`/v1/transport/schools/${schoolId}/compliance/expiring?days=30`),
        apiFetch<{ items: StudentOption[] }>(`/schools/${schoolId}/students`).catch(() => ({ items: [] as StudentOption[] })),
        apiFetch<{ staff: StaffOption[] }>(`/schools/${schoolId}/staff`).catch(() => ({ staff: [] as StaffOption[] })),
      ]);
      setVehicles(Array.isArray(vRes.vehicles) ? vRes.vehicles : []);
      setRoutes(Array.isArray(rRes.routes) ? rRes.routes : []);
      setSubscriptions(Array.isArray(sRes.subscriptions) ? sRes.subscriptions : []);
      setTrips(Array.isArray(tRes.trips) ? tRes.trips : []);
      setAlerts(Array.isArray(aRes.alerts) ? aRes.alerts : []);
      setStudents(Array.isArray(stRes.items) ? stRes.items : []);
      setStaff(Array.isArray(sfRes.staff) ? sfRes.staff : []);
      if (Array.isArray(tRes.trips) && tRes.trips.length > 0 && !selectedTripId) {
        setSelectedTripId(tRes.trips[0].id);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load transport data.');
    } finally {
      setLoading(false);
    }
  }, [schoolId, notify, selectedTripId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const loadManifest = useCallback(
    async (tripId: string) => {
      if (!schoolId) return;
      try {
        const res = await apiFetch<{ trip: TripRecord; manifest?: BoardingLogRecord[]; boardingLogs?: BoardingLogRecord[] }>(
          `/v1/transport/schools/${schoolId}/trips/${tripId}/manifest`
        );
        setManifest({
          trip: res.trip,
          manifest: Array.isArray(res.manifest) ? res.manifest : Array.isArray(res.boardingLogs) ? res.boardingLogs : [],
        });
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Failed to load trip manifest.');
      }
    },
    [schoolId, notify]
  );

  useEffect(() => {
    if (currentTab === 'trips' && selectedTripId) {
      void loadManifest(selectedTripId);
    }
  }, [currentTab, selectedTripId, loadManifest]);

  const handleCreateVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/v1/transport/schools/${schoolId}/vehicles`, {
        method: 'POST',
        body: JSON.stringify({
          registrationNumber: vehicleForm.registrationNumber,
          makeModel: vehicleForm.makeModel || null,
          capacity: Number(vehicleForm.capacity),
          driverStaffId: vehicleForm.driverStaffId || null,
          minderStaffId: vehicleForm.minderStaffId || null,
          psvInsuranceExpiry: vehicleForm.psvInsuranceExpiry || null,
          ntsaInspectionExpiry: vehicleForm.ntsaInspectionExpiry || null,
          speedGovernorCertExpiry: vehicleForm.speedGovernorCertExpiry || null,
          tlbLicenseExpiry: vehicleForm.tlbLicenseExpiry || null,
        }),
      });
      notify('success', 'Vehicle added to fleet.');
      setShowVehicleModal(false);
      setVehicleForm({
        registrationNumber: '',
        makeModel: '',
        capacity: 33,
        driverStaffId: '',
        minderStaffId: '',
        psvInsuranceExpiry: '',
        ntsaInspectionExpiry: '',
        speedGovernorCertExpiry: '',
        tlbLicenseExpiry: '',
      });
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not add vehicle.');
    }
  };

  const handleCreateRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/v1/transport/schools/${schoolId}/routes`, {
        method: 'POST',
        body: JSON.stringify({
          name: routeForm.name,
          code: routeForm.code || null,
          vehicleId: routeForm.vehicleId || null,
          direction: routeForm.direction,
          termlyFeeCents: Math.round(Number(routeForm.termlyFeeKes) * 100),
          stops: routeForm.firstStopName
            ? [{ stopOrder: 1, stopName: routeForm.firstStopName, scheduledTime: routeForm.firstStopTime || null }]
            : [],
        }),
      });
      notify('success', 'Transport route created.');
      setShowRouteModal(false);
      setRouteForm({ name: '', code: '', vehicleId: '', direction: 'BOTH', termlyFeeKes: 12000, firstStopName: '', firstStopTime: '06:30' });
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not create route.');
    }
  };

  const handleCreateSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/v1/transport/schools/${schoolId}/subscriptions`, {
        method: 'POST',
        body: JSON.stringify({
          studentId: subForm.studentId,
          routeId: subForm.routeId,
          stopId: subForm.stopId || null,
          subscriptionType: subForm.subscriptionType,
          termLabel: subForm.termLabel,
        }),
      });
      notify('success', 'Subscription activated and transport votehead posted to finance.');
      setShowSubModal(false);
      setSubForm({ studentId: '', routeId: '', stopId: '', subscriptionType: 'TWO_WAY', termLabel: subForm.termLabel });
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not subscribe student.');
    }
  };

  const handleStartTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ trip: TripRecord }>(`/v1/transport/schools/${schoolId}/trips/start`, {
        method: 'POST',
        body: JSON.stringify(tripForm),
      });
      notify('success', 'Daily trip started with route manifest.');
      setShowTripModal(false);
      setSelectedTripId(res.trip.id);
      await loadAll();
      await loadManifest(res.trip.id);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not start trip.');
    }
  };

  const handleGateLog = async (tripId: string, event: 'DEPARTURE' | 'ARRIVAL') => {
    try {
      await apiFetch(`/v1/transport/schools/${schoolId}/trips/${tripId}/gate-log`, {
        method: 'POST',
        body: JSON.stringify({ event }),
      });
      notify('success', `Bus gate ${event.toLowerCase()} logged.`);
      await loadAll();
      await loadManifest(tripId);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not log gate movement.');
    }
  };

  const handleBoardingStatus = async (
    tripId: string,
    studentId: string,
    status: BoardingLogRecord['status'],
    extra?: { receivedByName?: string; receivedByNationalId?: string }
  ) => {
    try {
      await apiFetch(`/v1/transport/schools/${schoolId}/trips/${tripId}/boarding`, {
        method: 'POST',
        body: JSON.stringify({
          studentId,
          status,
          receivedByName: extra?.receivedByName || null,
          receivedByNationalId: extra?.receivedByNationalId || null,
        }),
      });
      notify('success', `Boarding updated to ${status.replace('_', ' ').toLowerCase()}.`);
      await loadManifest(tripId);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not update boarding status.');
    }
  };

  const selectedRouteForSub = routes.find((r) => r.id === subForm.routeId);

  return (
    <AppShell title="Transport Management" breadcrumb="Operations / Transport">
      <div className="space-y-6">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Fleet compliance, routes & stops, termly subscriptions, daily boarding manifests, and gate timing.
        </p>
        {/* Top Metrics Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Active routes', value: routes.filter((r) => r.isActive).length, icon: RouteIcon },
            { label: 'Fleet vehicles', value: vehicles.length, icon: Bus },
            { label: 'Subscribed learners', value: subscriptions.filter((s) => s.status === 'ACTIVE').length, icon: Users },
            { label: 'Compliance alerts (30d)', value: alerts.length, icon: ShieldAlert, warn: alerts.length > 0 },
          ].map((stat) => (
            <div
              key={stat.label}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between"
            >
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</p>
                <p
                  className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${
                    stat.warn ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {stat.value}
                </p>
              </div>
              <stat.icon
                className={`h-5 w-5 ${stat.warn ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'}`}
              />
            </div>
          ))}
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
          <div className="flex items-center gap-1">
            {[
              { id: 'routes', label: 'Routes & Stops' },
              { id: 'vehicles', label: 'Fleet Vehicles' },
              { id: 'subscriptions', label: 'Subscriptions' },
              { id: 'trips', label: 'Daily Trips & Roll-Call' },
              { id: 'compliance', label: `Compliance (${alerts.length})` },
            ].map((t) => {
              const active = currentTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id as TransportTab)}
                  className={`h-10 px-4 text-sm font-medium whitespace-nowrap border-b-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22] ${
                    active
                      ? 'border-[#228B22] text-[#228B22]'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 pb-1.5 shrink-0">
            {currentTab === 'routes' && canManage && (
              <button
                type="button"
                onClick={() => setShowRouteModal(true)}
                className="h-9 px-3 rounded-lg bg-[#228B22] hover:bg-[#1c731c] text-white text-sm font-medium inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#228B22]"
              >
                <Plus className="h-4 w-4" /> Add route
              </button>
            )}
            {currentTab === 'vehicles' && canManage && (
              <button
                type="button"
                onClick={() => setShowVehicleModal(true)}
                className="h-9 px-3 rounded-lg bg-[#228B22] hover:bg-[#1c731c] text-white text-sm font-medium inline-flex items-center gap-1.5"
              >
                <Plus className="h-4 w-4" /> Add vehicle
              </button>
            )}
            {currentTab === 'subscriptions' && canManage && (
              <button
                type="button"
                onClick={() => setShowSubModal(true)}
                className="h-9 px-3 rounded-lg bg-[#228B22] hover:bg-[#1c731c] text-white text-sm font-medium inline-flex items-center gap-1.5"
              >
                <Plus className="h-4 w-4" /> Subscribe student
              </button>
            )}
            {currentTab === 'trips' && canOperate && (
              <button
                type="button"
                onClick={() => setShowTripModal(true)}
                className="h-9 px-3 rounded-lg bg-[#228B22] hover:bg-[#1c731c] text-white text-sm font-medium inline-flex items-center gap-1.5"
              >
                <Plus className="h-4 w-4" /> Start daily trip
              </button>
            )}
          </div>
        </div>

        {loading && routes.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500">
            Loading transport operations...
          </div>
        ) : null}

        {/* Routes & Stops Tab */}
        {currentTab === 'routes' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {routes.map((route) => (
              <div
                key={route.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-slate-500">{route.code ?? 'ROUTE'}</span>
                      <span className="text-xs text-[#228B22] font-medium">
                        {route.direction === 'BOTH' ? 'Two-way' : route.direction === 'MORNING_PICKUP' ? 'Morning pickup' : 'Evening drop'}
                      </span>
                    </div>
                    <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-white">{route.name}</h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Vehicle: <span className="font-mono text-slate-700 dark:text-slate-300">{route.vehicleRegistration ?? 'Unassigned'}</span>
                      {' · '}Driver: {route.driverName ?? '—'}
                      {' · '}Minder: {route.minderName ?? '—'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                      {formatKes(route.termlyFeeCents)}
                    </p>
                    <p className="text-xs text-slate-500 tabular-nums">{route.activeSubscribersCount} learners</p>
                  </div>
                </div>
                <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Ordered stops</p>
                  {(route.stops ?? []).length === 0 ? (
                    <p className="text-xs text-slate-400">No stops configured yet.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {(route.stops ?? []).map((stop) => (
                        <div key={stop.id} className="flex items-center justify-between text-sm">
                          <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                            <MapPin className="h-3.5 w-3.5 text-slate-400" />
                            <span className="font-mono text-xs text-slate-400 tabular-nums">{stop.stopOrder}.</span>
                            <span>{stop.stopName}</span>
                          </div>
                          <span className="font-mono text-xs tabular-nums text-slate-500">
                            {stop.scheduledTime ?? '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Fleet Vehicles Tab */}
        {currentTab === 'vehicles' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Registration</th>
                  <th className="py-3 px-4 font-medium">Model & capacity</th>
                  <th className="py-3 px-4 font-medium">Driver / minder</th>
                  <th className="py-3 px-4 font-medium">PSV insurance</th>
                  <th className="py-3 px-4 font-medium">NTSA inspection</th>
                  <th className="py-3 px-4 font-medium">Speed governor</th>
                  <th className="py-3 px-4 font-medium">TLB license</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {vehicles.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono font-medium text-slate-900 dark:text-white">{v.registrationNumber}</td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                      <div>{v.makeModel ?? 'School bus'}</div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums">{v.capacity} seats</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                      <div>{v.driverName ?? '—'}</div>
                      <div className="text-xs text-slate-500">{v.minderName ?? 'No minder'}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">{v.psvInsuranceExpiry ?? '—'}</td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">{v.ntsaInspectionExpiry ?? '—'}</td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">{v.speedGovernorCertExpiry ?? '—'}</td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">{v.tlbLicenseExpiry ?? '—'}</td>
                    <td className="py-3 px-4 text-xs font-medium text-[#228B22]">{v.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Subscriptions Tab */}
        {currentTab === 'subscriptions' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Activating a subscription emits <span className="font-mono">transport.subscription_activated</span> to append the transport votehead to the student&apos;s open invoice.
              </p>
            </div>
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Student</th>
                  <th className="py-3 px-4 font-medium">Route & stop</th>
                  <th className="py-3 px-4 font-medium">Term</th>
                  <th className="py-3 px-4 font-medium">Type</th>
                  <th className="py-3 px-4 font-medium text-right">Termly fee</th>
                  <th className="py-3 px-4 font-medium">Billing</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {subscriptions.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-white">{s.studentName}</div>
                      <div className="font-mono text-xs text-slate-500">{s.admissionNumber}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                      <div>{s.routeName}</div>
                      <div className="text-xs text-slate-500">{s.stopName ?? 'Any stop'}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{s.termLabel}</td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">{s.subscriptionType.replace(/_/g, ' ')}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-white">{formatKes(s.feeCents)}</td>
                    <td className="py-3 px-4 text-xs">
                      {s.financeBilledInvoiceId ? (
                        <span className="text-[#228B22] font-medium inline-flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Invoiced
                        </span>
                      ) : (
                        <span className="text-slate-500">Pending invoice</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-300">{s.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Daily Trips & Roll-Call Tab */}
        {currentTab === 'trips' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-4 space-y-3">
              {trips.map((trip) => {
                const active = trip.id === selectedTripId;
                return (
                  <button
                    key={trip.id}
                    type="button"
                    onClick={() => setSelectedTripId(trip.id)}
                    className={`w-full text-left bg-white dark:bg-slate-900 border rounded-xl p-4 transition-colors ${
                      active
                        ? 'border-[#228B22]'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-slate-500 tabular-nums">{trip.tripDate} · {trip.direction}</span>
                      <span className={`text-xs font-medium ${trip.status === 'IN_PROGRESS' ? 'text-[#228B22]' : 'text-slate-500'}`}>
                        {trip.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white line-clamp-1">{trip.routeName}</p>
                    <p className="mt-1 text-xs font-mono text-slate-500">
                      {trip.vehicleRegistration ?? 'Unassigned'} · Gate out {formatTime(trip.gateDepartureAt)} · In {formatTime(trip.gateArrivalAt)}
                    </p>
                  </button>
                );
              })}
              {trips.length === 0 && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center text-sm text-slate-500">
                  No trips recorded yet.
                </div>
              )}
            </div>

            <div className="lg:col-span-8">
              {manifest ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-white">{manifest.trip.routeName}</h3>
                      <p className="text-xs text-slate-500 font-mono">
                        {manifest.trip.tripDate} · {manifest.trip.direction} · {manifest.trip.vehicleRegistration ?? 'No bus'}
                      </p>
                    </div>
                    {canOperate && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleGateLog(manifest.trip.id, 'DEPARTURE')}
                          className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                        >
                          <Clock className="h-3.5 w-3.5" /> Log gate departure
                        </button>
                        <button
                          type="button"
                          onClick={() => handleGateLog(manifest.trip.id, 'ARRIVAL')}
                          className="h-9 px-3 rounded-lg border border-[#228B22] text-xs font-medium text-[#228B22] hover:bg-emerald-50 dark:hover:bg-emerald-950/30 inline-flex items-center gap-1.5"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Log gate arrival
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">Learner</th>
                          <th className="py-2.5 px-4 font-medium">Stop</th>
                          <th className="py-2.5 px-4 font-medium">Status</th>
                          <th className="py-2.5 px-4 font-medium text-right">Roll-call action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {(manifest.manifest ?? []).map((log) => (
                          <tr key={log.id}>
                            <td className="py-3 px-4">
                              <div className="font-medium text-slate-900 dark:text-white">{log.studentName}</div>
                              <div className="font-mono text-xs text-slate-500">{log.admissionNumber}</div>
                            </td>
                            <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{log.stopName ?? '—'}</td>
                            <td className="py-3 px-4">
                              <span
                                className={`text-xs font-medium ${
                                  log.status === 'BOARDED' || log.status === 'HANDED_OVER'
                                    ? 'text-[#228B22]'
                                    : log.status === 'ABSENT'
                                      ? 'text-red-600 dark:text-red-400'
                                      : 'text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                {log.status.replace('_', ' ')}
                              </span>
                              {log.receivedByName && (
                                <div className="text-xs text-slate-500">
                                  To: {log.receivedByName} {log.verifiedAuthorizedPickup ? '(verified)' : ''}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right">
                              {canOperate && (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleBoardingStatus(manifest.trip.id, log.studentId, 'BOARDED')}
                                    className="h-8 px-2.5 rounded border border-slate-200 dark:border-slate-700 text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
                                  >
                                    Boarded
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleBoardingStatus(manifest.trip.id, log.studentId, 'ALIGHTED')}
                                    className="h-8 px-2.5 rounded border border-slate-200 dark:border-slate-700 text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
                                  >
                                    Alighted
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setHandoverTarget(log);
                                      setHandoverName('');
                                      setHandoverId('');
                                    }}
                                    className="h-8 px-2.5 rounded border border-[#228B22] text-xs text-[#228B22] hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                                  >
                                    Hand over
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleBoardingStatus(manifest.trip.id, log.studentId, 'ABSENT')}
                                    className="h-8 px-2.5 rounded border border-slate-200 dark:border-slate-700 text-xs text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                                  >
                                    Absent
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500">
                  Select a daily trip to manage student boarding and authorized pickup handovers.
                </div>
              )}
            </div>
          </div>
        )}

        {/* Compliance Alerts Tab */}
        {currentTab === 'compliance' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {alerts.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                All fleet PSV insurance, NTSA inspection, speed governor, and TLB licenses are valid beyond 30 days.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {alerts.map((a, idx) => (
                  <div key={`${a.vehicleId}-${a.certificateType}-${idx}`} className="p-4 flex items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <AlertTriangle
                        className={`h-5 w-5 mt-0.5 ${a.severity === 'EXPIRED' ? 'text-red-600' : 'text-amber-600'}`}
                      />
                      <div>
                        <p className="text-sm font-medium text-slate-900 dark:text-white">
                          <span className="font-mono">{a.registrationNumber}</span> — {a.label}
                        </p>
                        <p className="text-xs text-slate-500 font-mono tabular-nums">Expiry date: {a.expiryDate}</p>
                      </div>
                    </div>
                    <span
                      className={`text-xs font-semibold font-mono tabular-nums ${
                        a.severity === 'EXPIRED' ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {a.daysRemaining < 0 ? `Expired ${Math.abs(a.daysRemaining)}d ago` : `Due in ${a.daysRemaining}d`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Add Vehicle Modal */}
      {showVehicleModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateVehicle}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Add fleet vehicle</h3>
              <button type="button" onClick={() => setShowVehicleModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Registration number</span>
                <input
                  required
                  value={vehicleForm.registrationNumber}
                  onChange={(e) => setVehicleForm((p) => ({ ...p, registrationNumber: e.target.value }))}
                  placeholder="KDA 123B"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
                />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Seating capacity</span>
                <input
                  required
                  type="number"
                  min={1}
                  max={120}
                  value={vehicleForm.capacity}
                  onChange={(e) => setVehicleForm((p) => ({ ...p, capacity: Number(e.target.value) }))}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
                />
              </label>
              <label className="col-span-2 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Make & model</span>
                <input
                  value={vehicleForm.makeModel}
                  onChange={(e) => setVehicleForm((p) => ({ ...p, makeModel: e.target.value }))}
                  placeholder="Isuzu NQR 51-Seater"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Driver</span>
                <select
                  value={vehicleForm.driverStaffId}
                  onChange={(e) => setVehicleForm((p) => ({ ...p, driverStaffId: e.target.value }))}
                  className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="">Select driver</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>{s.fullName}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Bus minder / matron</span>
                <select
                  value={vehicleForm.minderStaffId}
                  onChange={(e) => setVehicleForm((p) => ({ ...p, minderStaffId: e.target.value }))}
                  className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="">Select minder</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>{s.fullName}</option>
                  ))}
                </select>
              </label>
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <label htmlFor="veh-psv-expiry" className="block">PSV insurance expiry</label>
                <DatePicker
                  id="veh-psv-expiry"
                  size="lg"
                  clearable
                  value={vehicleForm.psvInsuranceExpiry}
                  onChange={(val) => setVehicleForm((p) => ({ ...p, psvInsuranceExpiry: val }))}
                />
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <label htmlFor="veh-ntsa-expiry" className="block">NTSA inspection expiry</label>
                <DatePicker
                  id="veh-ntsa-expiry"
                  size="lg"
                  clearable
                  value={vehicleForm.ntsaInspectionExpiry}
                  onChange={(val) => setVehicleForm((p) => ({ ...p, ntsaInspectionExpiry: val }))}
                />
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <label htmlFor="veh-speed-expiry" className="block">Speed governor expiry</label>
                <DatePicker
                  id="veh-speed-expiry"
                  size="lg"
                  clearable
                  value={vehicleForm.speedGovernorCertExpiry}
                  onChange={(val) => setVehicleForm((p) => ({ ...p, speedGovernorCertExpiry: val }))}
                />
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <label htmlFor="veh-tlb-expiry" className="block">TLB license expiry</label>
                <DatePicker
                  id="veh-tlb-expiry"
                  size="lg"
                  clearable
                  value={vehicleForm.tlbLicenseExpiry}
                  onChange={(val) => setVehicleForm((p) => ({ ...p, tlbLicenseExpiry: val }))}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowVehicleModal(false)}
                className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm"
              >
                Cancel
              </button>
              <button type="submit" className="h-10 px-4 rounded-lg bg-[#228B22] text-white text-sm font-medium">
                Save vehicle
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Route Modal */}
      {showRouteModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateRoute}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Create transport route</h3>
              <button type="button" onClick={() => setShowRouteModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="col-span-2 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Route name</span>
                <input
                  required
                  value={routeForm.name}
                  onChange={(e) => setRouteForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Langata — South B — Nairobi West"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Code</span>
                <input
                  value={routeForm.code}
                  onChange={(e) => setRouteForm((p) => ({ ...p, code: e.target.value }))}
                  placeholder="RT-03"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
                />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Termly fee (KES)</span>
                <input
                  required
                  type="number"
                  min={0}
                  value={routeForm.termlyFeeKes}
                  onChange={(e) => setRouteForm((p) => ({ ...p, termlyFeeKes: Number(e.target.value) }))}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
                />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Assigned vehicle</span>
                <select
                  value={routeForm.vehicleId}
                  onChange={(e) => setRouteForm((p) => ({ ...p, vehicleId: e.target.value }))}
                  className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="">Unassigned</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>{v.registrationNumber}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Direction</span>
                <select
                  value={routeForm.direction}
                  onChange={(e) => setRouteForm((p) => ({ ...p, direction: e.target.value as typeof routeForm.direction }))}
                  className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="BOTH">Both ways</option>
                  <option value="MORNING_PICKUP">Morning pickup only</option>
                  <option value="EVENING_DROP">Evening drop only</option>
                </select>
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>First stop name</span>
                <input
                  value={routeForm.firstStopName}
                  onChange={(e) => setRouteForm((p) => ({ ...p, firstStopName: e.target.value }))}
                  placeholder="T-Mall Stage"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </label>
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <label htmlFor="route-first-stop-time" className="block">Scheduled time</label>
                <TimePicker
                  id="route-first-stop-time"
                  size="lg"
                  clearable
                  showTimezoneBadge="EAT"
                  placeholder="Optional time"
                  value={routeForm.firstStopTime}
                  onChange={(val) => setRouteForm((p) => ({ ...p, firstStopTime: val }))}
                  presets={[
                    { label: '06:00', value: '06:00' },
                    { label: '06:30', value: '06:30' },
                    { label: '07:00', value: '07:00' },
                    { label: '07:30', value: '07:30' },
                    { label: '16:00', value: '16:00' },
                    { label: '16:30', value: '16:30' },
                    { label: '17:00', value: '17:00' },
                  ]}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowRouteModal(false)} className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">
                Cancel
              </button>
              <button type="submit" className="h-10 px-4 rounded-lg bg-[#228B22] text-white text-sm font-medium">
                Save route
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Subscribe Student Modal */}
      {showSubModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateSubscription}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Subscribe student to route</h3>
              <button type="button" onClick={() => setShowSubModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3">
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Student</span>
                <select
                  required
                  value={subForm.studentId}
                  onChange={(e) => setSubForm((p) => ({ ...p, studentId: e.target.value }))}
                  className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="">Select student</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.admissionNumber})</option>
                  ))}
                </select>
              </label>
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Route</span>
                <select
                  required
                  value={subForm.routeId}
                  onChange={(e) => setSubForm((p) => ({ ...p, routeId: e.target.value, stopId: '' }))}
                  className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="">Select route</option>
                  {routes.map((r) => (
                    <option key={r.id} value={r.id}>{r.name} — {formatKes(r.termlyFeeCents)}</option>
                  ))}
                </select>
              </label>
              {selectedRouteForSub && (selectedRouteForSub.stops ?? []).length > 0 && (
                <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <span>Pickup/drop stop</span>
                  <select
                    value={subForm.stopId}
                    onChange={(e) => setSubForm((p) => ({ ...p, stopId: e.target.value }))}
                    className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="">Any stop</option>
                    {(selectedRouteForSub.stops ?? []).map((st) => (
                      <option key={st.id} value={st.id}>{st.stopOrder}. {st.stopName}</option>
                    ))}
                  </select>
                </label>
              )}
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <span>Plan</span>
                  <select
                    value={subForm.subscriptionType}
                    onChange={(e) => setSubForm((p) => ({ ...p, subscriptionType: e.target.value as typeof subForm.subscriptionType }))}
                    className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="TWO_WAY">Two-way</option>
                    <option value="ONE_WAY_MORNING">Morning only</option>
                    <option value="ONE_WAY_EVENING">Evening only</option>
                  </select>
                </label>
                <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <span>Term label</span>
                  <input
                    required
                    value={subForm.termLabel}
                    onChange={(e) => setSubForm((p) => ({ ...p, termLabel: e.target.value }))}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowSubModal(false)} className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">
                Cancel
              </button>
              <button type="submit" className="h-10 px-4 rounded-lg bg-[#228B22] text-white text-sm font-medium">
                Activate & bill
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Start Trip Modal */}
      {showTripModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleStartTrip}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Start daily trip</h3>
              <button type="button" onClick={() => setShowTripModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3">
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Route</span>
                <select
                  required
                  value={tripForm.routeId}
                  onChange={(e) => setTripForm((p) => ({ ...p, routeId: e.target.value }))}
                  className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="">Select route</option>
                  {routes.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <label htmlFor="trip-date" className="block">Trip date</label>
                  <DatePicker
                    id="trip-date"
                    size="lg"
                    required
                    value={tripForm.tripDate}
                    onChange={(val) => setTripForm((p) => ({ ...p, tripDate: val }))}
                  />
                </div>
                <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <span>Direction</span>
                  <select
                    value={tripForm.direction}
                    onChange={(e) => setTripForm((p) => ({ ...p, direction: e.target.value as 'MORNING' | 'EVENING' }))}
                    className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="MORNING">Morning pickup</option>
                    <option value="EVENING">Evening drop-off</option>
                  </select>
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowTripModal(false)} className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">
                Cancel
              </button>
              <button type="submit" className="h-10 px-4 rounded-lg bg-[#228B22] text-white text-sm font-medium">
                Start trip
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Authorized Handover Modal */}
      {handoverTarget && manifest && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await handleBoardingStatus(manifest.trip.id, handoverTarget.studentId, 'HANDED_OVER', {
                receivedByName: handoverName,
                receivedByNationalId: handoverId,
              });
              setHandoverTarget(null);
            }}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Verify pickup handover</h3>
              <button type="button" onClick={() => setHandoverTarget(null)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Handing over <strong>{handoverTarget.studentName}</strong>. Verified against active authorized guardian links.
            </p>
            <div className="space-y-3">
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Receiving guardian name</span>
                <input
                  required
                  value={handoverName}
                  onChange={(e) => setHandoverName(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </label>
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>National ID / last 4 digits</span>
                <input
                  required
                  value={handoverId}
                  onChange={(e) => setHandoverId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setHandoverTarget(null)} className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">
                Cancel
              </button>
              <button type="submit" className="h-10 px-4 rounded-lg bg-[#228B22] text-white text-sm font-medium">
                Confirm handover
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
