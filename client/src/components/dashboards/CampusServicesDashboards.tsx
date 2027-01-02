import React, { useEffect, useState } from 'react';
import {
  BookMarked,
  BookOpenCheck,
  Bus,
  ClipboardCheck,
  KeyRound,
  Library,
  ListOrdered,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { useAuth } from '../../lib/authContext.tsx';
import { useRouter } from '../../lib/router.tsx';
import { PAGE_HEADER_PRIMARY_BTN, PAGE_HEADER_SECONDARY_BTN, PageHeader } from '../PageHeader.tsx';
import {
  ActionListPanel,
  KpiStrip,
  QuickModuleGrid,
  formatShortDate,
  formatShortTime,
  getEntityInitials,
  getGreeting,
  humanizeLabel,
  type DashboardActionRow,
  type DashboardKpi,
} from './RoleDashboardParts.tsx';

interface VisitorPassRow {
  id: string;
  passCode?: string;
  visitorName?: string;
  hostName?: string;
  purpose?: string;
  status: 'SCHEDULED' | 'CHECKED_IN' | 'CHECKED_OUT' | 'CANCELLED' | 'FLAGGED' | string;
  checkInAt?: string | null;
  expectedArrivalAt?: string | null;
}

interface GateReleaseRow {
  id: string;
  passCode?: string;
  studentName?: string;
  guardianName?: string;
  status: 'ISSUED' | 'RELEASED' | 'CANCELLED' | 'EXPIRED' | string;
  createdAt?: string;
}

interface TransportVehicleRow {
  id: string;
  registrationNumber?: string;
  status: 'ACTIVE' | 'MAINTENANCE' | 'RETIRED' | string;
}

interface TransportTripRow {
  id: string;
  routeName?: string;
  tripDate?: string;
  direction?: string;
  status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | string;
}

interface ComplianceAlertRow {
  id?: string;
  registrationNumber?: string;
  documentType?: string;
  expiryDate?: string;
  daysRemaining?: number;
}

interface LibraryLoanRow {
  id: string;
  title?: string;
  bookTitle?: string;
  borrowerName?: string;
  dueDate?: string;
  status: 'ACTIVE' | 'RETURNED' | 'OVERDUE' | 'LOST' | string;
}

interface LibraryReservationRow {
  id: string;
  title?: string;
  bookTitle?: string;
  patronName?: string;
  status: 'WAITING' | 'READY_FOR_PICKUP' | 'FULFILLED' | 'EXPIRED' | 'CANCELLED' | string;
}

function getFirstName(fullName?: string | null): string {
  const raw = (fullName ?? '').trim();
  return raw ? raw.split(/\s+/)[0] : 'there';
}

export function GateSecurityDashboard({ logoUrl }: { logoUrl?: string | null }) {
  const { user, activeContext } = useAuth();
  const { navigate } = useRouter();
  const schoolId = activeContext?.schoolId ?? null;
  const entityName = activeContext?.schoolName ?? activeContext?.organizationName ?? 'Darasa360°';

  const [loading, setLoading] = useState(true);
  const [passes, setPasses] = useState<VisitorPassRow[]>([]);
  const [releases, setReleases] = useState<GateReleaseRow[]>([]);
  const [trips, setTrips] = useState<TransportTripRow[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!schoolId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [passRes, relRes, tripRes] = await Promise.all([
          apiFetch<{ passes: VisitorPassRow[] }>(`/v1/visitors/schools/${schoolId}/passes`).catch(() => null),
          apiFetch<{ releases: GateReleaseRow[] }>(`/v1/visitors/schools/${schoolId}/student-releases`).catch(() => null),
          apiFetch<{ trips: TransportTripRow[] }>(`/v1/transport/schools/${schoolId}/trips`).catch(() => null),
        ]);
        if (cancelled) return;
        setPasses(passRes?.passes ?? []);
        setReleases(relRes?.releases ?? []);
        setTrips(tripRes?.trips ?? []);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [schoolId]);

  const checkedIn = passes.filter((p) => p.status === 'CHECKED_IN');
  const scheduled = passes.filter((p) => p.status === 'SCHEDULED');
  const pendingReleases = releases.filter((r) => r.status === 'ISSUED');
  const activeTrips = trips.filter((t) => t.status === 'IN_PROGRESS' || t.status === 'SCHEDULED');

  const kpis: DashboardKpi[] = [
    { label: 'On-campus visitors', value: loading ? null : checkedIn.length, hint: 'Currently checked in', path: '/app/visitors' },
    { label: 'Pre-invited guests', value: loading ? null : scheduled.length, hint: 'Expected arrivals with OTP', path: '/app/visitors?tab=pre-invited' },
    { label: 'Gate releases', value: loading ? null : pendingReleases.length, hint: 'Issued passes awaiting exit', path: '/app/visitors?tab=releases' },
    { label: 'Transport trips', value: loading ? null : activeTrips.length, hint: 'Scheduled or in progress', path: '/app/transport?tab=trips' },
  ];

  const visitorRows: DashboardActionRow[] = [...checkedIn, ...scheduled].slice(0, 6).map((p) => ({
    id: p.id,
    title: p.visitorName || p.passCode || 'Visitor',
    meta: [p.purpose, p.hostName ? `Host: ${p.hostName}` : null, p.passCode].filter(Boolean).join(' · '),
    rightText: p.status === 'CHECKED_IN' ? 'On campus' : 'Expected',
    rightTone: p.status === 'CHECKED_IN' ? 'warn' : 'good',
    path: p.status === 'CHECKED_IN' ? '/app/visitors' : '/app/visitors?tab=pre-invited',
  }));

  const releaseRows: DashboardActionRow[] = releases.slice(0, 6).map((r) => ({
    id: r.id,
    title: r.studentName || r.passCode || 'Student release',
    meta: [r.guardianName, r.passCode, formatShortTime(r.createdAt)].filter(Boolean).join(' · '),
    rightText: humanizeLabel(r.status),
    rightTone: r.status === 'ISSUED' ? 'warn' : r.status === 'RELEASED' ? 'good' : 'neutral',
    path: '/app/visitors?tab=releases',
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        logoUrl={logoUrl ?? undefined}
        logoAlt={entityName}
        initials={getEntityInitials(entityName)}
        mediaSize="lg"
        eyebrow={`${getGreeting()}, ${getFirstName(user?.fullName)} · Gate security`}
        title={entityName}
        meta={['Gate Security Officer', activeContext?.campusName ?? 'Campus gate']}
        actions={
          <>
            <button type="button" onClick={() => navigate('/app/visitors')} className={PAGE_HEADER_PRIMARY_BTN}>
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Visitors desk</span>
            </button>
            <button type="button" onClick={() => navigate('/app/gate-pickups')} className={PAGE_HEADER_SECONDARY_BTN}>
              <UserCheck className="w-3.5 h-3.5" />
              <span>Verify pickup</span>
            </button>
          </>
        }
      />

      <KpiStrip items={kpis} loading={loading} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <ActionListPanel
          className="lg:col-span-7"
          title="Active & expected visitors"
          subtitle="Monitor on-campus check-ins and pre-invited guests."
          viewAllPath="/app/visitors"
          rows={visitorRows}
          loading={loading}
          emptyTitle="No active visitors right now"
          emptyBody="Walk-in check-ins and pre-invited passes will appear here."
        />
        <ActionListPanel
          className="lg:col-span-5"
          title="Student gate releases"
          subtitle="Authorized learner departure passes."
          viewAllPath="/app/visitors?tab=releases"
          rows={releaseRows}
          loading={loading}
          emptyTitle="No gate release passes"
          emptyBody="Issued student exit passes will appear here for gate sign-off."
        />
      </div>

      <QuickModuleGrid
        title="Gate operations"
        items={[
          { title: 'Active Visitors', description: 'Check in walk-ins and log mandatory departures.', path: '/app/visitors', icon: ShieldCheck },
          { title: 'Pre-Invited Guests', description: 'Verify 6-digit guest OTP passes at the gate.', path: '/app/visitors?tab=pre-invited', icon: KeyRound },
          { title: 'Gate Pickups Desk', description: 'Verify parent and delegated pickup authorizations.', path: '/app/gate-pickups', icon: UserCheck },
          { title: 'Gate & Welfare Attendance', description: 'Record late arrivals and early learner checkouts.', path: '/app/attendance/gate', icon: ClipboardCheck },
          { title: 'Bus Trips & Arrivals', description: 'Log school bus gate arrival and departure timestamps.', path: '/app/transport?tab=trips', icon: Bus },
          { title: 'Gate Log & KDPA', description: 'Review anonymized visitor history and compliance log.', path: '/app/visitors?tab=log', icon: ScrollText },
        ]}
      />
    </div>
  );
}

export function TransportDashboard({ roleKey, logoUrl }: { roleKey: 'driver' | 'bus_minder'; logoUrl?: string | null }) {
  const { user, activeContext } = useAuth();
  const { navigate } = useRouter();
  const schoolId = activeContext?.schoolId ?? null;
  const entityName = activeContext?.schoolName ?? activeContext?.organizationName ?? 'Darasa360°';

  const [loading, setLoading] = useState(true);
  const [vehicles, setVehicles] = useState<TransportVehicleRow[]>([]);
  const [routesCount, setRoutesCount] = useState(0);
  const [trips, setTrips] = useState<TransportTripRow[]>([]);
  const [alerts, setAlerts] = useState<ComplianceAlertRow[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!schoolId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [vehRes, rtRes, trRes, alRes] = await Promise.all([
          apiFetch<{ vehicles: TransportVehicleRow[] }>(`/v1/transport/schools/${schoolId}/vehicles`).catch(() => null),
          apiFetch<{ routes: unknown[] }>(`/v1/transport/schools/${schoolId}/routes`).catch(() => null),
          apiFetch<{ trips: TransportTripRow[] }>(`/v1/transport/schools/${schoolId}/trips`).catch(() => null),
          apiFetch<{ alerts: ComplianceAlertRow[] }>(`/v1/transport/schools/${schoolId}/compliance/expiring?days=30`).catch(() => null),
        ]);
        if (cancelled) return;
        setVehicles(vehRes?.vehicles ?? []);
        setRoutesCount(rtRes?.routes?.length ?? 0);
        setTrips(trRes?.trips ?? []);
        setAlerts(alRes?.alerts ?? []);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [schoolId]);

  const activeVehicles = vehicles.filter((v) => v.status === 'ACTIVE').length;
  const activeTrips = trips.filter((t) => t.status === 'IN_PROGRESS' || t.status === 'SCHEDULED').length;

  const kpis: DashboardKpi[] = [
    { label: 'Active routes', value: loading ? null : routesCount, hint: 'Assigned pickup & drop-off routes', path: '/app/transport' },
    { label: 'Fleet vehicles', value: loading ? null : activeVehicles, hint: `${vehicles.length} total vehicles`, path: '/app/transport?tab=vehicles' },
    { label: 'Scheduled/active trips', value: loading ? null : activeTrips, hint: `${trips.length} total logged trips`, path: '/app/transport?tab=trips' },
    { label: 'Compliance alerts', value: loading ? null : alerts.length, hint: 'Expiring PSV/NTSA/TLB (30d)', path: '/app/transport?tab=compliance' },
  ];

  const tripRows: DashboardActionRow[] = trips.slice(0, 6).map((t) => ({
    id: t.id,
    title: t.routeName || 'Transport trip',
    meta: [humanizeLabel(t.direction), formatShortDate(t.tripDate)].filter(Boolean).join(' · '),
    rightText: humanizeLabel(t.status),
    rightTone: t.status === 'COMPLETED' ? 'good' : t.status === 'IN_PROGRESS' ? 'warn' : 'neutral',
    path: '/app/transport?tab=trips',
  }));

  const alertRows: DashboardActionRow[] = alerts.slice(0, 6).map((a, idx) => ({
    id: a.id ?? `veh-al-${idx}`,
    title: a.registrationNumber || 'Vehicle certificate',
    meta: `${humanizeLabel(a.documentType)} · Expires ${formatShortDate(a.expiryDate)}`,
    rightText: typeof a.daysRemaining === 'number' ? `${a.daysRemaining}d` : 'Due',
    rightTone: typeof a.daysRemaining === 'number' && a.daysRemaining <= 7 ? 'bad' : 'warn',
    path: '/app/transport?tab=compliance',
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        logoUrl={logoUrl ?? undefined}
        logoAlt={entityName}
        initials={getEntityInitials(entityName)}
        mediaSize="lg"
        eyebrow={`${getGreeting()}, ${getFirstName(user?.fullName)} · Transport operations`}
        title={entityName}
        meta={[roleKey === 'driver' ? 'School Bus Driver' : 'Bus Minder / Attendant', activeContext?.campusName ?? 'Campus scope']}
        actions={
          <button type="button" onClick={() => navigate('/app/transport?tab=trips')} className={PAGE_HEADER_PRIMARY_BTN}>
            <Bus className="w-3.5 h-3.5" />
            <span>Daily trips & roll-call</span>
          </button>
        }
      />

      <KpiStrip items={kpis} loading={loading} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <ActionListPanel
          className="lg:col-span-7"
          title="Recent & active trips"
          subtitle="Start trips and record boarding/alighting roll-calls."
          viewAllPath="/app/transport?tab=trips"
          rows={tripRows}
          loading={loading}
          emptyTitle="No trips scheduled"
          emptyBody="Open Daily Trips to start a morning or evening run."
        />
        <ActionListPanel
          className="lg:col-span-5"
          title="Fleet compliance alerts"
          subtitle="Insurance, NTSA inspection, speed governor, and TLB renewals."
          viewAllPath="/app/transport?tab=compliance"
          rows={alertRows}
          loading={loading}
          emptyTitle="All vehicles compliant"
          emptyBody="No fleet certificates expire within the next 30 days."
        />
      </div>

      <QuickModuleGrid
        title="Transport quick links"
        items={[
          { title: 'Daily Trips & Roll-Call', description: 'Record boarded, alighted, and handed-over learners.', path: '/app/transport?tab=trips', icon: ClipboardCheck },
          { title: 'Routes & Stops', description: 'Review ordered pickup and drop-off stops.', path: '/app/transport', icon: Bus },
          { title: 'Fleet Compliance', description: 'Monitor expiring vehicle certificates.', path: '/app/transport?tab=compliance', icon: ShieldAlert },
          ...(roleKey === 'bus_minder'
            ? [{ title: 'Authorized Pickups', description: 'Verify guardian hand-off authority.', path: '/app/gate-pickups', icon: UserCheck }]
            : []),
        ]}
      />
    </div>
  );
}

export function LibrarianDashboard({ logoUrl }: { logoUrl?: string | null }) {
  const { user, activeContext } = useAuth();
  const { navigate } = useRouter();
  const schoolId = activeContext?.schoolId ?? null;
  const entityName = activeContext?.schoolName ?? activeContext?.organizationName ?? 'Darasa360°';

  const [loading, setLoading] = useState(true);
  const [titlesCount, setTitlesCount] = useState(0);
  const [copiesCount, setCopiesCount] = useState(0);
  const [loans, setLoans] = useState<LibraryLoanRow[]>([]);
  const [reservations, setReservations] = useState<LibraryReservationRow[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!schoolId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const [tRes, cRes, lRes, rRes] = await Promise.all([
          apiFetch<{ titles: unknown[] }>(`/v1/library/schools/${schoolId}/titles`).catch(() => null),
          apiFetch<{ copies: unknown[] }>(`/v1/library/schools/${schoolId}/copies`).catch(() => null),
          apiFetch<{ loans: LibraryLoanRow[] }>(`/v1/library/schools/${schoolId}/loans`).catch(() => null),
          apiFetch<{ reservations: LibraryReservationRow[] }>(`/v1/library/schools/${schoolId}/reservations`).catch(() => null),
        ]);
        if (cancelled) return;
        setTitlesCount(tRes?.titles?.length ?? 0);
        setCopiesCount(cRes?.copies?.length ?? 0);
        setLoans(lRes?.loans ?? []);
        setReservations(rRes?.reservations ?? []);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [schoolId]);

  const activeLoans = loans.filter((l) => l.status === 'ACTIVE');
  const overdueLoans = loans.filter((l) => l.status === 'OVERDUE');
  const readyHolds = reservations.filter((r) => r.status === 'READY_FOR_PICKUP' || r.status === 'WAITING');

  const kpis: DashboardKpi[] = [
    { label: 'Catalog titles', value: loading ? null : titlesCount, hint: `${copiesCount} physical copies`, path: '/app/library' },
    { label: 'Active loans', value: loading ? null : activeLoans.length, hint: 'Currently checked out', path: '/app/library?tab=circulation' },
    { label: 'Overdue books', value: loading ? null : overdueLoans.length, hint: 'Follow up for return or fine', path: '/app/library?tab=circulation' },
    { label: 'Reservations queue', value: loading ? null : readyHolds.length, hint: 'Waiting & ready for pickup', path: '/app/library?tab=reservations' },
  ];

  const loanRows: DashboardActionRow[] = [...overdueLoans, ...activeLoans].slice(0, 6).map((l) => ({
    id: l.id,
    title: l.bookTitle || l.title || 'Library copy',
    meta: `${l.borrowerName || 'Patron'} · Due ${formatShortDate(l.dueDate)}`,
    rightText: humanizeLabel(l.status),
    rightTone: l.status === 'OVERDUE' ? 'bad' : 'good',
    path: '/app/library?tab=circulation',
  }));

  const resRows: DashboardActionRow[] = readyHolds.slice(0, 6).map((r) => ({
    id: r.id,
    title: r.bookTitle || r.title || 'Reserved title',
    meta: r.patronName || 'Patron hold',
    rightText: r.status === 'READY_FOR_PICKUP' ? 'Ready' : 'Waiting',
    rightTone: r.status === 'READY_FOR_PICKUP' ? 'good' : 'warn',
    path: '/app/library?tab=reservations',
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        logoUrl={logoUrl ?? undefined}
        logoAlt={entityName}
        initials={getEntityInitials(entityName)}
        mediaSize="lg"
        eyebrow={`${getGreeting()}, ${getFirstName(user?.fullName)} · Library desk`}
        title={entityName}
        meta={['Librarian', activeContext?.campusName ?? 'Campus library']}
        actions={
          <>
            <button type="button" onClick={() => navigate('/app/library?tab=circulation')} className={PAGE_HEADER_PRIMARY_BTN}>
              <BookOpenCheck className="w-3.5 h-3.5" />
              <span>Circulation desk</span>
            </button>
            <button type="button" onClick={() => navigate('/app/library?tab=textbooks')} className={PAGE_HEADER_SECONDARY_BTN}>
              <BookMarked className="w-3.5 h-3.5" />
              <span>Termly textbooks</span>
            </button>
          </>
        }
      />

      <KpiStrip items={kpis} loading={loading} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <ActionListPanel
          className="lg:col-span-7"
          title="Overdue & active loans"
          subtitle="Books checked out to learners and staff."
          viewAllPath="/app/library?tab=circulation"
          rows={loanRows}
          loading={loading}
          emptyTitle="No active loans"
          emptyBody="Issue a book from the circulation desk to track returns and due dates."
        />
        <ActionListPanel
          className="lg:col-span-5"
          title="Reservation holds"
          subtitle="FIFO queue waiting or ready for 48-hour pickup."
          viewAllPath="/app/library?tab=reservations"
          rows={resRows}
          loading={loading}
          emptyTitle="No open reservations"
          emptyBody="Patron hold requests will appear here automatically."
        />
      </div>

      <QuickModuleGrid
        title="Library workspace"
        items={[
          { title: 'Catalog & Copies', description: 'Manage titles, barcodes, and accession records.', path: '/app/library', icon: Library },
          { title: 'Circulation Desk', description: 'Issue, barcode-return, renew, and handle lost books.', path: '/app/library?tab=circulation', icon: BookOpenCheck },
          { title: 'Termly Textbooks', description: 'Bulk issue and track class textbook sets.', path: '/app/library?tab=textbooks', icon: BookMarked },
          { title: 'Reservations', description: 'Manage FIFO holds and pickup expirations.', path: '/app/library?tab=reservations', icon: ListOrdered },
          { title: 'Student Clearance', description: 'Verify library sign-off for leaving certificates.', path: '/app/students/clearance', icon: ClipboardCheck },
        ]}
      />
    </div>
  );
}
