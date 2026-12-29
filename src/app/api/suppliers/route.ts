import { z } from 'zod';
import { normalizeSupplierForReturns } from '@/lib/domain/supplier';
import type { Supplier } from '@/lib/domain/types';
import { localQuery, localStockEnabled } from '@/lib/stock/local';
import {
  apiError,
  apiOk,
  apiSupabaseNotConfigured,
  getSupabaseClient,
} from '@/lib/supabase/server';

const createSupplierSchema = z.object({
  name: z.string().trim().min(1, 'Nama supplier wajib diisi').max(150),
  contact_name: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  email: z
    .union([
      z.string().trim().email('Format email supplier tidak valid').max(120),
      z.literal(''),
      z.null(),
    ])
    .optional(),
  address: z.string().trim().max(250).optional().nullable(),
  notes: z.string().trim().max(250).optional().nullable(),
});

export async function GET() {
  if (localStockEnabled()) {
    const rows = await localQuery<Supplier>('select to_jsonb(s) as data from suppliers s order by name');
    return apiOk(rows.map(normalizeSupplierForReturns));
  }
  const supabase = getSupabaseClient();
  if (!supabase) return apiSupabaseNotConfigured();

  const { data, error } = await supabase
    .from('suppliers')
    .select('*')
    .order('name', { ascending: true });

  if (error) {
    return apiError(error.message, 500);
  }

  return apiOk(
    ((data ?? []) as Supplier[]).map((row) =>
      normalizeSupplierForReturns(row),
    ),
  );
}

export async function POST(request: Request) {
  const supabase = getSupabaseClient();
  if (!supabase && !localStockEnabled()) return apiSupabaseNotConfigured();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('Payload JSON tidak valid', 400);
  }

  const parsed = createSupplierSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      parsed.error.issues[0]?.message ?? 'Input supplier tidak valid',
      400,
    );
  }

  const normalizedPhone = parsed.data.phone || null;
  if (!supabase) {
    const { name, contact_name, email, address, notes } = parsed.data;
    const [created] = await localQuery<Supplier>(`
      insert into suppliers(name,contact_name,phone,contact_phone,email,address,notes)
      values ($1,$2,$3,$3,$4,$5,$6) on conflict (name) do nothing returning to_jsonb(suppliers) as data`,
      [name, contact_name || null, normalizedPhone, email || null, address || null, notes || null]);
    return created ? apiOk(normalizeSupplierForReturns(created), 201) : apiError('Nama supplier sudah terdaftar', 409);
  }

  const { data, error } = await supabase
    .from('suppliers')
    .insert({
      name: parsed.data.name,
      contact_name: parsed.data.contact_name || null,
      phone: normalizedPhone,
      contact_phone: normalizedPhone,
      email: parsed.data.email || null,
      address: parsed.data.address || null,
      notes: parsed.data.notes || null,
    })
    .select('*')
    .single();

  if (error) {
    const status = error.code === '23505' ? 409 : 500;
    return apiError(
      error.code === '23505'
        ? 'Nama supplier sudah terdaftar'
        : error.message,
      status,
    );
  }

  return apiOk(normalizeSupplierForReturns(data as Supplier), 201);
}
