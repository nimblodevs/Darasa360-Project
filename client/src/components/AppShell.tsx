import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Award,
  Banknote,
  BarChart3,
  BookMarked,
  BookOpen,
  BookOpenCheck,
  Boxes,
  Briefcase,
  Building2,
  Bus,
  Calendar,
  CalendarCheck2,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  DollarSign,
  FileCode2,
  FilePlus2,
  FileSignature,
  FileText,
  FolderPlus,
  GitBranch,
  Globe,
  GraduationCap,
  HandCoins,
  KeyRound,
  Landmark,
  Layers,
  LayoutDashboard,
  Library,
  ListChecks,
  ListOrdered,
  LogOut,
  Megaphone,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  ScrollText,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldPlus,
  ShoppingCart,
  SlidersHorizontal,
  Split,
  UserCheck,
  UserCircle2,
  UserCog,
  UserMinus,
  UserPlus,
  UserRound,
  Users,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';
import { getSchoolsBranchAccess, useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { BrandLogo } from './BrandLogo.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import { Tooltip } from './Tooltip.tsx';
import { useToast } from './ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { SYSTEM_ROLES, type AuthorizedContext, type ScopeLevel } from '@shared/types.ts';

type DetailNavKind = 'applicant' | 'student' | 'staff' | 'user';

type NavSection = 'primary' | 'operations' | 'institution' | 'access' | 'system';

interface NavItem {
  label: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  section: NavSection;
  permission?: string;
  anyPermissions?: string[];
  platformAdminOnly?: boolean;
  detailKind?: DetailNavKind;
  indent?: boolean;
  parentPath?: string;
}

const NAV_SECTION_ORDER: Array<{ id: NavSection; label?: string }> = [
  { id: 'primary' },
  { id: 'operations', label: 'Operations' },
  { id: 'institution', label: 'Institution' },
  { id: 'access', label: 'Access' },
  { id: 'system', label: 'System' },
];

const SIDEBAR_COLLAPSED_KEY = 'darasa360:sidebarCollapsed';

const LAST_APPLICANT_ID_KEY = 'darasa360:lastApplicantId';
const LAST_STUDENT_ID_KEY = 'darasa360:lastStudentId';
const LAST_STAFF_ID_KEY = 'darasa360:lastStaffId';
const LAST_USER_ID_KEY = 'darasa360:lastUserId';

function isNavItemActive(item: NavItem, path: string): boolean {
  if (item.detailKind === 'applicant') {
    return (
      (/^\/app\/applicants\/[^/]+$/.test(path) && path !== '/app/applicants/details') ||
      /^\/app\/students\/applicants\/[^/]+$/.test(path)
    );
  }
  if (item.detailKind === 'student') {
    return (
      /^\/app\/students\/[^/]+$/.test(path) &&
      path !== '/app/students/list' &&
      path !== '/app/students/new' &&
      path !== '/app/students/applicants' &&
      path !== '/app/students/details' &&
      path !== '/app/students/assignments' &&
      path !== '/app/students/clearance'
    );
  }
  if (item.detailKind === 'staff') {
    return (
      /^\/app\/staff\/[^/]+$/.test(path) &&
      path !== '/app/staff/list' &&
      path !== '/app/staff/new' &&
      path !== '/app/staff/details' &&
      path !== '/app/staff/assignments'
    );
  }
  if (item.detailKind === 'user') {
    return (
      /^\/app\/users\/[^/]+$/.test(path) &&
      path !== '/app/users/details' &&
      path !== '/app/users/list' &&
      path !== '/app/users/new'
    );
  }
  if (item.path === '/app/applicants') {
    return (
      path === '/app/applicants' ||
      path === '/app/students/applicants' ||
      /^\/app\/applicants\/[^/]+$/.test(path) ||
      /^\/app\/students\/applicants\/[^/]+$/.test(path)
    );
  }
  if (item.path === '/app/students/list') {
    return (
      path === '/app/students/list' ||
      (/^\/app\/students\/(?!list$|new$|details$|applicants$|assignments$|clearance$)[^/]+(\/edit)?$/.test(
        path
      ))
    );
  }
  if (item.path.startsWith('/app/staff/list?tab=')) {
    const expectedTab = new URLSearchParams(item.path.split('?')[1] ?? '').get('tab');
    const currentTab =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tab') : null;
    return path === '/app/staff/list' && currentTab === expectedTab;
  }
  if (item.path === '/app/staff/list') {
    const currentTab =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tab') : null;
    return (
      (path === '/app/staff/list' && (!currentTab || currentTab === 'directory')) ||
      /^\/app\/staff\/(?!list$|new$|details$|assignments$)[^/]+(\/edit)?$/.test(path)
    );
  }
  if (item.path === '/app/guardians') {
    return path === '/app/guardians' || /^\/app\/guardians\/(?!new$)[^/]+$/.test(path);
  }
  const tabRoots: Array<{ root: string; defaultTab: string }> = [
    { root: '/app/transport', defaultTab: 'routes' },
    { root: '/app/visitors', defaultTab: 'active' },
    { root: '/app/library', defaultTab: 'catalog' },
    { root: '/app/inventory', defaultTab: 'balances' },
    { root: '/app/procurement', defaultTab: 'lpos' },
  ];
  for (const { root, defaultTab } of tabRoots) {
    if (item.path.startsWith(`${root}?tab=`)) {
      const expectedTab = new URLSearchParams(item.path.split('?')[1] ?? '').get('tab');
      const currentTab =
        typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tab') : null;
      return path === root && currentTab === expectedTab;
    }
    if (item.path === root) {
      const currentTab =
        typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tab') : null;
      return path === root && (!currentTab || currentTab === defaultTab);
    }
  }
  return (
    path === item.path ||
    (item.path === '/app/schools' && path === '/app/organizations')
  );
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Overview', path: '/app/dashboard', icon: LayoutDashboard, section: 'primary' },
  { label: 'Family Overview', path: '/app/family', icon: LayoutDashboard, section: 'primary' },
  { label: 'Child Deep-Dive', path: '/app/family/children', icon: GraduationCap, section: 'primary' },
  { label: 'Leave & Gate Pickups', path: '/app/family/leave-pickups', icon: ShieldCheck, section: 'primary' },
  { label: 'Circulars & Consent', path: '/app/family/circulars', icon: FileSignature, section: 'primary' },
  { label: 'My Student Profile', path: '/app/my-profile', icon: GraduationCap, section: 'primary' },
  { label: 'My Fees', path: '/app/my-fees', icon: Receipt, section: 'primary' },
  { label: 'My Assignments', path: '/app/my-assignments', icon: BookOpenCheck, section: 'primary' },
  { label: 'My Attendance', path: '/app/my-attendance', icon: CalendarCheck2, section: 'primary' },
  { label: 'My Applications', path: '/app/my-applications', icon: ClipboardCheck, section: 'primary' },
  {
    label: 'Academics',
    path: '/app/academics',
    icon: BookOpen,
    section: 'operations',
    permission: 'academic.read',
  },
  {
    label: 'Coursework',
    path: '/app/assignments',
    icon: BookOpenCheck,
    section: 'operations',
  },
  {
    label: 'Analytics & Workload',
    path: '/app/assignments/analytics',
    icon: BarChart3,
    section: 'operations',
    indent: true,
    parentPath: '/app/assignments',
  },
  {
    label: 'Assignment Settings',
    path: '/app/assignments/settings',
    icon: SlidersHorizontal,
    section: 'operations',
    indent: true,
    parentPath: '/app/assignments',
  },
  {
    label: 'Attendance',
    path: '/app/attendance',
    icon: CalendarCheck2,
    section: 'operations',
  },
  {
    label: 'Campus Monitor',
    path: '/app/attendance/monitor',
    icon: ClipboardCheck,
    section: 'operations',
    indent: true,
    parentPath: '/app/attendance',
  },
  {
    label: 'Gate & Welfare',
    path: '/app/attendance/gate',
    icon: ShieldCheck,
    section: 'operations',
    indent: true,
    parentPath: '/app/attendance',
  },
  {
    label: 'Chronic & Exports',
    path: '/app/attendance/analytics',
    icon: BarChart3,
    section: 'operations',
    indent: true,
    parentPath: '/app/attendance',
  },
  {
    label: 'Attendance Settings',
    path: '/app/attendance/settings',
    icon: SlidersHorizontal,
    section: 'operations',
    indent: true,
    parentPath: '/app/attendance',
  },
  {
    label: 'Exams & Marks',
    path: '/app/exams',
    icon: ClipboardList,
    section: 'operations',
    anyPermissions: ['exams.read', 'exams.manage', 'exams.fee_clearance.bypass'],
  },
  {
    label: 'Report Card Bundles',
    path: '/app/report-cards',
    icon: FileText,
    section: 'operations',
    anyPermissions: ['exams.manage', 'exams.fee_clearance.bypass'],
    indent: true,
    parentPath: '/app/exams',
  },
  {
    label: 'Finance & Fees',
    path: '/app/finance',
    icon: Banknote,
    section: 'operations',
    anyPermissions: ['finance.read', 'finance.manage'],
  },
  {
    label: 'Voteheads',
    path: '/app/finance/voteheads',
    icon: ListChecks,
    section: 'operations',
    anyPermissions: ['finance.read', 'finance.manage'],
    indent: true,
    parentPath: '/app/finance',
  },
  {
    label: 'Fee Structures',
    path: '/app/finance/fee-structures',
    icon: Layers,
    section: 'operations',
    anyPermissions: ['finance.read', 'finance.manage'],
    indent: true,
    parentPath: '/app/finance',
  },
  {
    label: 'Invoices',
    path: '/app/finance/invoices',
    icon: FileText,
    section: 'operations',
    anyPermissions: ['finance.read', 'finance.manage'],
    indent: true,
    parentPath: '/app/finance',
  },
  {
    label: 'Payments',
    path: '/app/finance/payments',
    icon: Receipt,
    section: 'operations',
    anyPermissions: ['finance.read', 'finance.manage'],
    indent: true,
    parentPath: '/app/finance',
  },
  {
    label: 'Suspense Queue',
    path: '/app/finance/suspense',
    icon: AlertTriangle,
    section: 'operations',
    anyPermissions: ['finance.read', 'finance.manage'],
    indent: true,
    parentPath: '/app/finance',
  },
  {
    label: 'Bursaries & Waivers',
    path: '/app/finance/adjustments',
    icon: HandCoins,
    section: 'operations',
    anyPermissions: ['finance.read', 'finance.manage'],
    indent: true,
    parentPath: '/app/finance',
  },
  {
    label: 'Credit Notes',
    path: '/app/finance/credit-notes',
    icon: DollarSign,
    section: 'operations',
    anyPermissions: ['finance.read', 'finance.manage'],
    indent: true,
    parentPath: '/app/finance',
  },
  {
    label: 'Fee Schedules',
    path: '/app/finance/fee-schedules',
    icon: Wallet,
    section: 'operations',
    anyPermissions: ['finance.read', 'finance.manage'],
    indent: true,
    parentPath: '/app/finance',
  },
  {
    label: 'Surplus Wallets',
    path: '/app/finance/wallets',
    icon: CreditCard,
    section: 'operations',
    anyPermissions: ['finance.read', 'finance.manage'],
    indent: true,
    parentPath: '/app/finance',
  },
  {
    label: 'Payment Channels',
    path: '/app/finance/channels',
    icon: Landmark,
    section: 'operations',
    anyPermissions: ['finance.read', 'finance.manage'],
    indent: true,
    parentPath: '/app/finance',
  },
  {
    label: 'Reports & Exports',
    path: '/app/finance/reports',
    icon: BarChart3,
    section: 'operations',
    anyPermissions: ['finance.read', 'finance.manage'],
    indent: true,
    parentPath: '/app/finance',
  },
  {
    label: 'Audit Logs',
    path: '/app/finance/audit-logs',
    icon: ScrollText,
    section: 'operations',
    anyPermissions: ['finance.read', 'finance.manage'],
    indent: true,
    parentPath: '/app/finance',
  },
  {
    label: 'Finance Settings',
    path: '/app/finance/settings',
    icon: SlidersHorizontal,
    section: 'operations',
    anyPermissions: ['finance.read', 'finance.manage'],
    indent: true,
    parentPath: '/app/finance',
  },
  {
    label: 'Promissory Notes',
    path: '/app/finance/promissory-notes',
    icon: FileSignature,
    section: 'operations',
    anyPermissions: ['finance.read', 'finance.manage'],
    indent: true,
    parentPath: '/app/finance',
  },
  {
    label: 'General Ledger',
    path: '/app/ledger',
    icon: Landmark,
    section: 'operations',
    anyPermissions: ['ledger.read', 'ledger.manage', 'ledger.approve'],
  },
  {
    label: 'Chart of Accounts',
    path: '/app/ledger/accounts',
    icon: ListOrdered,
    section: 'operations',
    anyPermissions: ['ledger.read', 'ledger.manage', 'ledger.approve'],
    indent: true,
    parentPath: '/app/ledger',
  },
  {
    label: 'Fiscal Periods',
    path: '/app/ledger/periods',
    icon: CalendarRange,
    section: 'operations',
    anyPermissions: ['ledger.read', 'ledger.manage', 'ledger.approve'],
    indent: true,
    parentPath: '/app/ledger',
  },
  {
    label: 'Journals',
    path: '/app/ledger/journals',
    icon: BookMarked,
    section: 'operations',
    anyPermissions: ['ledger.read', 'ledger.manage', 'ledger.approve'],
    indent: true,
    parentPath: '/app/ledger',
  },
  {
    label: 'Trial Balance',
    path: '/app/ledger/trial-balance',
    icon: ClipboardCheck,
    section: 'operations',
    anyPermissions: ['ledger.read', 'ledger.manage', 'ledger.approve'],
    indent: true,
    parentPath: '/app/ledger',
  },
  {
    label: 'Income & Expense',
    path: '/app/ledger/profit-and-loss',
    icon: BarChart3,
    section: 'operations',
    anyPermissions: ['ledger.read', 'ledger.manage', 'ledger.approve'],
    indent: true,
    parentPath: '/app/ledger',
  },
  {
    label: 'Balance Sheet',
    path: '/app/ledger/balance-sheet',
    icon: Layers,
    section: 'operations',
    anyPermissions: ['ledger.read', 'ledger.manage', 'ledger.approve'],
    indent: true,
    parentPath: '/app/ledger',
  },
  {
    label: 'Payroll',
    path: '/app/payroll',
    icon: Wallet,
    section: 'operations',
    anyPermissions: ['payroll.read', 'payroll.prepare', 'payroll.approve'],
  },
  {
    label: 'Payroll Runs',
    path: '/app/payroll/runs',
    icon: Banknote,
    section: 'operations',
    anyPermissions: ['payroll.read', 'payroll.prepare', 'payroll.approve'],
    indent: true,
    parentPath: '/app/payroll',
  },
  {
    label: 'Staff Profiles',
    path: '/app/payroll/profiles',
    icon: UserCog,
    section: 'operations',
    anyPermissions: ['payroll.read', 'payroll.prepare', 'payroll.approve'],
    indent: true,
    parentPath: '/app/payroll',
  },
  {
    label: 'Loans & Advances',
    path: '/app/payroll/loans',
    icon: HandCoins,
    section: 'operations',
    anyPermissions: ['payroll.read', 'payroll.prepare', 'payroll.approve'],
    indent: true,
    parentPath: '/app/payroll',
  },
  {
    label: 'Statutory Rates',
    path: '/app/payroll/rates',
    icon: SlidersHorizontal,
    section: 'operations',
    anyPermissions: ['payroll.read', 'payroll.prepare', 'payroll.approve'],
    indent: true,
    parentPath: '/app/payroll',
  },
  {
    label: 'KRA P9A & Audit',
    path: '/app/payroll/p9a',
    icon: FileText,
    section: 'operations',
    anyPermissions: ['payroll.read', 'payroll.prepare', 'payroll.approve'],
    indent: true,
    parentPath: '/app/payroll',
  },
  {
    label: 'Payroll Settings',
    path: '/app/payroll/settings',
    icon: Settings,
    section: 'operations',
    anyPermissions: ['payroll.read', 'payroll.prepare', 'payroll.approve'],
    indent: true,
    parentPath: '/app/payroll',
  },
  {
    label: 'Transport',
    path: '/app/transport',
    icon: Bus,
    section: 'operations',
    anyPermissions: ['transport.read', 'transport.manage', 'transport.trip.operate'],
  },
  {
    label: 'Fleet Vehicles',
    path: '/app/transport?tab=vehicles',
    icon: Bus,
    section: 'operations',
    anyPermissions: ['transport.read', 'transport.manage', 'transport.trip.operate'],
    indent: true,
    parentPath: '/app/transport',
  },
  {
    label: 'Subscriptions',
    path: '/app/transport?tab=subscriptions',
    icon: Users,
    section: 'operations',
    anyPermissions: ['transport.read', 'transport.manage', 'transport.trip.operate'],
    indent: true,
    parentPath: '/app/transport',
  },
  {
    label: 'Daily Trips & Roll-Call',
    path: '/app/transport?tab=trips',
    icon: ClipboardCheck,
    section: 'operations',
    anyPermissions: ['transport.read', 'transport.manage', 'transport.trip.operate'],
    indent: true,
    parentPath: '/app/transport',
  },
  {
    label: 'Fleet Compliance',
    path: '/app/transport?tab=compliance',
    icon: ShieldAlert,
    section: 'operations',
    anyPermissions: ['transport.read', 'transport.manage', 'transport.trip.operate'],
    indent: true,
    parentPath: '/app/transport',
  },
  {
    label: 'Visitors & Gate',
    path: '/app/visitors',
    icon: ShieldCheck,
    section: 'operations',
    anyPermissions: ['visitors.read', 'visitors.manage', 'visitors.gate.operate'],
  },
  {
    label: 'Pre-Invited Guests',
    path: '/app/visitors?tab=pre-invited',
    icon: KeyRound,
    section: 'operations',
    anyPermissions: ['visitors.read', 'visitors.manage', 'visitors.gate.operate'],
    indent: true,
    parentPath: '/app/visitors',
  },
  {
    label: 'Student Gate Releases',
    path: '/app/visitors?tab=releases',
    icon: UserCheck,
    section: 'operations',
    anyPermissions: ['visitors.read', 'visitors.manage', 'visitors.gate.operate'],
    indent: true,
    parentPath: '/app/visitors',
  },
  {
    label: 'Gate Log & KDPA',
    path: '/app/visitors?tab=log',
    icon: ScrollText,
    section: 'operations',
    anyPermissions: ['visitors.read', 'visitors.manage', 'visitors.gate.operate'],
    indent: true,
    parentPath: '/app/visitors',
  },
  {
    label: 'Library',
    path: '/app/library',
    icon: Library,
    section: 'operations',
    anyPermissions: ['library.read', 'library.manage', 'library.circulate'],
  },
  {
    label: 'Circulation Desk',
    path: '/app/library?tab=circulation',
    icon: BookOpenCheck,
    section: 'operations',
    anyPermissions: ['library.read', 'library.manage', 'library.circulate'],
    indent: true,
    parentPath: '/app/library',
  },
  {
    label: 'Termly Textbooks',
    path: '/app/library?tab=textbooks',
    icon: BookMarked,
    section: 'operations',
    anyPermissions: ['library.read', 'library.manage', 'library.circulate'],
    indent: true,
    parentPath: '/app/library',
  },
  {
    label: 'Reservations',
    path: '/app/library?tab=reservations',
    icon: ListOrdered,
    section: 'operations',
    anyPermissions: ['library.read', 'library.manage', 'library.circulate'],
    indent: true,
    parentPath: '/app/library',
  },
  {
    label: 'Policies & Clearance',
    path: '/app/library?tab=policies',
    icon: SlidersHorizontal,
    section: 'operations',
    anyPermissions: ['library.read', 'library.manage', 'library.circulate'],
    indent: true,
    parentPath: '/app/library',
  },
  {
    label: 'Inventory & Stores',
    path: '/app/inventory',
    icon: Boxes,
    section: 'operations',
    anyPermissions: ['inventory.read', 'inventory.manage', 'inventory.issue', 'inventory.approve'],
  },
  {
    label: 'Stores',
    path: '/app/inventory?tab=stores',
    icon: Warehouse,
    section: 'operations',
    anyPermissions: ['inventory.read', 'inventory.manage', 'inventory.issue', 'inventory.approve'],
    indent: true,
    parentPath: '/app/inventory',
  },
  {
    label: 'Fixed Assets',
    path: '/app/inventory?tab=assets',
    icon: ShieldCheck,
    section: 'operations',
    anyPermissions: ['inventory.read', 'inventory.manage', 'inventory.issue', 'inventory.approve'],
    indent: true,
    parentPath: '/app/inventory',
  },
  {
    label: 'Transfers',
    path: '/app/inventory?tab=transfers',
    icon: ArrowLeftRight,
    section: 'operations',
    anyPermissions: ['inventory.read', 'inventory.manage', 'inventory.issue', 'inventory.approve'],
    indent: true,
    parentPath: '/app/inventory',
  },
  {
    label: 'Blind Stocktakes',
    path: '/app/inventory?tab=stocktakes',
    icon: ClipboardCheck,
    section: 'operations',
    anyPermissions: ['inventory.read', 'inventory.manage', 'inventory.issue', 'inventory.approve'],
    indent: true,
    parentPath: '/app/inventory',
  },
  {
    label: 'Procurement',
    path: '/app/procurement',
    icon: ShoppingCart,
    section: 'operations',
    anyPermissions: ['procurement.read', 'procurement.request', 'procurement.manage', 'procurement.approve', 'procurement.receive'],
  },
  {
    label: 'Requisitions',
    path: '/app/procurement?tab=requisitions',
    icon: ClipboardList,
    section: 'operations',
    anyPermissions: ['procurement.read', 'procurement.request', 'procurement.manage', 'procurement.approve', 'procurement.receive'],
    indent: true,
    parentPath: '/app/procurement',
  },
  {
    label: 'RFQs & Bids',
    path: '/app/procurement?tab=rfqs',
    icon: ListChecks,
    section: 'operations',
    anyPermissions: ['procurement.read', 'procurement.request', 'procurement.manage', 'procurement.approve', 'procurement.receive'],
    indent: true,
    parentPath: '/app/procurement',
  },
  {
    label: 'Suppliers (KYC)',
    path: '/app/procurement?tab=vendors',
    icon: Building2,
    section: 'operations',
    anyPermissions: ['procurement.read', 'procurement.request', 'procurement.manage', 'procurement.approve', 'procurement.receive'],
    indent: true,
    parentPath: '/app/procurement',
  },
  {
    label: 'Votehead Budgets',
    path: '/app/procurement?tab=budgets',
    icon: Wallet,
    section: 'operations',
    anyPermissions: ['procurement.read', 'procurement.request', 'procurement.manage', 'procurement.approve', 'procurement.receive'],
    indent: true,
    parentPath: '/app/procurement',
  },
  {
    label: 'eTIMS Invoices',
    path: '/app/procurement?tab=invoices',
    icon: Receipt,
    section: 'operations',
    anyPermissions: ['procurement.read', 'procurement.request', 'procurement.manage', 'procurement.approve', 'procurement.receive'],
    indent: true,
    parentPath: '/app/procurement',
  },
  {
    label: 'My Staff Profile',
    path: '/app/my-staff',
    icon: UserCheck,
    section: 'primary',
    anyPermissions: ['payroll.self.read', 'payroll.read', 'payroll.prepare', 'payroll.approve'],
  },
  {
    label: 'My Payslips',
    path: '/app/my-payslips',
    icon: Receipt,
    section: 'primary',
    anyPermissions: ['payroll.self.read', 'payroll.read', 'payroll.prepare', 'payroll.approve'],
  },
  {
    label: 'Academic Years',
    path: '/app/academics/years',
    icon: Calendar,
    section: 'operations',
    permission: 'academic.read',
    indent: true,
    parentPath: '/app/academics',
  },
  {
    label: 'Terms',
    path: '/app/academics/terms',
    icon: CalendarRange,
    section: 'operations',
    permission: 'academic.read',
    indent: true,
    parentPath: '/app/academics',
  },
  {
    label: 'Curricula',
    path: '/app/academics/curricula',
    icon: Layers,
    section: 'operations',
    permission: 'academic.read',
    indent: true,
    parentPath: '/app/academics',
  },
  {
    label: 'Grade Levels',
    path: '/app/academics/grades',
    icon: ListOrdered,
    section: 'operations',
    permission: 'academic.read',
    indent: true,
    parentPath: '/app/academics',
  },
  {
    label: 'Classes',
    path: '/app/academics/classes',
    icon: GraduationCap,
    section: 'operations',
    permission: 'academic.read',
    indent: true,
    parentPath: '/app/academics',
  },
  {
    label: 'Streams',
    path: '/app/academics/streams',
    icon: Split,
    section: 'operations',
    permission: 'academic.read',
    indent: true,
    parentPath: '/app/academics',
  },
  {
    label: 'Subjects',
    path: '/app/academics/subjects',
    icon: BookMarked,
    section: 'operations',
    permission: 'academic.read',
    indent: true,
    parentPath: '/app/academics',
  },
  {
    label: 'KNEC CBA',
    path: '/app/academics/cba',
    icon: Award,
    section: 'operations',
    anyPermissions: ['academic.manage', 'academic.coursework.manage', 'audit.read'],
    indent: true,
    parentPath: '/app/academics',
  },
  {
    label: 'Students',
    path: '/app/students',
    icon: GraduationCap,
    section: 'operations',
    permission: 'student.read',
  },
  {
    label: 'Student List',
    path: '/app/students/list',
    icon: Users,
    section: 'operations',
    permission: 'student.read',
    indent: true,
    parentPath: '/app/students',
  },
  {
    label: 'Add Student',
    path: '/app/students/new',
    icon: UserPlus,
    section: 'operations',
    permission: 'student.create',
    indent: true,
    parentPath: '/app/students',
  },
  {
    label: 'Student Assignments',
    path: '/app/students/assignments',
    icon: ClipboardList,
    section: 'operations',
    permission: 'student.read',
    indent: true,
    parentPath: '/app/students',
  },
  {
    label: 'Clearance',
    path: '/app/students/clearance',
    icon: ClipboardCheck,
    section: 'operations',
    permission: 'student.read',
    indent: true,
    parentPath: '/app/students',
  },
  {
    label: 'Parents',
    path: '/app/parents',
    icon: UserRound,
    section: 'operations',
  },
  {
    label: 'Parents & Guardians',
    path: '/app/guardians',
    icon: Users,
    section: 'operations',
    permission: 'guardian.read',
    indent: true,
    parentPath: '/app/parents',
  },
  {
    label: 'Add Guardian',
    path: '/app/guardians/new',
    icon: UserPlus,
    section: 'operations',
    permission: 'guardian.manage',
    indent: true,
    parentPath: '/app/parents',
  },
  {
    label: 'Parent Portal Links',
    path: '/app/parents/management',
    icon: KeyRound,
    section: 'operations',
    anyPermissions: ['parent.link.manage'],
    indent: true,
    parentPath: '/app/parents',
  },
  {
    label: 'Leave Notes Queue',
    path: '/app/leave-requests',
    icon: CalendarCheck2,
    section: 'operations',
    anyPermissions: ['parent.leave.review'],
    indent: true,
    parentPath: '/app/parents',
  },
  {
    label: 'Gate Pickups Desk',
    path: '/app/gate-pickups',
    icon: UserCheck,
    section: 'operations',
    anyPermissions: ['parent.pickup.verify'],
    indent: true,
    parentPath: '/app/parents',
  },
  {
    label: 'School Circulars',
    path: '/app/announcements',
    icon: Megaphone,
    section: 'operations',
    anyPermissions: ['parent.announcement.manage'],
    indent: true,
    parentPath: '/app/parents',
  },
  {
    label: 'Human Resource',
    path: '/app/staff',
    icon: Briefcase,
    section: 'operations',
    anyPermissions: ['staff.manage', 'staff.assignment.manage', 'audit.read'],
  },
  {
    label: 'Staff List',
    path: '/app/staff/list',
    icon: Users,
    section: 'operations',
    anyPermissions: ['staff.manage', 'staff.assignment.manage', 'audit.read'],
    indent: true,
    parentPath: '/app/staff',
  },
  {
    label: 'Add Staff',
    path: '/app/staff/new',
    icon: UserPlus,
    section: 'operations',
    permission: 'staff.manage',
    indent: true,
    parentPath: '/app/staff',
  },
  {
    label: 'Staff Assignments',
    path: '/app/staff/assignments',
    icon: ClipboardCheck,
    section: 'operations',
    anyPermissions: ['staff.manage', 'staff.assignment.manage', 'audit.read'],
    indent: true,
    parentPath: '/app/staff',
  },
  {
    label: 'Compliance Alerts',
    path: '/app/staff/list?tab=alerts',
    icon: AlertTriangle,
    section: 'operations',
    anyPermissions: ['staff.manage', 'audit.read'],
    indent: true,
    parentPath: '/app/staff',
  },
  {
    label: 'Leave Requests',
    path: '/app/staff/list?tab=leaves',
    icon: CalendarDays,
    section: 'operations',
    anyPermissions: ['staff.manage', 'audit.read'],
    indent: true,
    parentPath: '/app/staff',
  },
  {
    label: 'Policies & Holidays',
    path: '/app/staff/list?tab=policies',
    icon: CalendarRange,
    section: 'operations',
    anyPermissions: ['staff.manage', 'audit.read'],
    indent: true,
    parentPath: '/app/staff',
  },
  {
    label: 'Appraisals',
    path: '/app/staff/list?tab=appraisals',
    icon: Award,
    section: 'operations',
    anyPermissions: ['staff.manage', 'audit.read'],
    indent: true,
    parentPath: '/app/staff',
  },
  {
    label: 'Disciplinary',
    path: '/app/staff/list?tab=disciplinary',
    icon: ShieldAlert,
    section: 'operations',
    anyPermissions: ['staff.manage', 'audit.read'],
    indent: true,
    parentPath: '/app/staff',
  },
  {
    label: 'Exit Clearances',
    path: '/app/staff/list?tab=offboarding',
    icon: UserMinus,
    section: 'operations',
    anyPermissions: ['staff.manage', 'audit.read'],
    indent: true,
    parentPath: '/app/staff',
  },
  {
    label: 'Organization',
    path: '/app/organization',
    icon: Landmark,
    section: 'institution',
    permission: 'organization.read',
  },
  {
    label: 'Organization List',
    path: '/app/organization/list',
    icon: Layers,
    section: 'institution',
    permission: 'organization.read',
    indent: true,
    parentPath: '/app/organization',
  },
  {
    label: 'Create Organization',
    path: '/app/organizations/new',
    icon: FolderPlus,
    section: 'institution',
    indent: true,
    parentPath: '/app/organization',
  },
  { label: 'Schools', path: '/app/schools', icon: Building2, section: 'institution' },
  {
    label: 'School List',
    path: '/app/schools/list',
    icon: Layers,
    section: 'institution',
    indent: true,
    parentPath: '/app/schools',
  },
  {
    label: 'Create School',
    path: '/app/schools/new',
    icon: FilePlus2,
    section: 'institution',
    indent: true,
    parentPath: '/app/schools',
  },
  {
    label: 'Branches',
    path: '/app/branches',
    icon: GitBranch,
    section: 'institution',
    indent: true,
    parentPath: '/app/schools',
  },
  {
    label: 'Applicants',
    path: '/app/applicants',
    icon: ClipboardList,
    section: 'institution',
    permission: 'application.read',
    indent: true,
    parentPath: '/app/schools',
  },
  {
    label: 'Application Form',
    path: '/app/apply',
    icon: FileText,
    section: 'institution',
    indent: true,
    parentPath: '/app/schools',
  },
  {
    label: 'Users',
    path: '/app/users',
    icon: Users,
    section: 'access',
    permission: 'membership.read',
  },
  {
    label: 'Users List',
    path: '/app/users/list',
    icon: Users,
    section: 'access',
    permission: 'membership.read',
    indent: true,
    parentPath: '/app/users',
  },
  {
    label: 'Add User',
    path: '/app/users/new',
    icon: UserPlus,
    section: 'access',
    permission: 'membership.create',
    indent: true,
    parentPath: '/app/users',
  },
  {
    label: 'School Memberships',
    path: '/app/memberships',
    icon: ClipboardList,
    section: 'access',
    permission: 'membership.read',
    indent: true,
    parentPath: '/app/users',
  },
  {
    label: 'User Profile',
    path: '/app/profile',
    icon: UserRound,
    section: 'access',
    indent: true,
    parentPath: '/app/users',
  },
  {
    label: 'User Details',
    path: '/app/users/details',
    icon: UserCog,
    section: 'access',
    permission: 'membership.read',
    detailKind: 'user',
    parentPath: '/app/users',
  },
  {
    label: 'Roles',
    path: '/app/roles',
    icon: Shield,
    section: 'access',
    permission: 'rbac.read',
  },
  {
    label: 'Add Role',
    path: '/app/roles/new',
    icon: ShieldPlus,
    section: 'access',
    permission: 'rbac.manage',
    indent: true,
    parentPath: '/app/roles',
  },
  {
    label: 'Permissions',
    path: '/app/permissions',
    icon: KeyRound,
    section: 'access',
    permission: 'rbac.read',
  },
  {
    label: 'Audit Logs',
    path: '/app/audit',
    icon: ScrollText,
    section: 'access',
    permission: 'audit.read',
  },
  {
    label: 'Isolation Tests',
    path: '/app/isolation',
    icon: ShieldCheck,
    section: 'system',
    platformAdminOnly: true,
  },
  {
    label: 'API Docs',
    path: '/app/api-docs',
    icon: FileCode2,
    section: 'system',
    platformAdminOnly: true,
  },
  { label: 'Settings', path: '/app/settings', icon: Settings, section: 'system' },
];

export function formatContextLabel(ctx: AuthorizedContext | null): string {
  if (!ctx) return 'No context selected';
  if (ctx.scope === 'ORGANIZATION') return ctx.organizationName;
  if (ctx.scope === 'SCHOOL') return `${ctx.schoolName ?? ctx.organizationName} · All Campuses`;
  return `${ctx.schoolName ?? ctx.organizationName} · ${ctx.campusName ?? 'Campus'}`;
}

export function formatRoleBreadcrumb(
  ctx: AuthorizedContext | null,
  roleKey: string | null | undefined
): string {
  if (!ctx) return 'Darasa360°';
  if (roleKey === 'platform_admin' || ctx.scope === 'ORGANIZATION') {
    return ctx.organizationName;
  }
  if (ctx.scope === 'SCHOOL') {
    return ctx.schoolName ?? ctx.organizationName;
  }
  if (ctx.scope === 'CAMPUS') {
    const schoolLabel = ctx.schoolName ?? ctx.organizationName;
    return ctx.campusName ? `${schoolLabel} · ${ctx.campusName}` : schoolLabel;
  }
  return ctx.schoolName ?? ctx.organizationName;
}

function formatRoleLabel(roleKey: string | null | undefined): string {
  if (!roleKey) return 'Member';
  if (roleKey === 'platform_admin') return 'Platform Admin';
  if (roleKey === 'organization_admin') return 'Organization Admin';
  if (roleKey === 'school_admin') return 'School Admin';
  if (roleKey === 'campus_admin') return 'Campus Admin';
  if (roleKey === 'gate_security') return 'Gate Security';
  if (roleKey === 'staff') return 'Staff Member';
  return roleKey
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

function formatScopeLabel(scope: ScopeLevel | 'PLATFORM'): string {
  if (scope === 'PLATFORM') return 'Platform';
  if (scope === 'ORGANIZATION') return 'Organization';
  if (scope === 'SCHOOL') return 'School';
  return 'Campus';
}

export function AppShell({
  title,
  breadcrumb,
  actions,
  flushTop = false,
  children,
}: {
  title: string;
  breadcrumb?: string;
  actions?: React.ReactNode;
  flushTop?: boolean;
  children: React.ReactNode;
}) {
  const {
    user,
    activeContext,
    activeRoleKey,
    switchRole,
    contexts,
    switchContext,
    logout,
    theme,
    toggleTheme,
    hasPermission,
  } = useAuth();
  const { path, navigate } = useRouter();
  const { notify } = useToast();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const [schoolMenuOpen, setSchoolMenuOpen] = useState(false);
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [roleMenuOpen, setRoleMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [navFilter, setNavFilter] = useState('');
  const [expandedNavGroups, setExpandedNavGroups] = useState<Record<string, boolean>>({});
  const [railTooltip, setRailTooltip] = useState<{
    label: string;
    detail?: string;
    top: number;
    left: number;
  } | null>(null);
  const switchersRef = useRef<HTMLDivElement | null>(null);

  const showRailTooltip = (el: HTMLElement, label: string, detail?: string) => {
    const rect = el.getBoundingClientRect();
    setRailTooltip({
      label,
      detail,
      top: rect.top + rect.height / 2,
      left: rect.right + 10,
    });
  };
  const hideRailTooltip = () => setRailTooltip(null);

  const toggleSidebarCollapsed = () => {
    setRailTooltip(null);
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (switchersRef.current && !switchersRef.current.contains(e.target as Node)) {
        setContextMenuOpen(false);
        setSchoolMenuOpen(false);
        setBranchMenuOpen(false);
        setRoleMenuOpen(false);
        setProfileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenuOpen(false);
        setSchoolMenuOpen(false);
        setBranchMenuOpen(false);
        setRoleMenuOpen(false);
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const [availableRoles, setAvailableRoles] = useState<
    Array<{ key: string; name: string; scopeDefault: ScopeLevel }>
  >(() =>
    SYSTEM_ROLES.map((r) => ({
      key: r.key,
      name: r.name,
      scopeDefault: r.scopeDefault,
    }))
  );

  const [platformOrganizations, setPlatformOrganizations] = useState<
    Array<{ id: string; name: string; slug: string }>
  >([]);
  const [platformSchools, setPlatformSchools] = useState<
    Array<{
      id: string;
      organizationId: string;
      name: string;
      code: string;
      operatingModel: AuthorizedContext['operatingModel'];
      organizationName: string;
    }>
  >([]);
  const [organizationSchools, setOrganizationSchools] = useState<
    Array<{
      id: string;
      organizationId: string;
      name: string;
      code: string;
      operatingModel: AuthorizedContext['operatingModel'];
      organizationName: string;
    }>
  >([]);
  const [schoolBranches, setSchoolBranches] = useState<
    Array<{
      id: string;
      name: string;
      code: string;
      isDefault: boolean;
    }>
  >([]);
  const [contextSearch, setContextSearch] = useState('');
  const [schoolSearch, setSchoolSearch] = useState('');
  const [branchSearch, setBranchSearch] = useState('');

  useEffect(() => {
    if (!user?.isPlatformAdmin) {
      setPlatformOrganizations([]);
      setPlatformSchools([]);
      return;
    }
    let cancelled = false;
    apiFetch<{
      organizations: Array<{ id: string; name: string; slug: string }>;
      schools: Array<{
        id: string;
        organizationId: string;
        name: string;
        code: string;
        operatingModel: AuthorizedContext['operatingModel'];
        organizationName: string;
      }>;
    }>('/platform/schools')
      .then((res) => {
        if (!cancelled) {
          setPlatformOrganizations(Array.isArray(res.organizations) ? res.organizations : []);
          setPlatformSchools(Array.isArray(res.schools) ? res.schools : []);
        }
      })
      .catch(() => {
        // ignore if unreachable
      });
    return () => {
      cancelled = true;
    };
  }, [user?.isPlatformAdmin, activeContext?.organizationId, activeContext?.schoolId]);

  const isPlatformAdminAccount = Boolean(user?.isPlatformAdminAccount ?? user?.isPlatformAdmin);

  useEffect(() => {
    if (!user || !isPlatformAdminAccount) return;
    let cancelled = false;
    apiFetch<{ roles: Array<{ key: string; name: string; scopeDefault: ScopeLevel }> }>(
      user.isPlatformAdmin ? '/platform/roles' : '/rbac/roles'
    )
      .then((res) => {
        if (!cancelled && Array.isArray(res.roles) && res.roles.length > 0) {
          setAvailableRoles(res.roles);
        }
      })
      .catch(() => {
        // Keep SYSTEM_ROLES fallback if roles cannot be loaded
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, user?.isPlatformAdmin, isPlatformAdminAccount, activeContext?.organizationId]);

  const currentRoleKey =
    activeRoleKey ?? activeContext?.roleKeys[0] ?? (user?.isPlatformAdmin ? 'platform_admin' : null);

  const isOrgScopedRole =
    !user?.isPlatformAdmin &&
    activeContext?.scope === 'ORGANIZATION' &&
    Boolean(activeContext?.organizationId);

  const isSchoolWideRole =
    Boolean(user?.isPlatformAdmin) ||
    activeContext?.scope === 'ORGANIZATION' ||
    activeContext?.scope === 'SCHOOL';

  useEffect(() => {
    if (user?.isPlatformAdmin || !isOrgScopedRole || !activeContext?.organizationId) {
      setOrganizationSchools([]);
      return;
    }
    let cancelled = false;
    apiFetch<{
      schools: Array<{
        id: string;
        name: string;
        code: string;
        operatingModel: AuthorizedContext['operatingModel'];
      }>;
    }>(`/organizations/${activeContext.organizationId}/schools`)
      .then((res) => {
        if (!cancelled) {
          const list = Array.isArray(res.schools) ? res.schools : [];
          setOrganizationSchools(
            list.map((s) => ({
              id: s.id,
              organizationId: activeContext.organizationId,
              name: s.name,
              code: s.code,
              operatingModel: s.operatingModel,
              organizationName: activeContext.organizationName,
            }))
          );
        }
      })
      .catch(() => {
        if (!cancelled) setOrganizationSchools([]);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.isPlatformAdmin, isOrgScopedRole, activeContext?.organizationId, activeContext?.organizationName]);

  useEffect(() => {
    if (!isSchoolWideRole || !activeContext?.schoolId) {
      setSchoolBranches([]);
      return;
    }
    let cancelled = false;
    apiFetch<{
      campuses: Array<{
        id: string;
        name: string;
        code: string;
        isDefault: boolean;
      }>;
    }>(`/schools/${activeContext.schoolId}/campuses`)
      .then((res) => {
        if (!cancelled) {
          setSchoolBranches(Array.isArray(res.campuses) ? res.campuses : []);
        }
      })
      .catch(() => {
        if (!cancelled) setSchoolBranches([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isSchoolWideRole, activeContext?.schoolId, activeContext?.organizationId]);

  const assignedRoleOptions = useMemo(() => {
    const entries: Array<{
      id: string;
      roleKey: string;
      label: string;
      subtitle: string;
      ctx: AuthorizedContext | null;
      isActive: boolean;
    }> = [];

    if (isPlatformAdminAccount) {
      entries.push({
        id: 'assigned:platform_admin',
        roleKey: 'platform_admin',
        label: 'Platform Admin',
        subtitle: 'Platform scope',
        ctx: null,
        isActive: currentRoleKey === 'platform_admin',
      });
      entries.push({
        id: 'assigned:platform_org_admin',
        roleKey: 'organization_admin',
        label: 'Organization Admin',
        subtitle: activeContext?.organizationName
          ? `${activeContext.organizationName} · Organization`
          : 'All organizations · Organization',
        ctx: null,
        isActive: currentRoleKey === 'organization_admin',
      });
    }

    for (const ctx of contexts) {
      const roles = ctx.roleKeys.length > 0 ? ctx.roleKeys : ['member'];
      for (const roleKey of roles) {
        if (isPlatformAdminAccount && roleKey === 'organization_admin' && ctx.key === activeContext?.key) {
          continue;
        }
        entries.push({
          id: `${ctx.key}:${roleKey}`,
          roleKey,
          label: formatRoleLabel(roleKey),
          subtitle: `${ctx.schoolName ?? ctx.organizationName}${ctx.campusName ? ` · ${ctx.campusName}` : ''}`,
          ctx,
          isActive: activeContext?.key === ctx.key && currentRoleKey === roleKey,
        });
      }
    }
    return entries;
  }, [contexts, activeContext, currentRoleKey, isPlatformAdminAccount]);

  const allRoleOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: Array<{
      id: string;
      roleKey: string;
      label: string;
      subtitle: string;
      ctx: AuthorizedContext | null;
      isActive: boolean;
      isAssigned: boolean;
    }> = [];

    const addOption = (
      roleKey: string,
      label: string,
      scope: ScopeLevel | 'PLATFORM'
    ) => {
      if (seen.has(roleKey)) return;
      seen.add(roleKey);
      const isPlatform = roleKey === 'platform_admin';
      const isOrgAdmin = roleKey === 'organization_admin';
      const matchingCtx = isPlatform
        ? null
        : isOrgAdmin && isPlatformAdminAccount
          ? null
          : contexts.find((c) => c.roleKeys.includes(roleKey)) ?? null;
      const isAssigned = isPlatform
        ? isPlatformAdminAccount
        : isOrgAdmin && isPlatformAdminAccount
          ? true
          : Boolean(matchingCtx);
      const isActive = isPlatform
        ? currentRoleKey === 'platform_admin'
        : isOrgAdmin && isPlatformAdminAccount
          ? currentRoleKey === 'organization_admin'
          : matchingCtx
            ? activeContext?.key === matchingCtx.key && currentRoleKey === roleKey
            : currentRoleKey === roleKey;

      options.push({
        id: `all:${roleKey}`,
        roleKey,
        label,
        subtitle: `${formatScopeLabel(scope)}${isAssigned ? '' : ' · Preview'}`,
        ctx: matchingCtx,
        isActive,
        isAssigned,
      });
    };

    addOption('platform_admin', 'Platform Admin', 'PLATFORM');
    for (const r of availableRoles) {
      addOption(
        r.key,
        formatRoleLabel(r.key) || r.name,
        r.key === 'platform_admin' ? 'PLATFORM' : r.scopeDefault
      );
    }
    return options;
  }, [availableRoles, contexts, activeContext, currentRoleKey, isPlatformAdminAccount]);

  const currentRoleLabel = formatRoleLabel(currentRoleKey);

  const { canViewSchools, canViewBranches } = getSchoolsBranchAccess(
    activeContext,
    activeRoleKey,
    Boolean(user?.isPlatformAdmin)
  );

  const effectiveRoleKey =
    currentRoleKey ?? user?.roleKey ?? (user?.isPlatformAdmin ? 'platform_admin' : 'user');
  const isSelfStudent = !user?.isPlatformAdmin && effectiveRoleKey === 'student';
  const isSelfParent = !user?.isPlatformAdmin && effectiveRoleKey === 'parent';
  const isGateSecurity = !user?.isPlatformAdmin && effectiveRoleKey === 'gate_security';
  const isSelfStaff = !user?.isPlatformAdmin && effectiveRoleKey === 'staff';
  const isSelfUser = !user?.isPlatformAdmin && (!activeContext || effectiveRoleKey === 'user');
  const isOpsLookupOnlyRole =
    !user?.isPlatformAdmin &&
    ['gate_security', 'driver', 'bus_minder'].includes(effectiveRoleKey);
  const hasParentRoleInContext = Boolean(activeContext?.roleKeys?.includes('parent'));
  const activeSchoolId = activeContext?.schoolId ?? null;
  const [hasLinkedChildren, setHasLinkedChildren] = useState(false);

  useEffect(() => {
    if (!user?.id || !activeSchoolId || isSelfParent || isSelfStudent || user.isPlatformAdmin) {
      setHasLinkedChildren(false);
      return;
    }
    let cancelled = false;
    apiFetch<{ children?: unknown[] }>('/v1/parent/children')
      .then((res) => {
        if (!cancelled) {
          setHasLinkedChildren(Array.isArray(res?.children) && res.children.length > 0);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHasLinkedChildren(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, activeSchoolId, isSelfParent, isSelfStudent, user?.isPlatformAdmin]);

  const visibleNav = NAV_ITEMS.filter((item) => {
    if (item.platformAdminOnly) return Boolean(user?.isPlatformAdmin);
    if (
      item.path === '/app/family' ||
      item.path === '/app/family/children' ||
      item.path === '/app/family/leave-pickups' ||
      item.path === '/app/family/circulars'
    ) {
      return (
        isSelfParent ||
        hasParentRoleInContext ||
        hasLinkedChildren ||
        (!user?.isPlatformAdmin && Boolean(activeContext && hasPermission('parent.self.portal')))
      );
    }
    if (item.path === '/app/apply') {
      return (
        Boolean(user?.isPlatformAdmin) ||
        isSelfUser ||
        isSelfParent ||
        Boolean(activeContext && (hasPermission('application.self.submit') || hasPermission('application.create')))
      );
    }
    if (item.path === '/app/my-applications') {
      return (
        isSelfUser ||
        isSelfStudent ||
        isSelfParent ||
        Boolean(activeContext && hasPermission('application.self.read'))
      );
    }
    if (item.path === '/app/my-profile') {
      return isSelfStudent || Boolean(activeContext && hasPermission('student.self.read'));
    }
    if (item.path === '/app/my-fees') {
      return (
        isSelfParent ||
        isSelfStudent ||
        hasParentRoleInContext ||
        hasLinkedChildren ||
        (!user?.isPlatformAdmin && Boolean(activeContext && hasPermission('finance.self.read')))
      );
    }
    if (item.path === '/app/my-assignments') {
      return (
        isSelfParent ||
        isSelfStudent ||
        hasParentRoleInContext ||
        hasLinkedChildren ||
        (!user?.isPlatformAdmin &&
          Boolean(
            activeContext &&
              (hasPermission('student.self.read') || hasPermission('student.guardian.self.read'))
          ))
      );
    }
    if (item.path === '/app/my-attendance') {
      return (
        isSelfStudent ||
        (!user?.isPlatformAdmin &&
          Boolean(
            activeContext &&
              !isSelfParent &&
              (hasPermission('attendance.self.read') || hasPermission('student.self.read'))
          ))
      );
    }
    if (
      item.path === '/app/assignments' ||
      item.path === '/app/assignments/analytics' ||
      item.path === '/app/assignments/settings'
    ) {
      if (user?.isPlatformAdmin) return true;
      if (!activeContext || isSelfUser || isSelfStudent || isSelfParent || isOpsLookupOnlyRole || isSelfStaff) return false;
      const hasStaffAssignmentRole = activeContext.roleKeys?.some((r) =>
        ['platform_admin', 'organization_admin', 'school_admin', 'academic_head', 'campus_admin', 'teacher'].includes(
          r.toLowerCase()
        )
      );
      return Boolean(
        hasStaffAssignmentRole ||
          hasPermission('academic.manage') ||
          hasPermission('academic.coursework.manage')
      );
    }
    if (item.path === '/app/attendance') {
      if (user?.isPlatformAdmin) return true;
      if (!activeContext || isSelfUser || isSelfStudent || isSelfParent || isGateSecurity || isSelfStaff) return false;
      const hasTakeRole = activeContext.roleKeys?.some((r) =>
        ['platform_admin', 'organization_admin', 'school_admin', 'academic_head', 'campus_admin', 'teacher'].includes(
          r.toLowerCase()
        )
      );
      return Boolean(hasTakeRole || hasPermission('attendance.take'));
    }
    if (item.path === '/app/attendance/monitor' || item.path === '/app/attendance/analytics') {
      if (user?.isPlatformAdmin) return true;
      if (!activeContext || isSelfUser || isSelfStudent || isSelfParent || isGateSecurity || isSelfStaff) return false;
      const hasMonitorRole = activeContext.roleKeys?.some((r) =>
        ['platform_admin', 'organization_admin', 'school_admin', 'academic_head', 'campus_admin'].includes(
          r.toLowerCase()
        )
      );
      return Boolean(hasMonitorRole || hasPermission('attendance.monitor.read'));
    }
    if (item.path === '/app/attendance/gate') {
      if (user?.isPlatformAdmin) return true;
      if (!activeContext || isSelfUser || isSelfStudent || isSelfParent || isSelfStaff) return false;
      const hasGateRole = activeContext.roleKeys?.some((r) =>
        [
          'platform_admin',
          'organization_admin',
          'school_admin',
          'campus_admin',
          'gate_security',
          'nurse',
        ].includes(r.toLowerCase())
      );
      return Boolean(hasGateRole || hasPermission('attendance.override'));
    }
    if (item.path === '/app/attendance/settings') {
      if (user?.isPlatformAdmin) return true;
      if (!activeContext || isSelfUser || isSelfStudent || isSelfParent || isGateSecurity || isSelfStaff) return false;
      const hasSettingsRole = activeContext.roleKeys?.some((r) =>
        ['platform_admin', 'organization_admin', 'school_admin', 'academic_head', 'campus_admin', 'teacher'].includes(
          r.toLowerCase()
        )
      );
      return Boolean(
        hasSettingsRole ||
          hasPermission('attendance.settings.read') ||
          hasPermission('attendance.settings.manage') ||
          hasPermission('attendance.take')
      );
    }
    if (item.path === '/app/exams') {
      if (user?.isPlatformAdmin) return true;
      if (!activeContext || isSelfUser || isSelfStudent || isSelfParent || isGateSecurity || isSelfStaff) return false;
      const hasExamStaffRole = activeContext.roleKeys?.some((r) =>
        [
          'school_admin',
          'campus_admin',
          'organization_admin',
          'academic_head',
          'teacher',
          'platform_admin',
        ].includes(r.toLowerCase())
      );
      return Boolean(
        hasExamStaffRole ||
          hasPermission('exams.read') ||
          hasPermission('exams.manage') ||
          hasPermission('exams.fee_clearance.bypass')
      );
    }
    if (item.path === '/app/report-cards') {
      if (user?.isPlatformAdmin) return true;
      if (!activeContext || isSelfUser || isSelfStudent || isSelfParent || isGateSecurity || isSelfStaff) return false;
      const hasExamAdminRole = activeContext.roleKeys?.some((r) =>
        [
          'school_admin',
          'campus_admin',
          'organization_admin',
          'academic_head',
          'platform_admin',
        ].includes(r.toLowerCase())
      );
      return Boolean(
        hasExamAdminRole ||
          hasPermission('exams.manage') ||
          hasPermission('exams.fee_clearance.bypass')
      );
    }
    if (item.path === '/app/parents') {
      if (user?.isPlatformAdmin) return true;
      if (!activeContext || isSelfUser || isSelfStudent || isSelfParent || isOpsLookupOnlyRole || isSelfStaff) {
        return false;
      }
      const roleKeys = activeContext.roleKeys?.map((r) => r.toLowerCase()) ?? [];
      return Boolean(
        hasPermission('guardian.read') ||
          hasPermission('guardian.manage') ||
          hasPermission('parent.link.manage') ||
          hasPermission('parent.leave.review') ||
          hasPermission('parent.announcement.manage') ||
          roleKeys.some((r) =>
            ['school_admin', 'campus_admin', 'organization_admin', 'teacher'].includes(r)
          )
      );
    }
    if (item.path === '/app/parents/management') {
      if (user?.isPlatformAdmin) return true;
      if (!activeContext || isSelfUser || isSelfStudent || isSelfParent || isSelfStaff) return false;
      return Boolean(
        hasPermission('parent.link.manage') ||
          activeContext.roleKeys?.some((r) =>
            ['school_admin', 'campus_admin', 'organization_admin'].includes(r.toLowerCase())
          )
      );
    }
    if (item.path === '/app/leave-requests') {
      if (user?.isPlatformAdmin) return true;
      if (!activeContext || isSelfUser || isSelfStudent || isSelfParent || isSelfStaff) return false;
      return Boolean(
        hasPermission('parent.leave.review') ||
          activeContext.roleKeys?.some((r) =>
            ['school_admin', 'campus_admin', 'teacher', 'nurse', 'organization_admin'].includes(
              r.toLowerCase()
            )
          )
      );
    }
    if (item.path === '/app/gate-pickups') {
      if (user?.isPlatformAdmin) return true;
      if (!activeContext || isSelfUser || isSelfStudent || isSelfParent || isSelfStaff) return false;
      return Boolean(
        hasPermission('parent.pickup.verify') ||
          activeContext.roleKeys?.some((r) =>
            ['school_admin', 'campus_admin', 'gate_security', 'organization_admin'].includes(
              r.toLowerCase()
            )
          )
      );
    }
    if (item.path === '/app/announcements') {
      if (user?.isPlatformAdmin) return true;
      if (!activeContext || isSelfUser || isSelfStudent || isSelfParent || isSelfStaff) return false;
      return Boolean(
        hasPermission('parent.announcement.manage') ||
          activeContext.roleKeys?.some((r) =>
            ['school_admin', 'campus_admin', 'organization_admin'].includes(r.toLowerCase())
          )
      );
    }
    if (item.path === '/app/dashboard') {
      return !isSelfUser && !isSelfStudent && !isSelfParent;
    }
    if (item.path === '/app/organizations/new') {
      return (
        Boolean(user?.isPlatformAdmin) ||
        hasPermission('organization.create') ||
        (contexts.length === 0 && !isSelfStudent && !isSelfParent)
      );
    }
    if (item.path === '/app/schools' || item.path === '/app/schools/list' || item.path === '/app/schools/new') {
      return canViewSchools;
    }
    if (item.path === '/app/branches') return canViewBranches;
    if (item.path === '/app/roles/new') {
      return (
        Boolean(user?.isPlatformAdmin) ||
        Boolean(
          activeContext &&
            activeContext.scope === 'ORGANIZATION' &&
            hasPermission('rbac.manage')
        )
      );
    }
    if (item.path === '/app/roles' || item.path === '/app/permissions') {
      return (
        Boolean(user?.isPlatformAdmin) ||
        Boolean(
          activeContext &&
            !isSelfUser &&
            !isSelfStudent &&
            !isSelfParent &&
            (hasPermission('rbac.read') ||
              hasPermission('rbac.manage') ||
              hasPermission('membership.role.assign'))
        )
      );
    }
    if (
      item.path === '/app/students' ||
      item.path === '/app/students/list' ||
      item.path === '/app/students/clearance'
    ) {
      if (user?.isPlatformAdmin) return true;
      if (!activeContext || isSelfUser || isSelfStudent || isSelfParent || isSelfStaff || isOpsLookupOnlyRole) {
        return false;
      }
      return hasPermission('student.read');
    }
    if (item.path === '/app/students/assignments') {
      return (
        Boolean(user?.isPlatformAdmin) ||
        Boolean(
          activeContext &&
            !isSelfUser &&
            !isSelfStudent &&
            !isSelfParent &&
            !isSelfStaff &&
            !isOpsLookupOnlyRole &&
            (hasPermission('placement.manage') ||
              hasPermission('enrollment.manage') ||
              hasPermission('academic.coursework.manage') ||
              hasPermission('student.create') ||
              hasPermission('audit.read'))
        )
      );
    }
    if (item.anyPermissions && item.anyPermissions.length > 0) {
      if (user?.isPlatformAdmin) return true;
      if (!activeContext || isSelfUser || isSelfStudent || isSelfParent) return false;
      return item.anyPermissions.some((perm) => hasPermission(perm));
    }
    if (!item.permission) return true;
    if (user?.isPlatformAdmin) return true;
    if (!activeContext || isSelfUser || isSelfStudent || isSelfParent) return false;
    return hasPermission(item.permission);
  });

  const navGroups = useMemo(() => {
    const visiblePathSet = new Set(visibleNav.map((navItem) => navItem.path));
    const groups: Array<{ item: NavItem; section: NavSection; children: NavItem[] }> = [];
    const groupByParent = new Map<
      string,
      { item: NavItem; section: NavSection; children: NavItem[] }
    >();

    for (const item of visibleNav) {
      if (item.parentPath && visiblePathSet.has(item.parentPath)) {
        const parentGroup = groupByParent.get(item.parentPath);
        if (parentGroup) {
          parentGroup.children.push(item);
          continue;
        }
      }
      const effectiveSection: NavSection =
        item.parentPath && !visiblePathSet.has(item.parentPath)
          ? item.path === '/app/apply'
            ? 'primary'
            : item.path === '/app/profile'
              ? 'system'
              : item.section
          : item.section;
      const group = { item, section: effectiveSection, children: [] as NavItem[] };
      groups.push(group);
      groupByParent.set(item.path, group);
    }
    return groups;
  }, [visibleNav]);

  const normalizedNavFilter = navFilter.trim().toLowerCase();

  const navSections = useMemo(() => {
    const filteredGroups = !normalizedNavFilter
      ? navGroups
      : navGroups
          .map((group) => {
            const parentMatch = group.item.label.toLowerCase().includes(normalizedNavFilter);
            const matchingChildren = group.children.filter((child) =>
              child.label.toLowerCase().includes(normalizedNavFilter)
            );
            if (parentMatch) return group;
            if (matchingChildren.length > 0) {
              return { ...group, children: matchingChildren };
            }
            return null;
          })
          .filter(
            (g): g is { item: NavItem; section: NavSection; children: NavItem[] } => g !== null
          );

    return NAV_SECTION_ORDER.map((sec) => ({
      ...sec,
      groups: filteredGroups.filter((group) => group.section === sec.id),
    })).filter((sec) => sec.groups.length > 0);
  }, [navGroups, normalizedNavFilter]);

  const activeParentPathKey = useMemo(() => {
    const keys: string[] = [];
    for (const group of navGroups) {
      if (group.children.length > 0 && group.children.some((child) => isNavItemActive(child, path))) {
        keys.push(group.item.path);
      }
    }
    return keys.join('|');
  }, [navGroups, path]);

  useEffect(() => {
    if (!activeParentPathKey) return;
    const keys = activeParentPathKey.split('|').filter(Boolean);
    setExpandedNavGroups((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const key of keys) {
        if (!next[key]) {
          next[key] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [activeParentPathKey]);

  const platformGroups = useMemo(() => {
    if (!user?.isPlatformAdmin) return [];
    const q = contextSearch.trim().toLowerCase();
    const schoolsByOrganization = new Map<string, typeof platformSchools>();
    for (const s of platformSchools) {
      const list = schoolsByOrganization.get(s.organizationId) ?? [];
      list.push(s);
      schoolsByOrganization.set(s.organizationId, list);
    }

    return platformOrganizations
      .map((t) => {
        const organizationSchools = schoolsByOrganization.get(t.id) ?? [];
        const organizationMatches = !q || t.name.toLowerCase().includes(q) || t.slug.toLowerCase().includes(q);
        const matchingSchools = organizationMatches
          ? organizationSchools
          : organizationSchools.filter(
              (s) => s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q)
            );
        if (!organizationMatches && matchingSchools.length === 0) return null;

        const organizationCtx: AuthorizedContext = {
          key: `ORGANIZATION:${t.id}`,
          scope: 'ORGANIZATION',
          organizationId: t.id,
          organizationName: t.name,
          schoolId: null,
          schoolName: null,
          schoolCode: null,
          operatingModel: null,
          campusId: null,
          campusName: null,
          campusCode: null,
          isDefaultCampus: false,
          roleKeys: ['platform_admin', 'organization_admin'],
          permissions: [],
        };

        const schoolContexts: AuthorizedContext[] = matchingSchools.map((s) => ({
          key: `SCHOOL:${t.id}:${s.id}`,
          scope: 'SCHOOL',
          organizationId: t.id,
          organizationName: t.name,
          schoolId: s.id,
          schoolName: s.name,
          schoolCode: s.code,
          operatingModel: s.operatingModel,
          campusId: null,
          campusName: null,
          campusCode: null,
          isDefaultCampus: false,
          roleKeys: ['platform_admin', 'organization_admin'],
          permissions: [],
        }));

        return { organization: t, organizationCtx, schools: schoolContexts };
      })
      .filter((g): g is NonNullable<typeof g> => g !== null);
  }, [user?.isPlatformAdmin, platformOrganizations, platformSchools, contextSearch]);

  const showContextSearch = Boolean(user?.isPlatformAdmin) && platformOrganizations.length >= 5;

  const platformSchoolCountByOrganization = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of platformSchools) {
      counts.set(s.organizationId, (counts.get(s.organizationId) ?? 0) + 1);
    }
    return counts;
  }, [platformSchools]);

  const scopedPlatformSchools = useMemo(() => {
    if (!user?.isPlatformAdmin) return [];
    const base = activeContext?.organizationId
      ? platformSchools.filter((s) => s.organizationId === activeContext.organizationId)
      : platformSchools;
    const q = schoolSearch.trim().toLowerCase();
    const filtered = q
      ? base.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            s.code.toLowerCase().includes(q) ||
            s.organizationName.toLowerCase().includes(q)
        )
      : base;
    return filtered.map((s): AuthorizedContext => ({
      key: `SCHOOL:${s.organizationId}:${s.id}`,
      scope: 'SCHOOL',
      organizationId: s.organizationId,
      organizationName: s.organizationName,
      schoolId: s.id,
      schoolName: s.name,
      schoolCode: s.code,
      operatingModel: s.operatingModel,
      campusId: null,
      campusName: null,
      campusCode: null,
      isDefaultCampus: false,
      roleKeys: ['platform_admin', 'organization_admin'],
      permissions: [],
    }));
  }, [user?.isPlatformAdmin, platformSchools, activeContext?.organizationId, schoolSearch]);

  const totalScopedSchoolCount = useMemo(() => {
    if (!user?.isPlatformAdmin) return 0;
    return activeContext?.organizationId
      ? platformSchools.filter((s) => s.organizationId === activeContext.organizationId).length
      : platformSchools.length;
  }, [user?.isPlatformAdmin, platformSchools, activeContext?.organizationId]);

  const assignedSchoolContexts = useMemo<AuthorizedContext[]>(() => {
    if (user?.isPlatformAdmin || isOrgScopedRole) return [];
    const seen = new Map<string, AuthorizedContext>();
    for (const ctx of contexts) {
      if (!ctx.schoolId) continue;
      const existing = seen.get(ctx.schoolId);
      if (!existing || (existing.scope === 'CAMPUS' && ctx.scope === 'SCHOOL')) {
        seen.set(ctx.schoolId, ctx);
      }
    }
    return Array.from(seen.values());
  }, [user?.isPlatformAdmin, isOrgScopedRole, contexts]);

  const assignedCampusContexts = useMemo<AuthorizedContext[]>(() => {
    if (isSchoolWideRole) return [];
    const seen = new Map<string, AuthorizedContext>();
    for (const ctx of contexts) {
      if (!ctx.campusId) continue;
      if (!seen.has(ctx.campusId)) {
        seen.set(ctx.campusId, ctx);
      }
    }
    return Array.from(seen.values());
  }, [isSchoolWideRole, contexts]);

  const schoolSwitcherMode: 'platform' | 'organization' | 'assigned' | null = user?.isPlatformAdmin
    ? 'platform'
    : isOrgScopedRole && activeContext?.organizationId && organizationSchools.length > 0
      ? 'organization'
      : assignedSchoolContexts.length > 1
        ? 'assigned'
        : null;

  const schoolSwitcherOptions = useMemo<AuthorizedContext[]>(() => {
    if (schoolSwitcherMode === 'platform') return scopedPlatformSchools;
    const q = schoolSearch.trim().toLowerCase();
    if (schoolSwitcherMode === 'organization') {
      const filtered = q
        ? organizationSchools.filter(
            (s) => s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q)
          )
        : organizationSchools;
      return filtered.map((s) => ({
        key: `SCHOOL:${s.organizationId}:${s.id}`,
        scope: 'ORGANIZATION',
        organizationId: s.organizationId,
        organizationName: s.organizationName,
        schoolId: s.id,
        schoolName: s.name,
        schoolCode: s.code,
        operatingModel: s.operatingModel,
        campusId: null,
        campusName: null,
        campusCode: null,
        isDefaultCampus: false,
        roleKeys: activeContext?.roleKeys.length ? activeContext.roleKeys : ['organization_admin'],
        permissions: activeContext?.permissions ?? [],
      }));
    }
    if (schoolSwitcherMode === 'assigned') {
      return q
        ? assignedSchoolContexts.filter(
            (s) =>
              (s.schoolName ?? '').toLowerCase().includes(q) ||
              (s.schoolCode ?? '').toLowerCase().includes(q) ||
              s.organizationName.toLowerCase().includes(q)
          )
        : assignedSchoolContexts;
    }
    return [];
  }, [
    schoolSwitcherMode,
    scopedPlatformSchools,
    organizationSchools,
    assignedSchoolContexts,
    schoolSearch,
    activeContext?.permissions,
  ]);

  const totalSchoolOptionCount =
    schoolSwitcherMode === 'platform'
      ? totalScopedSchoolCount
      : schoolSwitcherMode === 'organization'
        ? organizationSchools.length
        : schoolSwitcherMode === 'assigned'
          ? assignedSchoolContexts.length
          : 0;

  const showSchoolSearch = Boolean(schoolSwitcherMode) && totalSchoolOptionCount >= 5;
  const allowAllSchoolsOption =
    schoolSwitcherMode === 'platform' || schoolSwitcherMode === 'organization';

  const branchSwitcherMode: 'school' | 'assigned' | null =
    isSchoolWideRole && activeContext?.schoolId && schoolBranches.length > 1
      ? 'school'
      : assignedCampusContexts.length > 1
        ? 'assigned'
        : null;

  const branchSwitcherOptions = useMemo<AuthorizedContext[]>(() => {
    const q = branchSearch.trim().toLowerCase();
    if (branchSwitcherMode === 'school' && activeContext) {
      const filtered = q
        ? schoolBranches.filter(
            (b) => b.name.toLowerCase().includes(q) || b.code.toLowerCase().includes(q)
          )
        : schoolBranches;
      return filtered.map((b) => ({
        ...activeContext,
        key: `CAMPUS:${activeContext.organizationId}:${activeContext.schoolId}:${b.id}`,
        campusId: b.id,
        campusName: b.name,
        campusCode: b.code,
        isDefaultCampus: b.isDefault,
      }));
    }
    if (branchSwitcherMode === 'assigned') {
      return q
        ? assignedCampusContexts.filter(
            (c) =>
              (c.campusName ?? '').toLowerCase().includes(q) ||
              (c.campusCode ?? '').toLowerCase().includes(q) ||
              (c.schoolName ?? '').toLowerCase().includes(q)
          )
        : assignedCampusContexts;
    }
    return [];
  }, [branchSwitcherMode, activeContext, schoolBranches, assignedCampusContexts, branchSearch]);

  const allBranchesContext = useMemo<AuthorizedContext | null>(() => {
    if (branchSwitcherMode !== 'school' || !activeContext) return null;
    return {
      ...activeContext,
      key: `${activeContext.scope}:${activeContext.organizationId}:${activeContext.schoolId ?? ''}`,
      campusId: null,
      campusName: null,
      campusCode: null,
      isDefaultCampus: false,
    };
  }, [branchSwitcherMode, activeContext]);

  const totalBranchOptionCount =
    branchSwitcherMode === 'school'
      ? schoolBranches.length
      : branchSwitcherMode === 'assigned'
        ? assignedCampusContexts.length
        : 0;

  const showBranchSearch = Boolean(branchSwitcherMode) && totalBranchOptionCount >= 5;

  const activeOrganizationContext = useMemo<AuthorizedContext | null>(() => {
    if (!activeContext?.organizationId) return null;
    if (!user?.isPlatformAdmin && !isOrgScopedRole) return null;
    return {
      key: `ORGANIZATION:${activeContext.organizationId}`,
      scope: 'ORGANIZATION',
      organizationId: activeContext.organizationId,
      organizationName: activeContext.organizationName,
      schoolId: null,
      schoolName: null,
      schoolCode: null,
      operatingModel: null,
      campusId: null,
      campusName: null,
      campusCode: null,
      isDefaultCampus: false,
      roleKeys: user?.isPlatformAdmin
        ? ['platform_admin', 'organization_admin']
        : activeContext.roleKeys.length
          ? activeContext.roleKeys
          : ['organization_admin'],
      permissions: user?.isPlatformAdmin ? [] : activeContext.permissions,
    };
  }, [
    user?.isPlatformAdmin,
    isOrgScopedRole,
    activeContext?.organizationId,
    activeContext?.organizationName,
    activeContext?.roleKeys,
    activeContext?.permissions,
  ]);

  const handleSwitch = async (ctx: AuthorizedContext | null, nextRoleKey?: string) => {
    setContextMenuOpen(false);
    setSchoolMenuOpen(false);
    setBranchMenuOpen(false);
    setRoleMenuOpen(false);
    setContextSearch('');
    setSchoolSearch('');
    setBranchSearch('');
    try {
      if (ctx && nextRoleKey) {
        await switchRole(nextRoleKey, ctx);
        notify('success', `Switched to ${formatRoleLabel(nextRoleKey)} · ${formatContextLabel(ctx)}.`);
      } else {
        const clearingSchool =
          Boolean(ctx && !ctx.schoolId && ctx.scope === 'ORGANIZATION' && activeContext?.schoolId);
        const clearingBranch =
          Boolean(ctx && ctx.schoolId && !ctx.campusId && activeContext?.campusId);
        await switchContext(ctx);
        notify(
          'success',
          !ctx
            ? 'Switched to All Organizations (Platform view).'
            : clearingSchool
              ? `Switched to All Schools in ${ctx.organizationName}.`
              : clearingBranch
                ? `Switched to All Branches in ${ctx.schoolName ?? ctx.organizationName}.`
                : `Switched context to ${formatContextLabel(ctx)}.`
        );
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to switch context.');
    }
  };

  const handleRoleSelect = async (entry: {
    roleKey: string;
    ctx: AuthorizedContext | null;
    isAssigned?: boolean;
  }) => {
    setRoleMenuOpen(false);
    setBranchMenuOpen(false);
    setSchoolMenuOpen(false);
    try {
      await switchRole(entry.roleKey, entry.ctx);
      notify(
        'success',
        entry.isAssigned === false
          ? `Switched to ${formatRoleLabel(entry.roleKey)} privileges.`
          : `Active role set to ${formatRoleLabel(entry.roleKey)}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to switch role.');
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', true);
  };

  useEffect(() => {
    try {
      const applicantMatch = path.match(/^\/app\/applicants\/([^/]+)$/);
      if (applicantMatch && applicantMatch[1] !== 'details') {
        localStorage.setItem(LAST_APPLICANT_ID_KEY, decodeURIComponent(applicantMatch[1]));
      }
      const studentMatch = path.match(/^\/app\/students\/([^/]+)$/);
      if (
        studentMatch &&
        studentMatch[1] !== 'list' &&
        studentMatch[1] !== 'new' &&
        studentMatch[1] !== 'details' &&
        studentMatch[1] !== 'applicants' &&
        studentMatch[1] !== 'assignments'
      ) {
        localStorage.setItem(LAST_STUDENT_ID_KEY, decodeURIComponent(studentMatch[1]));
      }
      const staffMatch = path.match(/^\/app\/staff\/([^/]+)$/);
      if (
        staffMatch &&
        staffMatch[1] !== 'list' &&
        staffMatch[1] !== 'new' &&
        staffMatch[1] !== 'details' &&
        staffMatch[1] !== 'assignments'
      ) {
        localStorage.setItem(LAST_STAFF_ID_KEY, decodeURIComponent(staffMatch[1]));
      }
      const userMatch = path.match(/^\/app\/users\/([^/]+)$/);
      if (userMatch && userMatch[1] !== 'details' && userMatch[1] !== 'new' && userMatch[1] !== 'list') {
        localStorage.setItem(LAST_USER_ID_KEY, decodeURIComponent(userMatch[1]));
      }
    } catch {
      // ignore storage errors
    }
  }, [path]);

  const handleOpenDetailNav = async (kind: DetailNavKind) => {
    setSidebarOpen(false);
    const configByKind: Record<
      DetailNavKind,
      { storageKey: string; baseRoute: string; detailRegex: RegExp; emptyMessage: string }
    > = {
      applicant: {
        storageKey: LAST_APPLICANT_ID_KEY,
        baseRoute: '/app/applicants',
        detailRegex: /^\/app\/applicants\/(?!details$)[^/]+$/,
        emptyMessage: 'No applicant records available yet. Select an applicant from the list.',
      },
      student: {
        storageKey: LAST_STUDENT_ID_KEY,
        baseRoute: '/app/students',
        detailRegex: /^\/app\/students\/(?!list$|new$|details$|applicants$|assignments$)[^/]+$/,
        emptyMessage: 'No student records available yet. Select a student from the list.',
      },
      staff: {
        storageKey: LAST_STAFF_ID_KEY,
        baseRoute: '/app/staff',
        detailRegex: /^\/app\/staff\/(?!list$|new$|details$|assignments$)[^/]+$/,
        emptyMessage: 'No staff records available yet. Select a staff member from the list.',
      },
      user: {
        storageKey: LAST_USER_ID_KEY,
        baseRoute: '/app/users',
        detailRegex: /^\/app\/users\/(?!details$|new$|list$)[^/]+$/,
        emptyMessage: 'No user records available yet. Select a user from the list.',
      },
    };
    const { storageKey, baseRoute, detailRegex, emptyMessage } = configByKind[kind];

    if (detailRegex.test(path)) {
      return;
    }

    let rememberedId: string | null = null;
    try {
      rememberedId = localStorage.getItem(storageKey);
    } catch {
      rememberedId = null;
    }

    if (rememberedId && kind !== 'user') {
      try {
        const endpoint =
          kind === 'applicant'
            ? `/applicants/${encodeURIComponent(rememberedId)}`
            : kind === 'student'
              ? `/students/${encodeURIComponent(rememberedId)}`
              : `/staff/${encodeURIComponent(rememberedId)}`;
        await apiFetch(endpoint);
        navigate(`${baseRoute}/${encodeURIComponent(rememberedId)}`);
        return;
      } catch {
        // Fall through to look up an accessible record in the current scope
      }
    }

    try {
      let targetId: string | null = null;
      if (kind === 'user') {
        const data = await apiFetch<{ users?: Array<{ id: string }> }>('/users/directory');
        const list = data.users ?? [];
        if (rememberedId && list.some((u) => u.id === rememberedId)) {
          targetId = rememberedId;
        } else {
          targetId = list[0]?.id ?? null;
        }
      } else if (kind === 'applicant') {
        let schoolId = activeContext?.schoolId ?? null;
        if (!schoolId) {
          const schoolRes = await apiFetch<{ schools?: Array<{ id: string }> }>('/schools');
          schoolId = schoolRes.schools?.[0]?.id ?? null;
        }
        if (schoolId) {
          const data = await apiFetch<{ items?: Array<{ id: string }> }>(
            `/schools/${encodeURIComponent(schoolId)}/applicants?limit=1`
          );
          targetId = data.items?.[0]?.id ?? null;
        }
      } else if (kind === 'student') {
        if (activeContext?.schoolId) {
          const data = await apiFetch<{ items?: Array<{ id: string }>; students?: Array<{ id: string }> }>(
            `/schools/${encodeURIComponent(activeContext.schoolId)}/students?limit=1`
          );
          targetId = data.items?.[0]?.id ?? data.students?.[0]?.id ?? null;
        } else if (user?.isPlatformAdmin) {
          const params = new URLSearchParams({ limit: '1' });
          if (activeContext?.organizationId) {
            params.set('organizationId', activeContext.organizationId);
          }
          const data = await apiFetch<{ students?: Array<{ id: string }> }>(
            `/platform/students?${params.toString()}`
          );
          targetId = data.students?.[0]?.id ?? null;
        }
      } else {
        if (activeContext?.schoolId) {
          const data = await apiFetch<{ staff?: Array<{ id: string }> }>(
            `/schools/${encodeURIComponent(activeContext.schoolId)}/staff`
          );
          targetId = data.staff?.[0]?.id ?? null;
        } else if (user?.isPlatformAdmin) {
          const params = new URLSearchParams();
          if (activeContext?.organizationId) {
            params.set('organizationId', activeContext.organizationId);
          }
          const qs = params.toString();
          const data = await apiFetch<{ staff?: Array<{ id: string }> }>(
            `/platform/staff${qs ? `?${qs}` : ''}`
          );
          targetId = data.staff?.[0]?.id ?? null;
        }
      }

      if (targetId) {
        try {
          localStorage.setItem(storageKey, targetId);
        } catch {
          // ignore storage errors
        }
        navigate(`${baseRoute}/${encodeURIComponent(targetId)}`);
        return;
      }
    } catch {
      // fall back to roster page below
    }

    notify('error', emptyMessage);
    navigate(baseRoute);
  };

  const renderSidebar = (isRail: boolean) => {
    const footerCaption = isSelfUser ? user?.email : currentRoleLabel || user?.email;

    return (
      <div className="flex flex-col h-full text-slate-700 dark:text-slate-300">
        {/* Brand Header */}
        <div
          className={`h-16 border-b border-slate-200/80 dark:border-slate-800 flex items-center shrink-0 ${
            isRail ? 'justify-center px-2' : 'justify-between pl-4 pr-3'
          }`}
        >
          <button
            type="button"
            aria-label={isRail ? 'Darasa360° Home' : undefined}
            onMouseEnter={
              isRail ? (e) => showRailTooltip(e.currentTarget, 'Darasa360°', 'Go to home') : undefined
            }
            onMouseLeave={isRail ? hideRailTooltip : undefined}
            onFocus={
              isRail ? (e) => showRailTooltip(e.currentTarget, 'Darasa360°', 'Go to home') : undefined
            }
            onBlur={isRail ? hideRailTooltip : undefined}
            onClick={() => {
              hideRailTooltip();
              navigate(
                isSelfStudent
                  ? '/app/my-profile'
                  : isSelfParent
                    ? '/app/my-applications'
                    : isSelfUser
                      ? '/app/apply'
                      : '/app/dashboard'
              );
            }}
            className="focus-visible:outline-2 focus-visible:outline-slate-400 dark:focus-visible:outline-slate-500 rounded-lg p-1 transition-opacity hover:opacity-85"
          >
            <BrandLogo size={26} tone="auto" showWordmark={!isRail} />
          </button>

          {!isRail && (
            <>
              <button
                type="button"
                onClick={toggleSidebarCollapsed}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="hidden lg:inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-slate-400 dark:focus-visible:outline-slate-500"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Close navigation menu"
                className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </>
          )}
        </div>

        {/* Rail Expand Button or Quick Filter */}
        {isRail ? (
          <div className="px-3 pt-3 pb-1 flex justify-center shrink-0">
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              aria-label="Expand sidebar"
              onMouseEnter={(e) =>
                showRailTooltip(e.currentTarget, 'Expand sidebar', 'Show navigation labels')
              }
              onMouseLeave={hideRailTooltip}
              onFocus={(e) =>
                showRailTooltip(e.currentTarget, 'Expand sidebar', 'Show navigation labels')
              }
              onBlur={hideRailTooltip}
              className="w-10 h-9 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-slate-400 dark:focus-visible:outline-slate-500"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="px-3.5 pt-3.5 pb-2 shrink-0">
            <div className="relative flex items-center">
              <Search
                aria-hidden="true"
                className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 pointer-events-none absolute left-3"
              />
              <input
                type="text"
                value={navFilter}
                onChange={(e) => setNavFilter(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setNavFilter('');
                  }
                }}
                placeholder="Jump to page…"
                aria-label="Filter navigation menu"
                className="w-full h-9 pl-8.5 pr-8 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100/70 dark:hover:bg-slate-800 text-[13px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-slate-400 dark:focus:border-slate-500 focus:ring-2 focus:ring-slate-200/80 dark:focus:ring-slate-700/50 transition-colors"
              />
              {navFilter && (
                <button
                  type="button"
                  onClick={() => setNavFilter('')}
                  aria-label="Clear menu filter"
                  className="absolute right-2 p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Primary Navigation */}
        <nav
          onScroll={isRail ? hideRailTooltip : undefined}
          className={`flex-1 overflow-y-auto overscroll-contain ${
            isRail ? 'px-3 py-2 space-y-2' : 'px-3 py-1.5'
          }`}
          aria-label="Primary navigation"
        >
          {navSections.length === 0 ? (
            !isRail && (
              <div className="px-3 py-8 text-center">
                <p className="text-[13px] font-medium text-slate-600 dark:text-slate-300">
                  No matching pages
                </p>
                <button
                  type="button"
                  onClick={() => setNavFilter('')}
                  className="mt-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 underline underline-offset-2 hover:opacity-75"
                >
                  Clear filter
                </button>
              </div>
            )
          ) : (
            navSections.map((sec, secIdx) => (
              <div
                key={sec.id}
                className={
                  secIdx === 0
                    ? undefined
                    : isRail
                      ? 'pt-2 border-t border-slate-200/80 dark:border-slate-800'
                      : 'mt-3.5 pt-3 border-t border-slate-200/70 dark:border-slate-800'
                }
              >
                {!isRail && sec.label && (
                  <p className="px-2.5 pb-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500 tracking-wide select-none">
                    {sec.label}
                  </p>
                )}

                <div className={isRail ? 'space-y-1 flex flex-col items-center' : 'space-y-0.5'}>
                  {sec.groups.map((group) => {
                    const { item, children } = group;
                    const Icon = item.icon;
                    const active = isNavItemActive(item, path);
                    const hasActiveChild = children.some((child) => isNavItemActive(child, path));

                    if (isRail) {
                      const railHighlighted = active || hasActiveChild;
                      const tooltipDetail =
                        children.length > 0
                          ? children.map((c) => c.label).join(' · ')
                          : undefined;
                      return (
                        <button
                          key={item.path}
                          type="button"
                          aria-label={item.label}
                          aria-current={active ? 'page' : undefined}
                          onMouseEnter={(e) =>
                            showRailTooltip(e.currentTarget, item.label, tooltipDetail)
                          }
                          onMouseLeave={hideRailTooltip}
                          onFocus={(e) =>
                            showRailTooltip(e.currentTarget, item.label, tooltipDetail)
                          }
                          onBlur={hideRailTooltip}
                          onClick={() => {
                            hideRailTooltip();
                            if (item.detailKind) {
                              void handleOpenDetailNav(item.detailKind);
                            } else {
                              navigate(item.path);
                            }
                          }}
                          className={`w-10 h-10 inline-flex items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-slate-400 dark:focus-visible:outline-slate-500 ${
                            railHighlighted
                              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                          }`}
                        >
                          <Icon className="w-[18px] h-[18px] shrink-0" />
                        </button>
                      );
                    }

                    const hasChildren = children.length > 0;
                    const isFiltering = Boolean(normalizedNavFilter);
                    const isExpanded =
                      hasChildren && (isFiltering || Boolean(expandedNavGroups[item.path]));
                    const panelId = `nav-group-${item.path.replace(/[^a-zA-Z0-9_-]/g, '-')}`;

                    const rowClasses = active
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-950 dark:text-white font-semibold'
                      : hasActiveChild
                        ? 'bg-slate-50 dark:bg-slate-800/50 text-slate-900 dark:text-slate-100 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800'
                        : 'text-slate-700 dark:text-slate-300 font-medium hover:bg-slate-100/80 dark:hover:bg-slate-800/60 hover:text-slate-950 dark:hover:text-white';

                    return (
                      <div key={item.path}>
                        <div
                          className={`group flex items-center rounded-lg transition-colors ${rowClasses}`}
                        >
                          <button
                            type="button"
                            aria-current={active ? 'page' : undefined}
                            onClick={() => {
                              if (item.detailKind) {
                                void handleOpenDetailNav(item.detailKind);
                              } else {
                                navigate(item.path);
                                setSidebarOpen(false);
                              }
                              if (hasChildren) {
                                setExpandedNavGroups((prev) => ({
                                  ...prev,
                                  [item.path]: true,
                                }));
                              }
                            }}
                            className={`flex-1 min-w-0 flex items-center gap-2.5 pl-2.5 py-2 text-[13.5px] text-left rounded-lg whitespace-nowrap focus-visible:outline-2 focus-visible:outline-slate-400 dark:focus-visible:outline-slate-500 ${
                              hasChildren ? 'pr-1' : 'pr-2.5'
                            }`}
                          >
                            <Icon
                              className={`w-[17px] h-[17px] shrink-0 transition-colors ${
                                active || hasActiveChild
                                  ? 'text-slate-900 dark:text-slate-100'
                                  : 'text-slate-400 dark:text-slate-500 group-hover:text-slate-700 dark:group-hover:text-slate-300'
                              }`}
                            />
                            <span className="truncate">{item.label}</span>
                          </button>

                          {hasChildren && !isFiltering && (
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              aria-controls={panelId}
                              aria-label={
                                isExpanded ? `Collapse ${item.label}` : `Expand ${item.label}`
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedNavGroups((prev) => ({
                                  ...prev,
                                  [item.path]: !prev[item.path],
                                }));
                              }}
                              className="mr-1 inline-flex items-center gap-1 px-1.5 h-7 rounded-md text-slate-400 hover:text-slate-900 dark:text-slate-500 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-slate-400 dark:focus-visible:outline-slate-500"
                            >
                              {!isExpanded && (
                                <span className="font-mono text-[10.5px] tabular-nums text-slate-400 dark:text-slate-500">
                                  {children.length}
                                </span>
                              )}
                              <ChevronRight
                                className={`w-3.5 h-3.5 transition-transform duration-200 motion-reduce:transition-none ${
                                  isExpanded ? 'rotate-90 text-slate-600 dark:text-slate-300' : ''
                                }`}
                              />
                            </button>
                          )}
                        </div>

                        {hasChildren && (
                          <div
                            id={panelId}
                            aria-hidden={!isExpanded}
                            className={`grid transition-[grid-template-rows,opacity,margin] duration-200 ease-out motion-reduce:transition-none ${
                              isExpanded
                                ? 'mt-1 mb-1.5 grid-rows-[1fr] opacity-100'
                                : 'mt-0 mb-0 grid-rows-[0fr] opacity-0'
                            }`}
                          >
                            <div className="overflow-hidden">
                              <div className="ml-[19px] pl-3 border-l border-slate-200 dark:border-slate-800 space-y-0.5 py-0.5">
                                {children.map((child) => {
                                  const ChildIcon = child.icon;
                                  const childActive = isNavItemActive(child, path);
                                  return (
                                    <button
                                      key={child.path}
                                      type="button"
                                      tabIndex={isExpanded ? 0 : -1}
                                      aria-current={childActive ? 'page' : undefined}
                                      onClick={() => {
                                        if (child.detailKind) {
                                          void handleOpenDetailNav(child.detailKind);
                                        } else {
                                          navigate(child.path);
                                          setSidebarOpen(false);
                                        }
                                      }}
                                      className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-[12.5px] rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-slate-400 dark:focus-visible:outline-slate-500 ${
                                        childActive
                                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-950 dark:text-white font-semibold'
                                          : 'text-slate-600 dark:text-slate-400 font-medium hover:text-slate-950 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                      }`}
                                    >
                                      <ChildIcon
                                        className={`w-3.5 h-3.5 shrink-0 ${
                                          childActive
                                            ? 'text-slate-900 dark:text-slate-100'
                                            : 'text-slate-400 dark:text-slate-500'
                                        }`}
                                      />
                                      <span className="truncate">{child.label}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </nav>

        {/* User Footer */}
        <div className="border-t border-slate-200/80 dark:border-slate-800 p-3 shrink-0">
          {isRail ? (
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                aria-label="Open account"
                onMouseEnter={(e) =>
                  showRailTooltip(
                    e.currentTarget,
                    user?.fullName ?? 'User Profile',
                    footerCaption ? `${footerCaption} · Open profile` : 'Open profile'
                  )
                }
                onMouseLeave={hideRailTooltip}
                onFocus={(e) =>
                  showRailTooltip(
                    e.currentTarget,
                    user?.fullName ?? 'User Profile',
                    footerCaption ? `${footerCaption} · Open profile` : 'Open profile'
                  )
                }
                onBlur={hideRailTooltip}
                onClick={() => {
                  hideRailTooltip();
                  navigate('/app/profile');
                }}
                className="rounded-full ring-1 ring-slate-200 dark:ring-slate-700 focus-visible:outline-2 focus-visible:outline-slate-400 dark:focus-visible:outline-slate-500 transition-opacity hover:opacity-85"
              >
                <UserAvatar
                  avatarUrl={user?.avatarUrl}
                  fullName={user?.fullName}
                  email={user?.email}
                  sizeClass="w-9 h-9"
                  textClass="text-xs"
                  className="!bg-slate-200 !text-slate-700 dark:!bg-slate-700 dark:!text-slate-100"
                />
              </button>
              <button
                type="button"
                onClick={() => {
                  hideRailTooltip();
                  handleLogout();
                }}
                aria-label="Sign out"
                onMouseEnter={(e) => showRailTooltip(e.currentTarget, 'Sign out')}
                onMouseLeave={hideRailTooltip}
                onFocus={(e) => showRailTooltip(e.currentTarget, 'Sign out')}
                onBlur={hideRailTooltip}
                className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-slate-400 dark:focus-visible:outline-slate-500"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  navigate('/app/profile');
                  setSidebarOpen(false);
                }}
                className="flex-1 min-w-0 flex items-center gap-2.5 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-left focus-visible:outline-2 focus-visible:outline-slate-400 dark:focus-visible:outline-slate-500"
              >
                <UserAvatar
                  avatarUrl={user?.avatarUrl}
                  fullName={user?.fullName}
                  email={user?.email}
                  sizeClass="w-8 h-8"
                  textClass="text-[11px]"
                  className="!bg-slate-200 !text-slate-700 dark:!bg-slate-700 dark:!text-slate-100 ring-1 ring-slate-200/80 dark:ring-slate-700"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-slate-900 dark:text-slate-100 truncate leading-tight">
                    {user?.fullName ?? 'Account'}
                  </p>
                  {footerCaption && (
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate leading-tight">
                      {footerCaption}
                    </p>
                  )}
                </div>
              </button>
              <button
                type="button"
                onClick={handleLogout}
                title="Sign out"
                aria-label="Sign out"
                className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-slate-400 dark:focus-visible:outline-slate-500"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 h-screen transition-[width] duration-200 ease-out motion-reduce:transition-none ${
          sidebarCollapsed ? 'lg:w-[72px]' : 'lg:w-[260px]'
        }`}
      >
        {renderSidebar(sidebarCollapsed)}
      </aside>

      {/* Collapsed Sidebar Floating Tooltip */}
      {sidebarCollapsed && railTooltip && (
        <div
          role="tooltip"
          style={{ top: railTooltip.top, left: railTooltip.left }}
          className="hidden lg:block fixed z-50 -translate-y-1/2 pointer-events-none max-w-[240px] rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-3 py-2 shadow-lg shadow-slate-950/20 dark:shadow-black/30 animate-darasa-fade-in"
        >
          <span
            aria-hidden="true"
            className="w-2 h-2 bg-slate-900 dark:bg-slate-100 rotate-45 absolute -left-1 top-1/2 -translate-y-1/2"
          />
          <p className="relative text-[12.5px] font-semibold leading-snug whitespace-nowrap">
            {railTooltip.label}
          </p>
          {railTooltip.detail && (
            <p className="relative mt-0.5 text-[11px] leading-snug text-slate-300 dark:text-slate-600">
              {railTooltip.detail}
            </p>
          )}
        </div>
      )}

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/40 backdrop-blur-[1px]"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-[272px] max-w-[85vw] h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 z-10">
            {renderSidebar(false)}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm px-4 sm:px-5 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Tooltip label="Open navigation menu" placement="bottom" className="lg:hidden">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open navigation menu"
                className="h-9 w-9 -ml-1.5 rounded-lg inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Menu className="w-5 h-5" />
              </button>
            </Tooltip>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 dark:text-slate-400 hidden sm:inline whitespace-nowrap">
                {breadcrumb ?? formatRoleBreadcrumb(activeContext, currentRoleKey)}
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                {title}
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 min-w-0">
            <div ref={switchersRef} className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Organization Switcher (active Platform Admin role only) */}
              {Boolean(user?.isPlatformAdmin) && currentRoleKey === 'platform_admin' && (
              <div className="relative">
                <Tooltip
                  label={
                    user?.isPlatformAdmin
                      ? `Organization: ${activeContext?.organizationName ?? 'All Organizations'}`
                      : `Workspace: ${activeContext ? activeContext.schoolName ?? activeContext.organizationName : 'No workspace'}`
                  }
                  placement="bottom"
                >
                <button
                  type="button"
                  onClick={() => {
                    setContextMenuOpen((v) => !v);
                    setSchoolMenuOpen(false);
                    setBranchMenuOpen(false);
                    setRoleMenuOpen(false);
                    setProfileMenuOpen(false);
                  }}
                  aria-haspopup="listbox"
                  aria-expanded={contextMenuOpen}
                  aria-label={user?.isPlatformAdmin ? 'Switch organization' : 'Switch workspace'}
                  className="h-9 max-w-[170px] sm:max-w-[190px] px-2 sm:px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  {user?.isPlatformAdmin ? (
                    <Landmark className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  ) : (
                    <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                  <span className="hidden sm:inline truncate">
                    {user?.isPlatformAdmin
                      ? activeContext?.organizationName ?? 'All Organizations'
                      : activeContext
                        ? activeContext.schoolName ?? activeContext.organizationName
                        : 'No workspace'}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
                </Tooltip>

                {contextMenuOpen && (
                  <div className="absolute right-0 top-full mt-1.5 w-72 sm:w-80 z-50 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
                    <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {user?.isPlatformAdmin ? 'Switch organization' : 'Switch workspace'}
                    </div>
                    {showContextSearch && (
                      <div className="p-2 border-b border-slate-100 dark:border-slate-800">
                        <div className="relative">
                          <Search
                            className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                            aria-hidden="true"
                          />
                          <input
                            type="text"
                            value={contextSearch}
                            onChange={(e) => setContextSearch(e.target.value)}
                            placeholder="Filter organizations..."
                            aria-label="Filter organizations"
                            className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
                          />
                        </div>
                      </div>
                    )}
                    <div className="max-h-72 overflow-y-auto">
                      {user?.isPlatformAdmin ? (
                        <>
                          {!contextSearch.trim() && (
                            <button
                              type="button"
                              onClick={() => void handleSwitch(null)}
                              className={`w-full px-3 py-2.5 text-left transition-colors border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 ${
                                !activeContext
                                  ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Globe className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                                <div className="min-w-0">
                                  <p className="text-xs font-medium truncate">All Organizations</p>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    Platform-wide view
                                  </p>
                                </div>
                              </div>
                              {!activeContext && (
                                <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                              )}
                            </button>
                          )}

                          {platformGroups.length === 0 ? (
                            <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                              {contextSearch.trim()
                                ? 'No matching organizations.'
                                : 'No organizations created yet.'}
                            </div>
                          ) : (
                            platformGroups.map(({ organization, organizationCtx }) => {
                              const isOrganizationSelected = activeContext?.organizationId === organization.id;
                              const totalSchools = platformSchoolCountByOrganization.get(organization.id) ?? 0;
                              return (
                                <button
                                  key={organization.id}
                                  type="button"
                                  onClick={() => void handleSwitch(organizationCtx)}
                                  className={`w-full px-3 py-2.5 text-left transition-colors border-b last:border-b-0 border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 ${
                                    isOrganizationSelected
                                      ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                                      : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <Landmark className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    <div className="min-w-0">
                                      <p className="text-xs font-semibold truncate">{organization.name}</p>
                                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                        {totalSchools} {totalSchools === 1 ? 'school' : 'schools'}
                                      </p>
                                    </div>
                                  </div>
                                  {isOrganizationSelected && (
                                    <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                                  )}
                                </button>
                              );
                            })
                          )}
                        </>
                      ) : (contexts.length === 0 && !activeContext) ? (
                        <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                          No authorized contexts yet.
                        </div>
                      ) : (
                        (contexts.length > 0 ? contexts : activeContext ? [activeContext] : []).map((ctx) => {
                          const isSelected = activeContext?.key === ctx.key;
                          return (
                            <button
                              key={ctx.key}
                              type="button"
                              onClick={() => void handleSwitch(ctx)}
                              className={`w-full px-3 py-2.5 text-left transition-colors border-b last:border-b-0 border-slate-100 dark:border-slate-800 flex items-start justify-between gap-2 ${
                                isSelected
                                  ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-medium truncate">
                                  {ctx.schoolName ?? ctx.organizationName}
                                  {ctx.campusName ? ` — ${ctx.campusName}` : ''}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                  {ctx.organizationName} · {ctx.scope}
                                </p>
                              </div>
                              {isSelected && (
                                <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                    <div
                      className={`border-t border-slate-100 dark:border-slate-800 ${
                        !user?.isPlatformAdmin && (canViewSchools || canViewBranches)
                          ? 'grid grid-cols-2 divide-x divide-slate-100 dark:divide-slate-800'
                          : 'grid grid-cols-1'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setContextMenuOpen(false);
                          navigate('/app/organization');
                        }}
                        className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-center"
                      >
                        {user?.isPlatformAdmin ? 'Manage organizations' : 'Organizations'}
                      </button>
                      {!user?.isPlatformAdmin && (canViewSchools || canViewBranches) && (
                        <button
                          type="button"
                          onClick={() => {
                            setContextMenuOpen(false);
                            navigate(canViewSchools ? '/app/schools' : '/app/branches');
                          }}
                          className="px-3 py-2 text-xs font-medium text-[#228B22] dark:text-[#4ade80] hover:bg-slate-50 dark:hover:bg-slate-800 text-center"
                        >
                          {canViewSchools ? 'Schools' : 'Branches'}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
              )}

              {/* Schools Switcher (Platform Admin, Org Admin, or multi-school users) */}
              {schoolSwitcherMode && (
                <div className="relative">
                  <Tooltip
                    label={`School: ${activeContext?.schoolName ?? 'All Schools'}`}
                    placement="bottom"
                  >
                  <button
                    type="button"
                    onClick={() => {
                      setSchoolMenuOpen((v) => !v);
                      setContextMenuOpen(false);
                      setBranchMenuOpen(false);
                      setRoleMenuOpen(false);
                      setProfileMenuOpen(false);
                    }}
                    aria-haspopup="listbox"
                    aria-expanded={schoolMenuOpen}
                    aria-label="Switch school"
                    className="h-9 max-w-[165px] sm:max-w-[185px] px-2 sm:px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  >
                    <GraduationCap className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="hidden sm:inline truncate">
                      {activeContext?.schoolName ?? 'All Schools'}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </button>
                  </Tooltip>

                  {schoolMenuOpen && (
                    <div className="absolute right-0 top-full mt-1.5 w-72 sm:w-80 z-50 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
                      <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                        {activeContext?.organizationName && schoolSwitcherMode !== 'assigned'
                          ? `Schools in ${activeContext.organizationName}`
                          : schoolSwitcherMode === 'assigned'
                            ? 'Switch assigned school'
                            : 'Switch school (all organizations)'}
                      </div>
                      {showSchoolSearch && (
                        <div className="p-2 border-b border-slate-100 dark:border-slate-800">
                          <div className="relative">
                            <Search
                              className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                              aria-hidden="true"
                            />
                            <input
                              type="text"
                              value={schoolSearch}
                              onChange={(e) => setSchoolSearch(e.target.value)}
                              placeholder="Filter schools..."
                              aria-label="Filter schools"
                              className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
                            />
                          </div>
                        </div>
                      )}
                      <div className="max-h-72 overflow-y-auto">
                        {allowAllSchoolsOption && !schoolSearch.trim() && (
                          <button
                            type="button"
                            onClick={() => void handleSwitch(activeOrganizationContext)}
                            className={`w-full px-3 py-2.5 text-left transition-colors border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 ${
                              !activeContext?.schoolId
                                ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <GraduationCap className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                              <div className="min-w-0">
                                <p className="text-xs font-medium truncate">All Schools</p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {activeContext?.organizationName
                                    ? `Every school in ${activeContext.organizationName}`
                                    : 'Across all organizations'}
                                </p>
                              </div>
                            </div>
                            {!activeContext?.schoolId && (
                              <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                            )}
                          </button>
                        )}

                        {schoolSwitcherOptions.length === 0 ? (
                          <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                            {schoolSearch.trim()
                              ? 'No matching schools.'
                              : activeContext?.organizationName
                                ? 'No schools in this organization yet.'
                                : 'No schools created yet.'}
                          </div>
                        ) : (
                          schoolSwitcherOptions.map((sCtx) => {
                            const isSelected = activeContext?.schoolId === sCtx.schoolId;
                            return (
                              <button
                                key={sCtx.key}
                                type="button"
                                onClick={() => void handleSwitch(sCtx)}
                                className={`w-full px-3 py-2 text-left transition-colors border-b last:border-b-0 border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 ${
                                  isSelected
                                    ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <div className="min-w-0">
                                    <p className="text-xs font-medium truncate">
                                      {sCtx.schoolName}
                                      {sCtx.schoolCode && (
                                        <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                                          {sCtx.schoolCode}
                                        </span>
                                      )}
                                    </p>
                                    {(schoolSwitcherMode === 'assigned' || !activeContext?.organizationId) && (
                                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                        {sCtx.organizationName}
                                      </p>
                                    )}
                                  </div>
                                </div>
                                {isSelected && (
                                  <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                      {canViewSchools && (
                        <div className="border-t border-slate-100 dark:border-slate-800 grid grid-cols-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSchoolMenuOpen(false);
                              navigate('/app/schools');
                            }}
                            className="px-3 py-2 text-xs font-medium text-[#228B22] dark:text-[#4ade80] hover:bg-slate-50 dark:hover:bg-slate-800 text-center"
                          >
                            Manage schools
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Branches Switcher (School-wide roles on multi-branch schools, or multi-campus roles) */}
              {branchSwitcherMode && (
                <div className="relative">
                  <Tooltip
                    label={`Branch: ${activeContext?.campusName ?? 'All Branches'}`}
                    placement="bottom"
                  >
                  <button
                    type="button"
                    onClick={() => {
                      setBranchMenuOpen((v) => !v);
                      setContextMenuOpen(false);
                      setSchoolMenuOpen(false);
                      setRoleMenuOpen(false);
                      setProfileMenuOpen(false);
                    }}
                    aria-haspopup="listbox"
                    aria-expanded={branchMenuOpen}
                    aria-label="Switch branch"
                    className="h-9 max-w-[165px] sm:max-w-[185px] px-2 sm:px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  >
                    <GitBranch className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="hidden sm:inline truncate">
                      {activeContext?.campusName ?? 'All Branches'}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </button>
                  </Tooltip>

                  {branchMenuOpen && (
                    <div className="absolute right-0 top-full mt-1.5 w-72 sm:w-80 z-50 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
                      <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                        {branchSwitcherMode === 'school' && activeContext?.schoolName
                          ? `Branches in ${activeContext.schoolName}`
                          : 'Switch assigned branch'}
                      </div>
                      {showBranchSearch && (
                        <div className="p-2 border-b border-slate-100 dark:border-slate-800">
                          <div className="relative">
                            <Search
                              className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                              aria-hidden="true"
                            />
                            <input
                              type="text"
                              value={branchSearch}
                              onChange={(e) => setBranchSearch(e.target.value)}
                              placeholder="Filter branches..."
                              aria-label="Filter branches"
                              className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
                            />
                          </div>
                        </div>
                      )}
                      <div className="max-h-72 overflow-y-auto">
                        {branchSwitcherMode === 'school' && allBranchesContext && !branchSearch.trim() && (
                          <button
                            type="button"
                            onClick={() => void handleSwitch(allBranchesContext)}
                            className={`w-full px-3 py-2.5 text-left transition-colors border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 ${
                              !activeContext?.campusId
                                ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <GitBranch className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                              <div className="min-w-0">
                                <p className="text-xs font-medium truncate">All Branches</p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  Every branch in {activeContext?.schoolName ?? 'this school'}
                                </p>
                              </div>
                            </div>
                            {!activeContext?.campusId && (
                              <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                            )}
                          </button>
                        )}

                        {branchSwitcherOptions.length === 0 ? (
                          <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                            No matching branches.
                          </div>
                        ) : (
                          branchSwitcherOptions.map((bCtx) => {
                            const isSelected = activeContext?.campusId === bCtx.campusId;
                            return (
                              <button
                                key={bCtx.key}
                                type="button"
                                onClick={() => void handleSwitch(bCtx)}
                                className={`w-full px-3 py-2 text-left transition-colors border-b last:border-b-0 border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 ${
                                  isSelected
                                    ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <GitBranch className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <div className="min-w-0">
                                    <p className="text-xs font-medium truncate">
                                      {bCtx.campusName}
                                      {bCtx.campusCode && (
                                        <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                                          {bCtx.campusCode}
                                        </span>
                                      )}
                                    </p>
                                    {branchSwitcherMode === 'assigned' && bCtx.schoolName && (
                                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                        {bCtx.schoolName}
                                      </p>
                                    )}
                                    {branchSwitcherMode === 'school' && bCtx.isDefaultCampus && (
                                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                        Main campus
                                      </p>
                                    )}
                                  </div>
                                </div>
                                {isSelected && (
                                  <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                      {canViewBranches && (
                        <div className="border-t border-slate-100 dark:border-slate-800 grid grid-cols-1">
                          <button
                            type="button"
                            onClick={() => {
                              setBranchMenuOpen(false);
                              navigate('/app/branches');
                            }}
                            className="px-3 py-2 text-xs font-medium text-[#228B22] dark:text-[#4ade80] hover:bg-slate-50 dark:hover:bg-slate-800 text-center"
                          >
                            Manage branches
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Role Switcher (Platform Admin only; other roles see a static badge) */}
              <div className="relative">
                {isPlatformAdminAccount ? (
                <Tooltip label={`Switch role (${currentRoleLabel})`} placement="bottom">
                <button
                  type="button"
                  onClick={() => {
                    setRoleMenuOpen((v) => !v);
                    setContextMenuOpen(false);
                    setSchoolMenuOpen(false);
                    setBranchMenuOpen(false);
                    setProfileMenuOpen(false);
                  }}
                  aria-haspopup="listbox"
                  aria-expanded={roleMenuOpen}
                  aria-label="Switch role"
                  className="h-9 max-w-[150px] sm:max-w-[170px] px-2 sm:px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  <Shield className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                  <span className="hidden sm:inline truncate">{currentRoleLabel}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
                </Tooltip>
                ) : (
                <div
                  aria-label={`Current role: ${currentRoleLabel}`}
                  className="h-9 max-w-[170px] px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  <Shield className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                  <span className="hidden sm:inline truncate">{currentRoleLabel}</span>
                </div>
                )}

                {isPlatformAdminAccount && roleMenuOpen && (
                  <div className="absolute right-0 top-full mt-1.5 w-64 z-50 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
                    <div className="max-h-80 overflow-y-auto">
                      {assignedRoleOptions.length > 0 && (
                        <>
                          <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Assigned roles
                          </div>
                          {assignedRoleOptions.map((entry) => (
                            <button
                              key={entry.id}
                              type="button"
                              onClick={() =>
                                void handleRoleSelect({
                                  roleKey: entry.roleKey,
                                  ctx: entry.ctx,
                                  isAssigned: true,
                                })
                              }
                              className={`w-full px-3 py-2.5 text-left transition-colors border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-2 ${
                                entry.isActive
                                  ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-medium truncate">{entry.label}</p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                  {entry.subtitle}
                                </p>
                              </div>
                              {entry.isActive && (
                                <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                              )}
                            </button>
                          ))}
                        </>
                      )}

                      <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        All roles
                      </div>
                      {allRoleOptions.map((entry) => (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() =>
                            void handleRoleSelect({
                              roleKey: entry.roleKey,
                              ctx: entry.ctx,
                              isAssigned: entry.isAssigned,
                            })
                          }
                          className={`w-full px-3 py-2 text-left transition-colors border-b last:border-b-0 border-slate-100 dark:border-slate-800 flex items-start justify-between gap-2 ${
                            entry.isActive
                              ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium truncate">{entry.label}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {entry.subtitle}
                            </p>
                          </div>
                          {entry.isActive && (
                            <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              {/* Profile Menu */}
              <div className="relative">
                <Tooltip
                  label={`Account: ${user?.fullName ?? 'Profile'}`}
                  placement="bottom"
                >
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen((v) => !v);
                    setContextMenuOpen(false);
                    setSchoolMenuOpen(false);
                    setBranchMenuOpen(false);
                    setRoleMenuOpen(false);
                  }}
                  aria-haspopup="menu"
                  aria-expanded={profileMenuOpen}
                  aria-label="Open profile menu"
                  className="h-9 px-2 inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  <UserAvatar
                    avatarUrl={user?.avatarUrl}
                    fullName={user?.fullName}
                    email={user?.email}
                    sizeClass="w-6 h-6"
                    textClass="text-[11px]"
                    roundedClass="rounded-md"
                  />
                  <span className="hidden md:inline max-w-[110px] truncate">
                    {user?.fullName?.split(/\s+/)[0] ?? 'Profile'}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
                </Tooltip>

                {profileMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 top-full mt-1.5 w-60 z-50 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden"
                  >
                    <div className="px-3.5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center gap-3">
                      <UserAvatar
                        avatarUrl={user?.avatarUrl}
                        fullName={user?.fullName}
                        email={user?.email}
                        sizeClass="w-9 h-9"
                        textClass="text-xs"
                        roundedClass="rounded-full"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {user?.fullName ?? 'Account'}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {user?.email}
                        </p>
                        <p className="text-[11px] text-[#1B6E1B] dark:text-[#4ade80] font-medium mt-0.5">
                          {currentRoleLabel}
                        </p>
                      </div>
                    </div>
                    <div className="p-1.5 space-y-0.5">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          navigate('/app/profile');
                        }}
                        className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 transition-colors"
                      >
                        <UserRound className="w-3.5 h-3.5 text-slate-400" />
                        <span>Profile &amp; security</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          void handleLogout();
                        }}
                        className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 flex items-center gap-2 transition-colors"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sign out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        <main
          className={
            flushTop
              ? 'flex-1 w-full pt-0 pb-6 sm:pb-8'
              : 'flex-1 w-full px-4 sm:px-5 lg:px-6 py-6 sm:py-8'
          }
        >
          {actions && (
            <div
              className={
                flushTop
                  ? 'px-4 sm:px-5 lg:px-6 pt-3 mb-3 flex flex-wrap items-center justify-end gap-2'
                  : 'mb-5 flex flex-wrap items-center justify-end gap-2'
              }
            >
              {actions}
            </div>
          )}
          {children}
        </main>

        <footer className="mt-auto border-t border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50">
          <div className="w-full px-4 sm:px-5 lg:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <p className="whitespace-nowrap">
              &copy; {new Date().getFullYear()} Darasa360°
              <span aria-hidden="true" className="mx-2 text-slate-300 dark:text-slate-700">·</span>
              School Management Platform
            </p>
            <nav className="flex flex-wrap items-center justify-center gap-5" aria-label="Footer navigation">
              {(canViewSchools || canViewBranches) && (
                <button
                  type="button"
                  onClick={() => navigate(canViewSchools ? '/app/schools' : '/app/branches')}
                  className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  {canViewSchools ? 'Schools' : 'Branches'}
                </button>
              )}
              {user?.isPlatformAdmin && (
                <button
                  type="button"
                  onClick={() => navigate('/app/api-docs')}
                  className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  API Docs
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate('/app/profile')}
                className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                Profile
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                {theme === 'dark' ? 'Light theme' : 'Dark theme'}
              </button>
            </nav>
          </div>
        </footer>
      </div>
    </div>
  );
}
