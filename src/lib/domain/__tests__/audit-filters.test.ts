import { describe, expect, it } from 'vitest';
import { matchesAuditFilter } from '../audit-filters';
import { auditInventory } from '../inventory-audit';

function audit(dates: string[]) {
  const ingredient = {
    id: '1', name: 'Susu', safety_stock: 3, unit: 'liter', shelf_life_days: 4,
  };
  const batches = dates.map((expires_at, i) => ({
    id: String(i), ingredient_id: ingredient.id, quantity: 2, storage_location: 'Kulkas', expires_at,
  }));
  return auditInventory([ingredient], batches, '2026-12-28').items[0];
}

describe('warehouse filters', () => {
  it('shows expired batches even when enough fresh stock remains', () => {
    const item = audit(['2026-12-27', '2026-12-30', '2026-12-31']);
    expect(matchesAuditFilter(item, 'kedaluwarsa')).toBe(true);
    expect(matchesAuditFilter(item, 'aman')).toBe(false);
    expect(matchesAuditFilter(item, 'kritis')).toBe(false);
  });

  it('keeps the upcoming expiry warning when stock is critical', () => {
    const item = audit(['2026-12-29']);
    expect(matchesAuditFilter(item, 'segera_kedaluwarsa')).toBe(true);
    expect(matchesAuditFilter(item, 'kritis')).toBe(true);
  });

  it('counts fully expired stock as critical, consistent with the audit summary', () => {
    const item = audit(['2026-12-27']);
    expect(matchesAuditFilter(item, 'kritis')).toBe(true);
    expect(matchesAuditFilter(item, 'kedaluwarsa')).toBe(true);
  });

  it('includes safe ingredients in all and safe filters', () => {
    const item = audit(['2026-12-30', '2026-12-31']);
    expect(matchesAuditFilter(item, 'all')).toBe(true);
    expect(matchesAuditFilter(item, 'aman')).toBe(true);
  });
});
