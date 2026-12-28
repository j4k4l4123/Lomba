import type { IngredientAuditStatus, InventoryAuditItem } from './types';

export type AuditStatusFilter = 'all' | IngredientAuditStatus;

// One ingredient can have usable stock and several batches at different stages.
export function matchesAuditFilter(item: InventoryAuditItem, filter: AuditStatusFilter) {
  switch (filter) {
    case 'all': return true;
    case 'kritis': return item.status === 'kritis' || item.status === 'kedaluwarsa';
    case 'kedaluwarsa': return item.batches.some(batch => batch.status === 'expired');
    case 'segera_kedaluwarsa': return item.batches.some(batch => batch.status === 'expiring_soon');
    case 'aman': return item.status === 'aman' && item.batches.every(batch => batch.status === 'fresh');
  }
}
