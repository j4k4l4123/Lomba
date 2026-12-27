import { describe, expect, it } from 'vitest';
import {
  normalizeSupplierForReturns,
  normalizeSupplierForSafety,
  resolveSupplierPhone,
} from '../supplier';

describe('supplier cross-feature normalization', () => {
  it('resolves phone from either phone or contact_phone and trims whitespace', () => {
    expect(
      resolveSupplierPhone({ phone: ' 0812-3456-7890 ', contact_phone: null }),
    ).toBe('0812-3456-7890');
    expect(
      resolveSupplierPhone({ phone: '   ', contact_phone: ' 0821-9999-0000 ' }),
    ).toBe('0821-9999-0000');
    expect(resolveSupplierPhone({ phone: null, contact_phone: '' })).toBeNull();
  });

  it('normalizes a supplier created via Fitur Pengaman for Retur Supplier without mutating input', () => {
    const input = {
      id: 'sup-1',
      name: 'CV Segar Jaya',
      contact_phone: '0813-1111-2222',
      phone: null,
      priority_rank: 1,
      api_status: 'online' as const,
      is_active: true,
    };

    const result = normalizeSupplierForReturns(input);

    expect(result.phone).toBe('0813-1111-2222');
    expect(result.contact_phone).toBe('0813-1111-2222');
    expect(input.phone).toBeNull();
  });

  it('normalizes a supplier created via Retur Supplier for Fitur Pengaman with safe defaults', () => {
    const row = {
      id: 'sup-2',
      name: 'PT Dapur Nusantara',
      contact_name: 'Budi',
      phone: '0855-7777-8888',
      contact_phone: null,
    };

    const result = normalizeSupplierForSafety(row);

    expect(result).toEqual({
      id: 'sup-2',
      name: 'PT Dapur Nusantara',
      contact_phone: '0855-7777-8888',
      estimated_delivery_time: null,
      priority_rank: 1,
      api_status: 'online',
      is_active: true,
      created_at: undefined,
      updated_at: undefined,
    });
  });

  it('falls back to valid defaults when priority_rank or api_status are invalid', () => {
    const result = normalizeSupplierForSafety({
      id: 'sup-3',
      name: 'Toko Bahan Segar',
      priority_rank: 0,
      api_status: 'unknown',
      is_active: false,
    });

    expect(result.priority_rank).toBe(1);
    expect(result.api_status).toBe('online');
    expect(result.is_active).toBe(false);
  });
});
