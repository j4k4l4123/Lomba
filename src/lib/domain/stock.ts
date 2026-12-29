import { z } from 'zod';
import type { ClassifiedBatch } from './types';

export function todayWib() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date());
}

export const stockQuantity = z.number().min(0).max(999999999.999)
  .refine(value => Math.round(value * 1000) / 1000 === value, 'Gunakan maksimal 3 angka desimal.');

export const unitCost = z.number().min(0).max(999999999999.99)
  .refine(value => Math.round(value * 100) / 100 === value, 'Harga maksimal dua angka desimal.');

export const stockMoney = new Intl.NumberFormat('id-ID', {
  style: 'currency', currency: 'IDR', minimumFractionDigits: 0, maximumFractionDigits: 2,
});

const changeSchema = z.object({
  batch_id: z.uuid(),
  before_qty: stockQuantity,
  after_qty: stockQuantity,
  unit_cost: unitCost.nullish(),
});

export const movementSchema = z.object({
  ingredient_id: z.uuid(),
  kind: z.enum(['out', 'count', 'waste']),
  notes: z.string().trim().max(250),
  changes: z.array(changeSchema).min(1),
}).refine(({ changes, kind, notes }) => {
  if (kind === 'count') {
    return !!notes && changes.length === 1 && changes[0].after_qty !== changes[0].before_qty;
  }
  if (kind === 'waste' && (!notes || changes.length !== 1)) return false;
  return new Set(changes.map(c => c.batch_id)).size === changes.length &&
    changes.every(c => c.after_qty < c.before_qty);
}, 'Periksa jumlah, batch, dan alasan koreksi.');

export type Movement = z.infer<typeof movementSchema>;
export type StockHistory = Movement['changes'][number] & {
  id: number;
  created_at: string;
  ingredient_name: string;
  unit: string;
  storage_location: string;
  expires_at: string;
  unit_cost: number | null;
  is_return: boolean;
  notes: string | null;
  kind: Movement['kind'] | 'opening' | 'in' | 'delete' | 'change';
};

export function planMovement(
  batches: ClassifiedBatch[], kind: Movement['kind'], batchId: string,
  quantity: number, today: string,
): Movement['changes'] {
  if (!stockQuantity.safeParse(quantity).success) return [];
  const selected = batches.find(b => b.id === batchId);
  if (kind === 'count') {
    if (!selected || selected.quantity === quantity) return [];
    return [{ batch_id: selected.id, before_qty: selected.quantity, after_qty: quantity }];
  }

  // Hitung dalam perseribuan satuan supaya sisa pecahan tetap tepat.
  let needed = Math.round(quantity * 1000);
  if (kind === 'waste') {
    if (!selected || !needed) return [];
    const remaining = Math.round(selected.quantity * 1000) - needed;
    return remaining < 0 ? [] : [
      { batch_id: selected.id, before_qty: selected.quantity, after_qty: remaining / 1000 },
    ];
  }
  const changes: Movement['changes'] = [];
  const eligible = batches.filter(b => b.expires_at >= today && b.quantity > 0 && (!batchId || b.id === batchId));
  eligible.sort((a,b) => a.expires_at.localeCompare(b.expires_at) || a.id.localeCompare(b.id));
  for (const batch of eligible) {
    if (!needed) break;
    const available = Math.round(batch.quantity * 1000);
    const taken = Math.min(available, needed);
    changes.push({ batch_id: batch.id, before_qty: batch.quantity, after_qty: (available - taken) / 1000 });
    needed -= taken;
  }
  return needed ? [] : changes;
}
