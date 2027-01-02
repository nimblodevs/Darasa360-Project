export const ACCOUNT_TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const;
export type LedgerAccountType = (typeof ACCOUNT_TYPES)[number];

export const NORMAL_BALANCES = ['DEBIT', 'CREDIT'] as const;
export type NormalBalance = (typeof NORMAL_BALANCES)[number];

export const FISCAL_PERIOD_STATUSES = ['OPEN', 'CLOSED'] as const;
export type FiscalPeriodStatus = (typeof FISCAL_PERIOD_STATUSES)[number];

export const JOURNAL_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'RETURNED',
  'POSTED',
  'REVERSED',
] as const;
export type JournalStatus = (typeof JOURNAL_STATUSES)[number];

export const JOURNAL_SOURCE_TYPES = [
  'MANUAL',
  'OPENING_BALANCE',
  'FEE_INVOICE',
  'FEE_PAYMENT',
  'FEE_ADJUSTMENT',
  'FEE_REVERSAL',
  'PAYROLL_ACCRUAL',
  'PAYROLL_PAYMENT',
  'PAYROLL_BOUNCE',
  'PAYROLL_REISSUE',
  'PAYROLL_BANK_FEE',
  'PAYROLL_REMITTANCE',
  'PROCUREMENT_INVOICE',
  'PROCUREMENT_PAYMENT',
  'INVENTORY_ISSUE',
  'INVENTORY_ADJUSTMENT',
  'REVERSAL',
] as const;
export type JournalSourceType = (typeof JOURNAL_SOURCE_TYPES)[number];

export interface LedgerAccountRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  code: string;
  name: string;
  accountType: LedgerAccountType;
  normalBalance: NormalBalance;
  parentAccountId: string | null;
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FiscalPeriodRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  periodYear: number;
  periodMonth: number; // 1..12
  label: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  status: FiscalPeriodStatus;
  closedBy: string | null;
  closedAt: string | null;
  reopenedBy: string | null;
  reopenedAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface JournalEntryRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string | null; // cost center
  journalNumber: string;
  entryDate: string; // YYYY-MM-DD
  periodYear: number;
  periodMonth: number;
  sourceType: JournalSourceType;
  sourceId: string | null;
  idempotencyKey: string | null;
  reference: string | null;
  description: string;
  status: JournalStatus;
  totalDebitCents: number;
  totalCreditCents: number;
  createdBy: string;
  submittedBy: string | null;
  submittedAt: string | null;
  returnedBy: string | null;
  returnedAt: string | null;
  returnReason: string | null;
  postedBy: string | null;
  postedAt: string | null;
  reversedBy: string | null;
  reversedAt: string | null;
  reversalOfJournalId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface JournalLineRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  journalEntryId: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  campusId: string | null;
  debitCents: number;
  creditCents: number;
  description: string | null;
  lineOrder: number;
}

export interface JournalEntryWithLines extends JournalEntryRecord {
  lines: JournalLineRecord[];
}

export interface LedgerStoreState {
  accounts: LedgerAccountRecord[];
  fiscalPeriods: FiscalPeriodRecord[];
  journalEntries: JournalEntryRecord[];
  journalLines: JournalLineRecord[];
  journalSequences: Record<string, number>;
}

export function createEmptyLedgerState(): LedgerStoreState {
  return {
    accounts: [],
    fiscalPeriods: [],
    journalEntries: [],
    journalLines: [],
    journalSequences: {},
  };
}

export function defaultNormalBalance(type: LedgerAccountType): NormalBalance {
  return type === 'ASSET' || type === 'EXPENSE' ? 'DEBIT' : 'CREDIT';
}

export interface StandardAccountTemplate {
  code: string;
  name: string;
  accountType: LedgerAccountType;
  description: string;
}

/**
 * Standard Kenyan school Chart of Accounts template aligned with
 * Darasa360° student fee billing and 2026 Kenyan payroll accounting.
 */
export const KENYAN_SCHOOL_COA_TEMPLATE: readonly StandardAccountTemplate[] = [
  // Assets (1000-1999)
  { code: '1110', name: 'Main Operating Bank / M-Pesa Paybill', accountType: 'ASSET', description: 'Primary school operating bank and mobile money collection/disbursement account.' },
  { code: '1120', name: 'Petty Cash / Imprest', accountType: 'ASSET', description: 'Campus petty cash float and imprest.' },
  { code: '1210', name: 'Student Fees Receivable', accountType: 'ASSET', description: 'Control account for issued unpaid student fee invoices.' },
  { code: '1250', name: 'Staff Advances & Loans Receivable', accountType: 'ASSET', description: 'Declining-balance staff salary advances and school-guaranteed loans.' },
  { code: '1500', name: 'Property, Plant & Equipment', accountType: 'ASSET', description: 'School buildings, desks, buses, labs, and ICT equipment.' },

  // Liabilities (2000-2999)
  { code: '2110', name: 'Net Salaries Payable', accountType: 'LIABILITY', description: 'Net take-home salaries accrued and awaiting bank disbursement.' },
  { code: '2115', name: 'Returned / Unclaimed Salaries Payable', accountType: 'LIABILITY', description: 'Bounced or held staff salary transfers pending reissue.' },
  { code: '2120', name: 'PAYE Payable (KRA)', accountType: 'LIABILITY', description: 'Monthly employee income tax due to KRA by the 9th.' },
  { code: '2125', name: 'Affordable Housing Levy Payable (AHL)', accountType: 'LIABILITY', description: 'Combined 1.5% employee + 1.5% employer housing levy payable.' },
  { code: '2130', name: 'NSSF Payable', accountType: 'LIABILITY', description: 'Employee and employer NSSF Tier I / II contributions payable.' },
  { code: '2135', name: 'SHA / SHIF Payable', accountType: 'LIABILITY', description: '2.75% Social Health Insurance Fund deductions payable.' },
  { code: '2140', name: 'RBA Private Pension Payable', accountType: 'LIABILITY', description: 'Voluntary or Tier II contracted-out RBA pension contributions payable.' },
  { code: '2145', name: 'NITA Levy Payable', accountType: 'LIABILITY', description: 'Employer KES 50/employee training levy payable.' },
  { code: '2150', name: 'HELB / Sacco / Third-Party Deductions Payable', accountType: 'LIABILITY', description: 'Post-tax employee deductions held for remittance to HELB, Saccos, and insurers.' },
  { code: '2160', name: 'Unallocated Fee Suspense', accountType: 'LIABILITY', description: 'Incoming fee payments awaiting student matching.' },
  { code: '2170', name: 'Student Fee Credit Balances', accountType: 'LIABILITY', description: 'Prepaid student fee surpluses held for future term allocation.' },
  { code: '2200', name: 'Trade & Utility Payables', accountType: 'LIABILITY', description: 'Amounts owed to suppliers, food vendors, and utilities.' },

  // Equity (3000-3999)
  { code: '3100', name: 'Accumulated Fund / Retained Surplus', accountType: 'EQUITY', description: 'Cumulative school reserves and opening fund balance.' },
  { code: '3200', name: 'Current Year Surplus / (Deficit)', accountType: 'EQUITY', description: 'Net operating surplus or deficit carried forward.' },

  // Income (4000-4999)
  { code: '4100', name: 'Tuition & Academic Fee Income', accountType: 'INCOME', description: 'Core tuition, exam, and activity fee revenue billed to students.' },
  { code: '4110', name: 'Boarding & Meals Income', accountType: 'INCOME', description: 'Boarding accommodation, catering, and lunch program fees.' },
  { code: '4120', name: 'Transport & Co-Curricular Income', accountType: 'INCOME', description: 'School bus transport, trips, and optional club fees.' },
  { code: '4190', name: 'Bursaries, Grants & Capitation', accountType: 'INCOME', description: 'Government capitation, NG-CDF, and donor bursary receipts.' },
  { code: '4200', name: 'Other School Income', accountType: 'INCOME', description: 'Uniform sales, facility hire, and miscellaneous income.' },

  // Expenses (5000-5999)
  { code: '5100', name: 'Staff Salaries & Wages Expense', accountType: 'EXPENSE', description: 'Gross salaries, housing, transport, overtime, and cash allowances.' },
  { code: '5110', name: 'Employer Statutory Contributions Expense', accountType: 'EXPENSE', description: 'Employer NSSF match, employer 1.5% AHL, employer RBA match, and NITA levy.' },
  { code: '5210', name: 'Bank & Mobile Money Charges', accountType: 'EXPENSE', description: 'EFT/RTGS processing fees, M-Pesa charges, and account maintenance.' },
  { code: '5220', name: 'Fee Waivers, Bursary Discounts & Scholarships', accountType: 'EXPENSE', description: 'Approved tuition discounts and fee remission adjustments.' },
  { code: '5300', name: 'Boarding, Catering & Operations Expense', accountType: 'EXPENSE', description: 'Food supplies, utilities, maintenance, and campus administration.' },
  { code: '5400', name: 'Learning Materials & Academic Expense', accountType: 'EXPENSE', description: 'Textbooks, laboratory consumables, printing, and examinations.' },
  // Inventory & Procurement extensions
  { code: '1310', name: 'Stores Inventory', accountType: 'ASSET', description: 'Central, kitchen, lab, ICT, and uniform store inventories valued at Weighted Average Cost.' },
  { code: '2210', name: 'Trade Creditors / Accounts Payable', accountType: 'LIABILITY', description: 'Matched KRA eTIMS supplier invoices awaiting settlement.' },
  { code: '2220', name: 'KRA Withholding Tax Payable', accountType: 'LIABILITY', description: 'Withholding VAT (2%) and Withholding Income Tax (3%/5%) withheld from vendors.' },
  { code: '5310', name: 'Catering & Kitchen Supplies Expense', accountType: 'EXPENSE', description: 'Foodstuffs and boarding meal supplies issued from stores.' },
  { code: '5320', name: 'Lab & Tuition Supplies Expense', accountType: 'EXPENSE', description: 'Science reagents, glassware, and classroom consumables issued from stores.' },
  { code: '5330', name: 'Cleaning & Maintenance Supplies Expense', accountType: 'EXPENSE', description: 'Janitorial, grounds, and campus maintenance consumables.' },
  { code: '5390', name: 'Inventory Shrinkage / Stocktake Variance', accountType: 'EXPENSE', description: 'Approved physical stocktake variances and write-offs.' },
  { code: '5410', name: 'Repairs, Utilities & Admin Expense', accountType: 'EXPENSE', description: 'Direct services, repairs, utilities, and consultancy costs.' },
];

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  accountType: LedgerAccountType;
  normalBalance: NormalBalance;
  debitTotalCents: number;
  creditTotalCents: number;
  netDebitCents: number;
  netCreditCents: number;
}

export interface TrialBalanceReport {
  asOfDate: string;
  campusId: string | null;
  rows: TrialBalanceRow[];
  totalDebitCents: number;
  totalCreditCents: number;
  isBalanced: boolean;
  differenceCents: number;
}

export interface FinancialStatementLine {
  accountId: string;
  code: string;
  name: string;
  amountCents: number;
}

export interface ProfitAndLossReport {
  fromDate: string;
  toDate: string;
  campusId: string | null;
  incomeLines: FinancialStatementLine[];
  expenseLines: FinancialStatementLine[];
  totalIncomeCents: number;
  totalExpenseCents: number;
  netSurplusCents: number;
}

export interface BalanceSheetReport {
  asOfDate: string;
  campusId: string | null;
  assetLines: FinancialStatementLine[];
  liabilityLines: FinancialStatementLine[];
  equityLines: FinancialStatementLine[];
  currentPeriodSurplusCents: number;
  totalAssetsCents: number;
  totalLiabilitiesCents: number;
  totalEquityCents: number;
  isBalanced: boolean;
  differenceCents: number;
}

export interface PostSystemJournalInput {
  organizationId: string;
  schoolId: string;
  campusId?: string | null;
  entryDate: string; // YYYY-MM-DD
  sourceType: JournalSourceType;
  sourceId: string;
  idempotencyKey: string;
  reference?: string | null;
  description: string;
  actorUserId: string;
  lines: Array<{
    accountCode: string;
    debitCents: number;
    creditCents: number;
    description?: string | null;
    campusId?: string | null;
  }>;
}
