import type { DarasaDatabase } from '../../core/db.ts';
import {
  createEmptyVisitorsState,
  type VisitorsStoreState,
} from './visitors.types.ts';

/** Kenya Data Protection Act (2019): mask IDs so dashboards/logs never store raw values. */
export function maskNationalId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const clean = raw.trim().replace(/\s+/g, '');
  if (clean.length <= 4) return '****';
  return `${clean.slice(0, 2)}${'*'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-2)}`;
}

export function maskPhone(raw: string | null | undefined): { masked: string; last4: string | null } {
  if (!raw) return { masked: '—', last4: null };
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 4) return { masked: '****', last4: null };
  const last4 = digits.slice(-4);
  return { masked: `${digits.slice(0, 3)}****${last4}`, last4 };
}

export class VisitorsRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public get store(): VisitorsStoreState {
    const tables = this.db.tables as { visitors?: VisitorsStoreState };
    if (!tables.visitors) {
      tables.visitors = createEmptyVisitorsState();
    }
    return tables.visitors;
  }

  public getDb(): DarasaDatabase {
    return this.db;
  }

  public persist(): void {
    this.db.flushVisitorsState();
  }
}
