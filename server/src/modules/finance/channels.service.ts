import type { AuthzContext } from '../../common/types/authz-context.ts';
import type { ConfigService } from '../../config/config.service.ts';
import { decryptSecret, encryptSecret, generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import { assertCampusScope, resolveFinanceActor } from './finance.policy.ts';
import type { FinanceRepository } from './finance.repository.ts';
import type {
  FinanceChannelType,
  MaskedPaymentChannelView,
  SchoolPaymentChannelRecord,
} from './finance.types.ts';

export interface MpesaChannelCredentials {
  consumerKey?: string;
  consumerSecret?: string;
  passkey?: string;
  environment?: 'sandbox' | 'production';
}

export interface StkPushInitiationInput {
  channel: SchoolPaymentChannelRecord;
  phone: string;
  amount: number;
  accountReference: string;
  callbackUrl: string;
}

export interface MpesaProviderAdapter {
  readonly isLiveEnabled: boolean;
  initiateStkPush(input: StkPushInitiationInput): Promise<{ checkoutRequestId: string }>;
  registerStandingOrder(input: {
    channel: SchoolPaymentChannelRecord;
    phone: string;
    amount: number;
    name: string;
    startDate: string;
    endDate: string;
    frequency: 'weekly' | 'monthly' | 'quarterly';
    accountReference: string;
  }): Promise<{ providerStandingOrderId: string | null; status: 'pending' | 'active' }>;
}

/**
 * Deferred Safaricom M-Pesa adapter.
 * Keeps the integration seam ready without making external Daraja API calls
 * until live credentials & callbacks are enabled later.
 */
export class DeferredMpesaAdapter implements MpesaProviderAdapter {
  public readonly isLiveEnabled = false;

  public async initiateStkPush(): Promise<{ checkoutRequestId: string }> {
    throw new ApiError(
      503,
      'MPESA_NOT_ENABLED',
      'M-Pesa STK Push integration is deferred and will be enabled in a future release. Please record payments via bank deposit, cheque, or cash.'
    );
  }

  public async registerStandingOrder(): Promise<{
    providerStandingOrderId: string | null;
    status: 'pending';
  }> {
    return {
      providerStandingOrderId: null,
      status: 'pending',
    };
  }
}

export function maskChannel(record: SchoolPaymentChannelRecord): MaskedPaymentChannelView {
  const isMpesa =
    record.channelType === 'mpesa_paybill' ||
    record.channelType === 'mpesa_till' ||
    record.channelType === 'mpesa_ratiba';

  return {
    id: record.id,
    schoolId: record.schoolId,
    campusId: record.campusId,
    channelType: record.channelType,
    displayName: record.displayName,
    accountNumber: record.accountNumber,
    bankCode: record.bankCode ?? null,
    branchCode: record.branchCode ?? null,
    hasCredentials: Boolean(record.encryptedCredentials),
    integrationStatus: isMpesa
      ? 'mpesa_deferred'
      : 'ready_manual',
    isActive: record.isActive,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export class FinanceChannelsService {
  public readonly mpesaAdapter: MpesaProviderAdapter;

  constructor(
    private readonly repo: FinanceRepository,
    private readonly config: ConfigService,
    mpesaAdapter?: MpesaProviderAdapter
  ) {
    this.mpesaAdapter = mpesaAdapter ?? new DeferredMpesaAdapter();
  }

  private getEncryptionKey(): Buffer {
    const key = this.config.get().twoFactorEncryptionKey;
    if (!key || key.length !== 32) {
      throw new ApiError(
        500,
        'ENCRYPTION_KEY_MISSING',
        'Server encryption key is not configured for payment credentials.'
      );
    }
    return key;
  }

  public createChannel(
    ctx: AuthzContext,
    input: {
      campusId?: string | null;
      channelType: FinanceChannelType;
      displayName: string;
      accountNumber: string;
      bankCode?: string | null;
      branchCode?: string | null;
      isActive?: boolean;
      credentials?: MpesaChannelCredentials;
    }
  ): MaskedPaymentChannelView {
    const actor = resolveFinanceActor(ctx, ['school_admin']);
    if (input.campusId) {
      const campus = this.repo.getDb().tables.campuses.find(
        (c) =>
          c.id === input.campusId &&
          c.schoolId === actor.schoolId &&
          c.organizationId === actor.organizationId &&
          c.deletedAt === null
      );
      if (!campus) {
        throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Target campus not found in this school.');
      }
    }

    const encryptedCredentials =
      input.credentials && Object.keys(input.credentials).length > 0
        ? encryptSecret(JSON.stringify(input.credentials), this.getEncryptionKey())
        : null;

    const bankCode =
      input.channelType === 'bank_account' ? input.bankCode?.trim() || null : null;
    const branchCode =
      input.channelType === 'bank_account' ? input.branchCode?.trim() || null : null;

    const now = new Date().toISOString();
    const record = this.repo.insertChannel({
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: input.campusId ?? null,
      channelType: input.channelType,
      displayName: input.displayName,
      accountNumber: input.accountNumber,
      bankCode,
      branchCode,
      encryptedCredentials,
      isActive: input.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    });

    this.repo.appendAuditLog({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: record.campusId,
      actorUserId: actor.userId,
      actorRole: actor.roleKey,
      action: 'channel_created',
      entityType: 'payment_channel',
      entityId: record.id,
      metadataJson: {
        channelType: record.channelType,
        displayName: record.displayName,
        accountNumber: record.accountNumber,
        bankCode: record.bankCode,
        branchCode: record.branchCode,
        hasCredentials: Boolean(encryptedCredentials),
      },
    });

    return maskChannel(record);
  }

  public listChannels(ctx: AuthzContext): MaskedPaymentChannelView[] {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin', 'auditor']);
    return this.repo
      .listChannels(actor.schoolId)
      .filter((c) => {
        if (actor.isSchoolWide || c.campusId === null) return true;
        assertCampusScope(actor, c.campusId);
        return true;
      })
      .map(maskChannel);
  }

  public decryptCredentials(record: SchoolPaymentChannelRecord): MpesaChannelCredentials | null {
    if (!record.encryptedCredentials) return null;
    const raw = decryptSecret(record.encryptedCredentials, this.getEncryptionKey());
    return JSON.parse(raw) as MpesaChannelCredentials;
  }

  public resolveChannelForManualPayment(
    schoolId: string,
    campusId: string,
    method: 'cash' | 'cheque' | 'bank_slip',
    explicitChannelId?: string
  ): SchoolPaymentChannelRecord {
    if (explicitChannelId) {
      const ch = this.repo.findChannelById(schoolId, explicitChannelId);
      if (!ch || !ch.isActive) {
        throw new ApiError(404, 'CHANNEL_NOT_FOUND', 'Active payment channel not found in this school.');
      }
      return ch;
    }
    const desiredType: FinanceChannelType = method === 'cash' ? 'cash' : 'bank_account';
    const channels = this.repo.listChannels(schoolId).filter((c) => c.isActive);
    const match =
      channels.find((c) => c.channelType === desiredType && c.campusId === campusId) ??
      channels.find((c) => c.channelType === desiredType && c.campusId === null) ??
      channels.find((c) => c.channelType === desiredType);
    if (match) return match;

    // Auto-create a default manual channel if school has none yet for cash/bank
    const now = new Date().toISOString();
    return this.repo.insertChannel({
      id: generateUuid(),
      organizationId:
        this.repo.getDb().tables.schools.find((s) => s.id === schoolId)?.organizationId ?? '',
      schoolId,
      campusId: null,
      channelType: desiredType,
      displayName: desiredType === 'cash' ? 'School Cashier Desk' : 'Primary School Bank Account',
      accountNumber: desiredType === 'cash' ? 'CASH-MAIN' : 'BANK-MAIN',
      encryptedCredentials: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
  }

  public resolveMpesaChannel(
    schoolId: string,
    campusId: string,
    explicitChannelId?: string
  ): SchoolPaymentChannelRecord {
    if (explicitChannelId) {
      const ch = this.repo.findChannelById(schoolId, explicitChannelId);
      if (!ch || !ch.isActive) {
        throw new ApiError(404, 'CHANNEL_NOT_FOUND', 'Active M-Pesa channel not found.');
      }
      return ch;
    }
    const channels = this.repo
      .listChannels(schoolId)
      .filter(
        (c) =>
          c.isActive &&
          (c.channelType === 'mpesa_paybill' ||
            c.channelType === 'mpesa_till' ||
            c.channelType === 'mpesa_ratiba')
      );
    const match =
      channels.find((c) => c.campusId === campusId) ??
      channels.find((c) => c.campusId === null) ??
      channels[0];
    if (!match) {
      throw new ApiError(
        503,
        'MPESA_CHANNEL_NOT_CONFIGURED',
        'No active M-Pesa payment channel is configured for this school yet.'
      );
    }
    return match;
  }
}
