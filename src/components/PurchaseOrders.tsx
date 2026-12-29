'use client';

import { ClipboardCopy, Plus, Trash2, Truck } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { detectPriceSpike, resolveSupplierWithFallback, type DraftPurchaseOrder as Order, type IngredientPriceHistory, type Supplier, type SupplierCatalogItem } from '@/lib/domain/safetyGuards';
import { todayWib } from '@/lib/domain/stock';
import type { Ingredient } from '@/lib/domain/types';
import type { OverviewNavigateTarget } from './OverviewDashboard';

interface Props {
  ingredients: Ingredient[];
  suppliers: Supplier[];
  catalog: SupplierCatalogItem[];
  orders: Order[];
  plan?: OverviewNavigateTarget['purchasePlan'];
  approvalKeyRequired: boolean;
  alerts: Record<string, string[]> | null;
  priceHistory: IngredientPriceHistory[];
  onSuppliers: () => void;
  onRefresh: () => Promise<void>;
}

const labels = {
  pending_approval: 'Menunggu persetujuan', approved: 'Disetujui',
  revised: 'Perlu revisi', rejected: 'Ditolak', expired: 'Kedaluwarsa',
};
const amount = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const qty = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 });
const timestamp = (value: string) => new Date(value).toLocaleString('id-ID', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta',
}) + ' WIB';
const field = 'block w-full rounded-xl border border-slate-300 bg-white px-3 text-sm mt-1';
const blank = () => ({ ingredientId: '', quantity: '', supplierId: '' });

async function postOrder(payload: object, key = '') {
  const res = await fetch('/api/purchase-orders', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-po-key': key },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.error || 'Pesanan gagal diproses.');
  return json.data;
}

type EditorProps = Pick<Props, 'ingredients' | 'suppliers' | 'catalog' | 'priceHistory' | 'onSuppliers' | 'plan'> & {
  revision?: Order;
  close: () => void;
  submitted: (orders: Order[]) => void;
};

function DraftEditor({ ingredients, suppliers, catalog, priceHistory, onSuppliers, plan, revision, close, submitted }: EditorProps) {
  const [lines, setLines] = useState(() => {
    const initial = revision?.items?.length ? revision.items.map(item => ({
      ingredientId: item.ingredient_id, quantity: String(item.quantity), supplierId: '',
    })) : plan?.items.map(item => ({ ...item, quantity: String(item.quantity), supplierId: '' }));
    return initial?.length ? initial : [blank()];
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submission = useRef('');
  const today = todayWib();
  const target = revision?.target_date ?? plan?.date ?? today;
  const totals = new Map<string, number>();
  const resolved = lines.map(line => {
    const ing = ingredients.find(i => i.id === line.ingredientId);
    const quantity = Number(line.quantity);
    const eligible = catalog.filter(item => item.ingredient_id === line.ingredientId && item.is_available &&
      item.available_stock >= quantity && item.available_stock > 0 &&
      suppliers.some(s => s.id === item.supplier_id && s.is_active && s.api_status === 'online'));
    const best = ing && quantity > 0 ? resolveSupplierWithFallback({
      ingredientId: ing.id, ingredientName: ing.name, unit: ing.unit,
      requiredQuantity: quantity, suppliers, catalogItems: catalog,
    }) : null;
    const supplierId = line.supplierId || best?.selectedSupplier?.supplierId;
    const offer = eligible.find(item => item.supplier_id === supplierId);
    const subtotal = offer ? Math.round(Math.round(offer.unit_price * 100) * Math.round(quantity * 1000) / 1000) : 0;
    if (offer) totals.set(offer.supplier_id, (totals.get(offer.supplier_id) ?? 0) + subtotal);
    const price = ing && offer && detectPriceSpike({
      ingredientId: ing.id, ingredientName: ing.name, unit: ing.unit,
      currentUnitPrice: offer.unit_price, referenceDate: today, priceHistory,
    });
    return { ing, quantity, eligible, best, offer, subtotal, price };
  });
  const valid = resolved.every(row => row.offer && row.ing && row.quantity > 0)
    && (!revision || totals.size === 1) && lines.length <= 100;
  function change(index: number, patch: Partial<ReturnType<typeof blank>>) {
    setLines(prev => prev.map((line, i) => index === i ? { ...line, ...patch } : line));
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || busy) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    submission.current ||= crypto.randomUUID();
    setBusy(true);
    setError('');
    try {
      const created = await postOrder({
        ...values, action: 'submit', submission_id: submission.current, revision_of: revision?.id,
        items: resolved.map(({ ing, quantity, offer }) => ({
          ingredient_id: ing!.id, quantity, supplier_id: offer!.supplier_id, unit_price: offer!.unit_price,
        })),
      });
      submitted(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Periksa jaringan dan daftar pesanan.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel p-4 sm:p-5" onSubmit={submit}>
      <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-bold">{revision ? 'Revisi ' + revision.po_reference : plan ? 'Draf dari rencana belanja' : 'Draf pembelian baru'}</h3>
          <button type="button" className="toolbar-button" onClick={onSuppliers}><Truck size={17} /> Kelola pemasok</button>
        </div>
        {revision && <p className="rounded-xl bg-amber-50 p-3 text-amber-900">Alasan revisi · {revision.review_note}. Pilih satu pemasok untuk pengajuan ulang.</p>}
        {target < today && <p className="rounded-xl bg-amber-50 p-3 text-amber-900">Tanggal sebelumnya sudah lewat. Periksa kembali tanggal kebutuhan dan jumlah bahan.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Nama pengaju<input name="requested_by" autoComplete="off" defaultValue={revision?.requested_by ?? ''} required maxLength={100} className={field} /></label>
          <label>Tanggal kebutuhan<input name="target_date" type="date" defaultValue={target < today ? today : target} min={today} required className={field} /></label>
        </div>
        <p className="text-slate-600">Pilihan otomatis mengutamakan pemasok utama, lalu prioritas dan harga. Hanya pemasok online dengan stok cukup yang dapat dipilih.</p>
        {lines.map((line, i) => {
          const { ing, eligible, best, offer, subtotal, price } = resolved[i];
          return (
            <div key={i} className="space-y-2 border-t border-slate-200 pt-3">
              <div className="grid items-end gap-3 sm:grid-cols-[2fr_1fr] xl:grid-cols-[2fr_1fr_3fr_auto]">
                <label>Bahan {i + 1}
                  <select required className={field} value={line.ingredientId}
                    onChange={e => change(i, { ingredientId: e.target.value, supplierId: '' })}>
                    <option value="">Pilih bahan</option>
                    {ingredients.map(item => <option key={item.id} value={item.id}
                      disabled={lines.some((other, j) => j !== i && other.ingredientId === item.id)}>{item.name}</option>)}
                  </select>
                </label>
                <label>Jumlah {ing?.unit}
                  <input type="number" required min="0.001" step="0.001" max="999999999.999" className={field}
                    value={line.quantity} onChange={e => change(i, { quantity: e.target.value })} />
                </label>
                <label>Pemasok dan harga satuan
                  <select className={field} value={line.supplierId} onChange={e => change(i, { supplierId: e.target.value })}>
                    <option value="">Otomatis{best?.selectedSupplier ? ' · ' + best.selectedSupplier.supplierName : ''}</option>
                    {line.supplierId && !offer && <option value={line.supplierId}>Pilihan tidak tersedia</option>}
                    {eligible.map(item => <option key={item.id} value={item.supplier_id}>
                      {suppliers.find(s => s.id === item.supplier_id)?.name} · {amount.format(item.unit_price)}
                    </option>)}
                  </select>
                </label>
                <button type="button" className="toolbar-button disabled:opacity-40" aria-label={'Hapus bahan ' + (i + 1)}
                  disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => i !== j))}><Trash2 size={17} /></button>
              </div>
              {offer && ing && <p className="text-emerald-800">
                {!line.supplierId && best?.didFallback && 'Pemasok cadangan · '}
                {amount.format(offer.unit_price)}/{ing.unit} · Tersedia {qty.format(offer.available_stock)} {ing.unit} · <strong>{amount.format(subtotal / 100)}</strong>
              </p>}
              {best && !offer && <p className="text-amber-800">Tidak tersedia untuk jumlah ini. Pilih pemasok lain atau perbarui katalog.</p>}
              {price?.isPriceSpike && <p className="rounded-xl bg-amber-50 p-3 text-amber-900">{price.message} Periksa penawaran lain sebelum mengajukan.</p>}
            </div>
          );
        })}
        <button type="button" className="toolbar-button disabled:opacity-50" disabled={lines.length >= Math.min(ingredients.length, 100)}
          onClick={() => setLines([...lines, blank()])}><Plus size={16} /> Tambah bahan</button>
        <label className="block">Catatan untuk peninjau (opsional)
          <input name="notes" maxLength={500} className={field} defaultValue={revision?.notes ?? ''} />
        </label>
        <div className="space-y-1 rounded-xl bg-slate-50 p-4">
          {Array.from(totals, ([id, value]) => <p className="flex flex-wrap justify-between gap-2" key={id}>
            <span>{suppliers.find(s => s.id === id)?.name}</span>{amount.format(value / 100)}
          </p>)}
          <p className="flex flex-wrap justify-between gap-2 font-bold">Total {totals.size} draf <span>{amount.format(Array.from(totals.values()).reduce((a,b) => a+b, 0) / 100)}</span></p>
          <p className="text-xs text-slate-600">Satu draf per pemasok. Pengajuan menunggu keputusan manusia dan belum dikirim ke pemasok.</p>
        </div>
        {revision && totals.size > 1 && <p role="alert">Pilih satu pemasok untuk seluruh bahan pada revisi ini.</p>}
        {error && <p role="alert" className="text-rose-700">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="toolbar-button" onClick={close}>Batalkan</button>
          <button type="submit" className="primary-button" disabled={!valid || busy}>{busy ? 'Mengajukan…' : 'Ajukan untuk persetujuan'}</button>
        </div>
      </fieldset>
    </form>
  );
}

function ReviewForm({ order, keyRequired, alerts, onComplete }: {
  order: Order;
  alerts: string[];
  keyRequired: boolean;
  onComplete: (order: Order) => void;
}) {
  const [decision, setDecision] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!decision || busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const updated = await postOrder({
        action: 'review', id: order.id, status: decision, confirmed: fields.has('confirmed'),
        reviewed_by: fields.get('reviewed_by'), review_note: fields.get('review_note'),
        acknowledged_alerts: fields.has('acknowledged') ? alerts : [],
      }, String(fields.get('key') || ''));
      onComplete(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Periksa koneksi dan status pesanan.');
    } finally {
      setBusy(false);
    }
  }
  const needsRevision = !order.items?.length || order.target_date < todayWib();
  return (
    <form onSubmit={submit} className="mt-4 border-t border-slate-200 pt-4">
      <fieldset disabled={busy} className="space-y-3">
        <legend className="font-semibold">Tinjau {order.po_reference}</legend>
        {needsRevision && <p className="text-amber-800">Tanggal sudah lewat atau draf lama belum memiliki rincian. Minta revisi sebelum persetujuan.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Nama peninjau<input name="reviewed_by" autoComplete="off" required maxLength={100} className={field} /></label>
          <label>Keputusan
            <select required value={decision} onChange={e => setDecision(e.target.value)} className={field}>
              <option value="">Pilih keputusan</option>
              <option value="approved" disabled={needsRevision}>Setujui</option>
              <option value="revised">Minta revisi</option>
              <option value="rejected">Tolak</option>
            </select>
          </label>
        </div>
        <label className="block">Alasan keputusan {decision === 'approved' && !alerts.length ? '(opsional)' : '(wajib)'}
          <input name="review_note" required={decision !== 'approved' || !!alerts.length} maxLength={500} className={field} />
        </label>
        {decision === 'approved' && alerts.length > 0 && (
          <label className="flex items-start gap-2 text-amber-900">
            <input type="checkbox" key={JSON.stringify(alerts)} name="acknowledged" required className="mt-1 size-4 shrink-0" />
            Saya telah memeriksa peringatan di atas dan tetap menyetujui pesanan ini.
          </label>
        )}
        {keyRequired && <label className="block">Kunci persetujuan
          <input name="key" type="password" required autoComplete="off" className={field} />
        </label>}
        <label className="flex items-start gap-2">
          <input type="checkbox" name="confirmed" key={decision} required className="mt-1 size-4 shrink-0" />
          Saya sudah memeriksa rincian dan total {amount.format(order.total_estimated_amount)}. Keputusan ini akan dicatat permanen.
        </label>
        {error && <p role="alert" className="text-rose-700">{error}</p>}
        <button className="primary-button" type="submit" disabled={busy || !decision}>{busy ? 'Menyimpan…' : 'Simpan keputusan'}</button>
      </fieldset>
    </form>
  );
}

function SupplierMessage({ order }: { order: Order }) {
  const [notice, setNotice] = useState('');
  const message = [
    'Yth. ' + order.supplier_name + ',',
    'Mohon konfirmasi pesanan ' + order.po_reference + ' untuk ' + order.target_date + '.',
    ...(order.items ?? []).map(item => `- ${item.name} · ${qty.format(item.quantity)} ${item.unit} × ${amount.format(item.unit_price)} = ${amount.format(item.subtotal)}`),
    'Total ' + amount.format(order.total_estimated_amount) + '. Terima kasih.',
  ].join('\n');
  return (
    <div className="mt-4 space-y-2">
      <textarea className={field + ' py-2'} aria-label="Pesan untuk pemasok" readOnly rows={5} value={message} />
      <button type="button" className="toolbar-button" onClick={async () => {
        try {
          await navigator.clipboard.writeText(message);
          setNotice('Pesan disalin. Belum ada pesan yang dikirim.');
        } catch {
          setNotice('Pilih teks di atas dan salin secara manual.');
        }
      }}><ClipboardCopy size={16} /> Salin pesan pemasok</button>
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}

export function PurchaseOrders(props: Props) {
  const { orders, onRefresh, approvalKeyRequired, onSuppliers } = props;
  const [editor, setEditor] = useState<'plan' | 'new' | Order | null>(props.plan ? 'plan' : null);
  const [filter, setFilter] = useState('all');
  const [notice, setNotice] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);
  const visible = orders.filter(order => filter === 'all' || order.status === filter);
  const revision = typeof editor === 'object' && editor ? editor : undefined;
  const refFor = (id: string) => orders.find(row => row.id === id)?.po_reference ?? id;

  function openEditor(value: 'new' | Order) {
    setEditor(value);
    setNotice('');
    requestAnimationFrame(() => editorRef.current?.scrollIntoView({ block: 'start' }));
  }
  async function finish(message: string) {
    setNotice(message);
    setFilter('all');
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
      editorRef.current?.scrollIntoView({ block: 'start' });
    }
  }
  return (
    <div className="scroll-mt-24 space-y-4" ref={editorRef}>
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900">{notice}</p>}
      {!editor && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={onSuppliers} className="toolbar-button"><Truck size={16} /> Kelola pemasok</button>
          <button type="button" onClick={() => openEditor('new')} disabled={!props.ingredients.length || refreshing} className="primary-button"><Plus size={16} /> Buat draf PO</button>
        </div>
      )}
      {!props.ingredients.length && <p>Tambahkan bahan di Stok gudang terlebih dahulu.</p>}
      {!props.alerts && <p role="alert">Pengaman PO belum tersedia. Periksa migrasi 010 dan kunci server sebelum meninjau.</p>}
      {!props.catalog.length && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Tambahkan pemasok dan isikan harga serta stok bahan di katalog. Kembali ke Draf &amp; persetujuan untuk melanjutkan.</p>}
      {editor && <DraftEditor {...props} plan={editor === 'plan' ? props.plan : undefined} revision={revision}
        close={() => setEditor(null)} submitted={created => {
          setEditor(null);
          void finish(created.map(order => order.po_reference).join(', ') + ' menunggu persetujuan.');
        }} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-bold">Daftar pesanan ({visible.length})</h3>
        <select aria-label="Filter keputusan" className="rounded-xl border border-slate-300 bg-white px-3 text-sm"
          value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="all">Semua status</option>
          {Object.entries(labels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </div>
      {!visible.length && <p className="panel p-5 text-sm text-slate-600">{orders.length ? 'Tidak ada pesanan dengan status ini.' : 'Belum ada draf. Mulai dari rencana belanja atau buat draf manual.'}</p>}
      {visible.map(order => {
        const replacement = orders.find(other => other.revision_of === order.id);
        const alerts = order.status === 'pending_approval' ? props.alerts?.[order.id] ?? [] : order.review_alerts ?? [];
        return (
          <details key={order.id + order.status} className="panel p-4 text-sm sm:p-5">
            <summary>
              <span className="font-bold">{order.po_reference} · {order.supplier_name || 'Draf lama'}</span>
              <span className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <span className={order.status === 'pending_approval' || order.status === 'revised' ? 'font-semibold text-amber-800' :
                  order.status === 'approved' ? 'font-semibold text-emerald-700' : 'font-semibold text-rose-700'}>{labels[order.status]}</span>
                <span>Target {order.target_date}</span>
                <strong>{amount.format(order.total_estimated_amount)}</strong>
                {alerts.length > 0 && <span className="rounded-lg bg-amber-100 px-2 py-1 font-semibold text-amber-900">{alerts.length} peringatan</span>}
              </span>
            </summary>
            <div className="mt-4 space-y-2">
              {order.supplier_phone && <p>Kontak pemasok · {order.supplier_phone}</p>}
              <p>Pengaju · {order.requested_by || 'Tidak tercatat'} {order.created_at && '· ' + timestamp(order.created_at)}</p>
              {order.notes && <p>Catatan · {order.notes}</p>}
              {alerts.length > 0 && <ul className="list-disc space-y-1 rounded-xl bg-amber-50 py-3 pr-3 pl-7 text-amber-900">
                {alerts.map(alert => <li key={alert}>{alert}</li>)}
              </ul>}
              {order.revision_of && <p>Revisi dari {refFor(order.revision_of)}</p>}
              <ul className="divide-y divide-slate-200 rounded-xl bg-slate-50 px-3">
                {order.items?.map(item => (
                  <li key={item.ingredient_id} className="flex flex-wrap justify-between gap-2 py-3">
                    <span><strong>{item.name}</strong> · {qty.format(item.quantity)} {item.unit} × {amount.format(item.unit_price)}</span>
                    <strong>{amount.format(item.subtotal)}</strong>
                  </li>
                ))}
              </ul>
              {order.reviewed_at && <p>Ditinjau oleh <strong>{order.reviewed_by}</strong> · {timestamp(order.reviewed_at)}</p>}
              {order.review_note && <p>Alasan · {order.review_note}</p>}
              {replacement && <p>Diajukan ulang sebagai {replacement.po_reference}</p>}
            </div>
            {order.status === 'pending_approval' && !refreshing && props.alerts && (
              <ReviewForm order={order} keyRequired={approvalKeyRequired} alerts={alerts}
                onComplete={updated => void finish(updated.po_reference + ' · ' + labels[updated.status])} />
            )}
            {order.status === 'revised' && !replacement && (
              <button className="primary-button mt-3" disabled={!!editor} type="button" onClick={() => openEditor(order)}>Perbaiki draf</button>
            )}
            {order.status === 'approved' && !!order.items?.length && <SupplierMessage order={order} />}
          </details>
        );
      })}
    </div>
  );
}
