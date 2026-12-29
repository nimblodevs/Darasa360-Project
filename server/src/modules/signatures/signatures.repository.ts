import type { DarasaDatabase } from '../../core/db.ts';
import {
  createEmptySignaturesState,
  type SignaturesStoreState,
  type StaffSignatureRecord,
} from './signatures.types.ts';

export class SignaturesRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public getDb(): DarasaDatabase {
    return this.db;
  }

  public get store(): SignaturesStoreState {
    const tables = this.db.tables as { signatures?: Partial<SignaturesStoreState> };
    if (!tables.signatures) {
      tables.signatures = createEmptySignaturesState();
    }
    if (!Array.isArray(tables.signatures.records)) {
      tables.signatures.records = [];
    }
    return tables.signatures as SignaturesStoreState;
  }

  public persist(): void {
    this.db.flushFinanceState();
  }

  public insertSignature(record: StaffSignatureRecord): StaffSignatureRecord {
    this.store.records.unshift(record);
    this.persist();
    return record;
  }

  public findById(schoolId: string, signatureId: string): StaffSignatureRecord | null {
    return (
      this.store.records.find((r) => r.schoolId === schoolId && r.id === signatureId) ?? null
    );
  }

  public findByIdAcrossSchool(signatureId: string): StaffSignatureRecord | null {
    return this.store.records.find((r) => r.id === signatureId) ?? null;
  }

  public findActiveForUser(schoolId: string, userId: string): StaffSignatureRecord | null {
    return (
      this.store.records.find(
        (r) => r.schoolId === schoolId && r.userId === userId && r.status === 'active'
      ) ?? null
    );
  }

  public listForUser(schoolId: string, userId: string): StaffSignatureRecord[] {
    return this.store.records
      .filter((r) => r.schoolId === schoolId && r.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public listForSchool(
    schoolId: string,
    allowedCampusIds: string[] | null
  ): StaffSignatureRecord[] {
    return this.store.records
      .filter((r) => {
        if (r.schoolId !== schoolId) return false;
        if (allowedCampusIds === null) return true;
        return r.campusId === null || allowedCampusIds.includes(r.campusId);
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public markRotated(
    schoolId: string,
    oldSignatureId: string,
    newSignatureId: string
  ): StaffSignatureRecord | null {
    const rec = this.findById(schoolId, oldSignatureId);
    if (!rec || rec.status !== 'active') return null;
    rec.status = 'rotated';
    rec.supersededAt = new Date().toISOString();
    rec.supersededBySignatureId = newSignatureId;
    this.persist();
    return rec;
  }

  public revoke(
    schoolId: string,
    signatureId: string,
    revokedByUserId: string,
    reason: string | null
  ): StaffSignatureRecord | null {
    const rec = this.findById(schoolId, signatureId);
    if (!rec) return null;
    if (rec.status !== 'revoked') {
      rec.status = 'revoked';
      rec.revokedAt = new Date().toISOString();
      rec.revokedByUserId = revokedByUserId;
      rec.revokeReason = reason;
      this.persist();
    }
    return rec;
  }
}
