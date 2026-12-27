import type {
  Supplier as SafetySupplier,
  SupplierApiStatus,
} from './safetyGuards';
import type { Supplier as ReturnSupplier } from './types';

interface SupplierPhoneFields {
  phone?: string | null;
  contact_phone?: string | null;
}

const VALID_API_STATUSES = new Set<SupplierApiStatus>([
  'online',
  'offline',
  'degraded',
]);

function normalizeOptionalText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Menyelaraskan kolom telepon supplier lintas fitur:
 * - Fitur Retur Supplier memakai `phone`
 * - Fitur Pengaman memakai `contact_phone`
 */
export function resolveSupplierPhone(
  row: SupplierPhoneFields,
): string | null {
  return (
    normalizeOptionalText(row.phone) ??
    normalizeOptionalText(row.contact_phone) ??
    null
  );
}

export function normalizeSupplierForReturns<
  T extends ReturnSupplier & SupplierPhoneFields,
>(row: T): ReturnSupplier {
  const unifiedPhone = resolveSupplierPhone(row);
  return {
    ...row,
    phone: unifiedPhone,
    contact_phone: unifiedPhone,
  };
}

export function normalizeSupplierForSafety(
  row: Record<string, unknown>,
): SafetySupplier {
  const unifiedPhone = resolveSupplierPhone({
    phone: typeof row.phone === 'string' ? row.phone : null,
    contact_phone:
      typeof row.contact_phone === 'string' ? row.contact_phone : null,
  });

  const rawPriority = Number(row.priority_rank);
  const priorityRank =
    Number.isFinite(rawPriority) && rawPriority >= 1
      ? Math.trunc(rawPriority)
      : 1;

  const rawStatus =
    typeof row.api_status === 'string'
      ? (row.api_status as SupplierApiStatus)
      : 'online';
  const apiStatus: SupplierApiStatus = VALID_API_STATUSES.has(rawStatus)
    ? rawStatus
    : 'online';

  return {
    id: String(row.id ?? ''),
    name: String(row.name ?? ''),
    contact_phone: unifiedPhone,
    estimated_delivery_time: normalizeOptionalText(row.estimated_delivery_time),
    priority_rank: priorityRank,
    api_status: apiStatus,
    is_active: typeof row.is_active === 'boolean' ? row.is_active : true,
    created_at:
      typeof row.created_at === 'string' ? row.created_at : undefined,
    updated_at:
      typeof row.updated_at === 'string' ? row.updated_at : undefined,
  };
}
