'use client';

import { ArrowRight, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { planMovement, todayWib, type Movement } from '@/lib/domain/stock';
import { round3 } from '@/lib/domain/inventory-audit';
import type { InventoryAuditItem } from '@/lib/domain/types';

export type StockSelection = { item: InventoryAuditItem; batchId?: string };

interface Props {
  selection: StockSelection;
  onClose: () => void;
  onSaved: (message: string) => void;
  onRefresh: () => Promise<void>;
}

const field = 'mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal';
const number = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 });

export function StockMovementDialog({ selection, onClose, onSaved, onRefresh }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { ingredient, batches } = selection.item;
  const [kind, setKind] = useState<Movement['kind']>(selection.batchId ? 'count' : 'out');
  const [batchId, setBatchId] = useState(selection.batchId ?? '');
  const [input, setInput] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);

  useEffect(() => {
    const current = dialog.current!;
    current.showModal();
    return () => current.close();
  }, []);

  const today = todayWib();
  const counting = kind === 'count';
  const options = batches.filter(b => counting || b.expires_at >= today);
  const batch = options.find(b => b.id === batchId);
  const available = batch?.quantity ?? round3(options.reduce((sum, b) => sum + b.quantity, 0));
  const amount = input === '' ? NaN : Number(input);
  const changes = planMovement(batches, kind, batchId, amount, today);
  const format = (value: number) => number.format(value) + ' ' + ingredient.unit;
  const difference = round3(changes.reduce((sum,c) => sum + c.after_qty - c.before_qty, 0));
  const invalid = !counting && !options.length ? 'Tidak ada stok layak pakai hari ini.'
    : input === '' || changes.length ? ''
    : counting && amount === available ? 'Jumlah fisik sama dengan catatan gudang.'
    : !counting && amount > available ? 'Jumlah melebihi stok yang tersedia.'
    : 'Periksa jumlah. Gunakan maksimal tiga angka desimal.';

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!changes.length || saving || conflict || (counting && !notes.trim())) return;
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/inventory/movements', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ingredient_id: ingredient.id, kind, changes, notes }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        setConflict(response.status === 409);
        setError(result.error ?? 'Gagal mencatat perubahan stok.');
        return;
      }
      onSaved(`${ingredient.name} · ${counting ? 'Koreksi' : 'Stok keluar'} ${difference > 0 ? '+' : ''}${format(difference)} dari ${changes.length} batch.`);
    } catch {
      setError('Status penyimpanan belum diketahui. Periksa riwayat sebelum mencoba lagi.');
      setConflict(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="stock-title" onCancel={e => { e.preventDefault(); if (!saving) onClose(); }}
      className="fixed inset-0 m-auto max-h-[92dvh] w-[32rem] max-w-[94vw] overflow-y-auto rounded-2xl bg-white text-slate-900 shadow-xl backdrop:bg-slate-950/40">
      <form onSubmit={save} className="space-y-4 p-5 sm:p-6">
        <header className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-emerald-700">Mutasi hari ini · {today} WIB</p>
            <h2 id="stock-title" className="mt-1 text-xl font-bold">{ingredient.name}</h2>
          </div>
          <button type="button" aria-label="Tutup mutasi" disabled={saving} onClick={onClose} className="toolbar-button"><X size={18} /></button>
        </header>
        <fieldset disabled={saving || conflict} className="space-y-4">
          <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
            {(['out', 'count'] as const).map(action => (
              <button key={action} type="button" aria-pressed={kind === action}
                className="flex-1 rounded-lg text-sm font-semibold text-slate-600 aria-pressed:bg-white aria-pressed:text-emerald-700 aria-pressed:shadow-sm"
                onClick={() => {
                  if (kind === action) return;
                  setKind(action);
                  setBatchId(action === 'out' ? '' : (selection.batchId || batches[0].id));
                  setInput(''); setNotes(''); setError('');
                }}>{action === 'out' ? 'Stok keluar' : 'Koreksi stok'}</button>
            ))}
          </div>
          <label className="block text-sm font-semibold">Batch penyimpanan
            <select className={field} value={batchId} onChange={e => {setBatchId(e.target.value); setInput('');}}>
              {!counting && <option value="">Otomatis · Kedaluwarsa terdekat dulu</option>}
              {options.map(b => (
                <option key={b.id} value={b.id}>
                  {b.storage_location} · {b.expires_at} · {format(b.quantity)} · #{b.id.slice(0,6)}
                </option>
              ))}
            </select>
          </label>
          <p className="text-sm text-slate-600">
            {counting ? 'Saldo batch saat ini' : 'Tersedia hari ini'} <strong>{format(available)}</strong>
            {counting && batch && batch.expires_at < today && ' · Sudah kedaluwarsa'}
          </p>
          <label className="block text-sm font-semibold">
            {counting ? 'Jumlah fisik setelah dihitung' : 'Jumlah keluar'} ({ingredient.unit})
            <input className={field} required type="number" inputMode="decimal" step="0.001"
              min={counting ? 0 : 0.001} max={counting ? 999999999.999 : available}
              value={input} onChange={e => setInput(e.target.value)} placeholder="0" />
          </label>
          {invalid && <p role="alert" className="text-sm text-rose-700">{invalid}</p>}
          {changes.length > 0 && (
            <section className="space-y-2 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-950" aria-live="polite">
              <h3 className="font-semibold">Perubahan saldo · {difference > 0 ? '+' : ''}{format(difference)}</h3>
              {changes.map(change => {
                const b = batches.find(row => row.id === change.batch_id)!;
                return (
                  <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-emerald-200 pt-2">
                    <div>{b.storage_location}<p className="text-xs text-emerald-800">{b.expires_at} · #{b.id.slice(0,6)}</p></div>
                    <span className="flex items-center gap-2 font-medium tabular-nums">
                      {number.format(change.before_qty)} <ArrowRight size={15} aria-label="menjadi" /> {format(change.after_qty)}
                    </span>
                  </div>
                );
              })}
              {changes.some(c => !c.after_qty) && <p className="text-xs">Batch yang habis hanya akan tampil di riwayat.</p>}
            </section>
          )}
          <label className="block text-sm font-semibold">
            {counting ? 'Alasan koreksi' : 'Catatan (opsional)'}
            <input className={field} required={counting} maxLength={250} value={notes}
              onChange={e => setNotes(e.target.value)} placeholder={counting ? 'Contoh: hasil stok opname' : 'Contoh: dikirim ke dapur'} />
          </label>
        </fieldset>
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        {conflict ? (
          <button type="button" className="toolbar-button w-full" onClick={() => {onClose(); void onRefresh();}}>Muat ulang stok</button>
        ) : (
          <button type="submit" className="primary-button w-full"
            disabled={saving || !changes.length || (counting && !notes.trim())}>
            {saving ? 'Menyimpan…' : counting ? 'Simpan koreksi' : 'Simpan stok keluar'}
          </button>
        )}
      </form>
    </dialog>
  );
}
