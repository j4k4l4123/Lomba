'use client';

import {
  AlertCircle,
  ArrowRight,
  Check,
  ClipboardCopy,
  FileText,
  MessageSquareText,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildSupplierReturnMessage,
  extractReturnCandidateBatches,
  formatRupiah,
  getNextReturnStatuses,
  previewReturnDeductions,
  RETURN_CATEGORY_LABELS,
  RETURN_REASON_LABELS,
  RETURN_RESOLUTION_LABELS,
  RETURN_STATUS_LABELS,
} from '@/lib/domain/supplier-returns';
import type {
  Ingredient,
  InventoryAuditItem,
  ReturnCandidateBatch,
  ReturnItemCategory,
  ReturnReason,
  ReturnResolutionType,
  Supplier,
  SupplierReturnStatus,
  SupplierReturnSummary,
  SupplierReturnWithDetails,
} from '@/lib/domain/types';

export type ReturnsSubTab = 'list' | 'create' | 'suppliers';

interface SupplierReturnsTabProps {
  migrationMissing: boolean;
  suppliers: Supplier[];
  returns: SupplierReturnWithDetails[];
  returnSummary: SupplierReturnSummary;
  ingredients: Ingredient[];
  auditItems: InventoryAuditItem[];
  referenceDate: string;
  onRefresh: () => Promise<void>;
  initialSubTab?: ReturnsSubTab;
  initialBatchId?: string;
}

interface ReturnDraftItem {
  localId: string;
  item_category: ReturnItemCategory;
  ingredient_id: string;
  inventory_batch_id: string;
  item_name: string;
  unit: string;
  quantity: string;
  unit_price: string;
  reason: ReturnReason;
  condition_notes: string;
  deduct_from_batch: boolean;
}

const STATUS_BADGE: Record<
  SupplierReturnStatus,
  { label: string; className: string }
> = {
  draft: {
    label: 'Draft',
    className: 'bg-slate-100 text-slate-700 ring-slate-300',
  },
  diajukan: {
    label: 'Diajukan',
    className: 'bg-amber-50 text-amber-700 ring-amber-200',
  },
  disetujui: {
    label: 'Disetujui',
    className: 'bg-sky-50 text-sky-700 ring-sky-200',
  },
  dikirim: {
    label: 'Dikirim',
    className: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  },
  selesai: {
    label: 'Selesai',
    className: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
  ditolak: {
    label: 'Ditolak',
    className: 'bg-rose-50 text-rose-700 ring-rose-200',
  },
};

const CATEGORY_BADGE: Record<ReturnItemCategory, string> = {
  bahan: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  barang: 'bg-sky-50 text-sky-700 ring-sky-200',
  alat: 'bg-violet-50 text-violet-700 ring-violet-200',
};

let draftItemSequence = 1;

function createEmptyDraftItem(
  overrides: Partial<ReturnDraftItem> = {},
): ReturnDraftItem {
  return {
    localId: `draft-${draftItemSequence++}`,
    item_category: 'bahan',
    ingredient_id: '',
    inventory_batch_id: '',
    item_name: '',
    unit: 'kg',
    quantity: '',
    unit_price: '0',
    reason: 'rusak',
    condition_notes: '',
    deduct_from_batch: false,
    ...overrides,
  };
}

function getDefaultUnitForCategory(category: ReturnItemCategory): string {
  if (category === 'alat') return 'unit';
  if (category === 'barang') return 'pcs';
  return 'kg';
}

function normalizeWhatsAppPhone(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  return digits;
}

function draftFromBatch(candidate: ReturnCandidateBatch) {
  return createEmptyDraftItem({
    item_category: 'bahan',
    ingredient_id: candidate.ingredientId,
    inventory_batch_id: candidate.batchId,
    item_name: candidate.ingredientName,
    unit: candidate.unit,
    quantity: String(candidate.quantity),
    reason: candidate.suggestedReason,
    condition_notes: `Kedaluwarsa ${candidate.expiresAt} (${candidate.storageLocation})`,
    deduct_from_batch: true,
  });
}

type StockPreview = ReturnType<typeof previewReturnDeductions>;

function expectedBalances(changes: StockPreview) {
  return Object.fromEntries(changes.map(change => [change.id, change.before]));
}

const qty = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 });
function ReturnStockPreview({ changes, draft }: { changes: StockPreview; draft: boolean }) {
  if (!changes.length) return null;
  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
      <h4 className="font-semibold">Saldo batch saat retur diajukan</h4>
      {draft && <p className="text-xs text-slate-600">Menyimpan draf tidak mengurangi atau memesan stok.</p>}
      <ul className="divide-y divide-slate-200" aria-live="polite">
        {changes.map(change => (
          <li key={change.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>{change.name} {change.location && `· ${change.location} · #${change.id.slice(0, 6)}`}</span>
            {change.valid ? (
              <strong className="tabular-nums text-emerald-800">
                {qty.format(change.before)} → {qty.format(change.after)} {change.unit}
              </strong>
            ) : (
              <strong className="text-rose-700">{change.location
                ? `Periksa jumlah. Stok tersedia ${qty.format(change.before)} ${change.unit}.`
                : 'Batch sudah tidak tersedia.'}</strong>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SupplierReturnsTab({
  migrationMissing,
  suppliers,
  returns,
  returnSummary,
  ingredients,
  auditItems,
  referenceDate,
  onRefresh,
  initialSubTab = 'list',
  initialBatchId,
}: SupplierReturnsTabProps) {
  const [subTab, setSubTab] = useState<ReturnsSubTab>(initialSubTab);

  // Form Supplier
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supSubmitting, setSupSubmitting] = useState(false);

  const candidateBatches = useMemo(
    () => extractReturnCandidateBatches(auditItems),
    [auditItems],
  );

  // Form Retur
  const [retSupplierId, setRetSupplierId] = useState('');
  const [retDate, setRetDate] = useState(referenceDate);
  const [retResolution, setRetResolution] =
    useState<ReturnResolutionType>('penggantian_barang');
  const [retStatus, setRetStatus] = useState<'draft' | 'diajukan'>('diajukan');
  const [retNotes, setRetNotes] = useState('');
  const [draftItems, setDraftItems] = useState<ReturnDraftItem[]>(() => {
    const selected = candidateBatches.find(batch => batch.batchId === initialBatchId);
    return [selected ? draftFromBatch(selected) : createEmptyDraftItem()];
  });
  const remainingBatches = candidateBatches.filter(batch =>
    !draftItems.some(item => item.inventory_batch_id === batch.batchId),
  );
  const [retSubmitting, setRetSubmitting] = useState(false);
  const submission = useRef<string | null>(null);
  const [updating, setUpdating] = useState(false);
  const batchesById = useMemo(
    () => new Map(auditItems.flatMap(item => item.batches.map(batch => [batch.id, batch] as const))),
    [auditItems],
  );
  const changes = previewReturnDeductions(draftItems.filter(item => item.deduct_from_batch), batchesById);

  // Filter & Preview Modal
  const [filterStatus, setFilterStatus] = useState<
    SupplierReturnStatus | 'all'
  >('all');
  const [filterCategory, setFilterCategory] = useState<
    ReturnItemCategory | 'all'
  >('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewReturn, setPreviewReturn] =
    useState<SupplierReturnWithDetails | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (feedback?.type === 'error') feedbackRef.current?.scrollIntoView({ block: 'center' });
  }, [feedback]);

  useEffect(() => {
    if (!previewReturn) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewReturn(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewReturn]);

  const activeSupplierId =
    retSupplierId && suppliers.some((s) => s.id === retSupplierId)
      ? retSupplierId
      : (suppliers[0]?.id ?? '');

  const effectiveReturnDate = retDate || referenceDate;

  const batchesByIngredient = useMemo(() => {
    const map = new Map<string, InventoryAuditItem['batches']>();
    for (const item of auditItems) {
      map.set(item.ingredient.id, item.batches);
    }
    return map;
  }, [auditItems]);

  const draftEstimatedTotal = useMemo(() => {
    return draftItems.reduce((sum, item) => {
      const qty = Number(item.quantity) || 0;
      const price = Number(item.unit_price) || 0;
      return sum + qty * price;
    }, 0);
  }, [draftItems]);

  const filteredReturns = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return returns.filter((ret) => {
      if (filterStatus !== 'all' && ret.status !== filterStatus) return false;
      if (
        filterCategory !== 'all' &&
        !ret.items.some((item) => item.item_category === filterCategory)
      ) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        ret.return_number,
        ret.supplier?.name ?? '',
        ret.notes ?? '',
        ...ret.items.map((i) => i.item_name),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [returns, filterStatus, filterCategory, searchQuery]);

  async function handleCreateSupplier(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSupSubmitting(true);

    try {
      const res = await fetch('/api/suppliers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: supName,
          contact_name: supContact || null,
          phone: supPhone || null,
          email: supEmail || null,
          address: supAddress || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({
          type: 'error',
          message: json.error ?? 'Gagal menambahkan supplier.',
        });
        return;
      }

      setSupName('');
      setSupContact('');
      setSupPhone('');
      setSupEmail('');
      setSupAddress('');
      if (json.data?.id) {
        setRetSupplierId(json.data.id);
      }
      setFeedback({
        type: 'success',
        message: 'Master supplier berhasil ditambahkan.',
      });
      await onRefresh();
    } catch {
      setFeedback({
        type: 'error',
        message: 'Terjadi kesalahan jaringan saat menambah supplier.',
      });
    } finally {
      setSupSubmitting(false);
    }
  }

  async function handleDeleteSupplier(id: string) {
    if (
      !window.confirm(
        'Hapus pemasok ini? Pemasok yang masih dipakai di pengadaan atau retur tidak bisa dihapus.',
      )
    ) {
      return;
    }

    setFeedback(null);
    try {
      const res = await fetch(`/api/suppliers/${id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({
          type: 'error',
          message: json.error ?? 'Gagal menghapus supplier.',
        });
        return;
      }
      setFeedback({
        type: 'success',
        message: 'Supplier berhasil dihapus.',
      });
      await onRefresh();
    } catch {
      setFeedback({
        type: 'error',
        message: 'Terjadi kesalahan jaringan saat menghapus supplier.',
      });
    }
  }

  function updateDraftItem(
    localId: string,
    patch: Partial<ReturnDraftItem>,
  ) {
    setDraftItems((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, ...patch } : item,
      ),
    );
  }

  function handleAddCandidateBatch(candidate: ReturnCandidateBatch) {
    const alreadyAdded = draftItems.some(
      (item) => item.inventory_batch_id === candidate.batchId,
    );
    if (alreadyAdded) {
      setFeedback({
        type: 'error',
        message: `Batch ${candidate.ingredientName} (${candidate.expiresAt}) sudah ada di draf retur.`,
      });
      return;
    }

    const newItem = draftFromBatch(candidate);

    setDraftItems((prev) => {
      const hasOnlyBlankRow =
        prev.length === 1 && !prev[0].item_name.trim() && !prev[0].quantity;
      return hasOnlyBlankRow ? [newItem] : [...prev, newItem];
    });

    setSubTab('create');
    setFeedback({
      type: 'success',
      message: `${candidate.ingredientName} (${candidate.quantity} ${candidate.unit}) ditambahkan ke form retur.`,
    });
  }

  async function handleCreateReturn(e: React.FormEvent) {
    e.preventDefault();
    if (retSubmitting || changes.some(change => !change.valid)) return;
    if (!activeSupplierId) {
      setFeedback({
        type: 'error',
        message: 'Tambahkan dan pilih supplier terlebih dahulu.',
      });
      return;
    }

    setFeedback(null);
    setRetSubmitting(true);

    try {
      submission.current ??= crypto.randomUUID();
      const res = await fetch('/api/returns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          submission_id: submission.current,
          expected_balances: expectedBalances(changes),
          supplier_id: activeSupplierId,
          return_date: effectiveReturnDate,
          status: retStatus,
          resolution_type: retResolution,
          notes: retNotes || null,
          items: draftItems.map((item) => ({
            item_category: item.item_category,
            ingredient_id: item.ingredient_id || null,
            inventory_batch_id: item.inventory_batch_id || null,
            item_name: item.item_name,
            unit: item.unit,
            quantity: Number(item.quantity),
            unit_price: Number(item.unit_price) || 0,
            reason: item.reason,
            condition_notes: item.condition_notes || null,
            deduct_from_batch: Boolean(
              item.inventory_batch_id && item.deduct_from_batch,
            ),
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({
          type: 'error',
          message: json.error ?? 'Gagal menyimpan pengajuan retur.',
        });
        return;
      }

      submission.current = null;
      setRetNotes('');
      setFilterCategory('all');
      setFilterStatus('all');
      setSearchQuery('');
      setDraftItems([createEmptyDraftItem()]);
      setSubTab('list');
      setFeedback({
        type: 'success',
        message: retStatus === 'draft'
          ? `Draf ${json.data.return_number} disimpan. Stok belum berubah.`
          : `Retur ${json.data.return_number} dicatat. Salin pesan untuk menghubungi pemasok.`,
      });
      await onRefresh();
    } catch {
      setFeedback({
        type: 'error',
        message: 'Terjadi kesalahan jaringan saat membuat pengajuan retur.',
      });
    } finally {
      setRetSubmitting(false);
    }
  }

  async function handleUpdateStatus(
    ret: SupplierReturnWithDetails,
    nextStatus: SupplierReturnStatus,
    pending: StockPreview,
  ) {
    if (updating) return;
    const deduct = nextStatus === 'diajukan' && pending.length > 0;
    if (deduct && !window.confirm(`Ajukan ${ret.return_number} dan kurangi stok sesuai pratinjau?`)) return;
    setFeedback(null);
    setUpdating(true);
    try {
      const res = await fetch(`/api/returns/${ret.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: nextStatus, expected_status: ret.status,
          expected_balances: nextStatus === 'diajukan' ? expectedBalances(pending) : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error ?? 'Gagal memperbarui status retur.');
      setFeedback({
        type: 'success',
        message: `Status ${ret.return_number} diperbarui menjadi “${RETURN_STATUS_LABELS[nextStatus]}”.`,
      });
      await onRefresh();
    } catch (error) {
      setFeedback({ type: 'error', message: error instanceof Error ? error.message : 'Gagal memperbarui status retur.' });
    } finally {
      setUpdating(false);
    }
  }

  async function handleDeleteReturn(returnId: string) {
    if (!window.confirm('Hapus dokumen retur ini secara permanen?')) {
      return;
    }

    setFeedback(null);
    try {
      const res = await fetch(`/api/returns/${returnId}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({
          type: 'error',
          message: json.error ?? 'Gagal menghapus dokumen retur.',
        });
        return;
      }
      await onRefresh();
    } catch {
      setFeedback({
        type: 'error',
        message: 'Terjadi kesalahan jaringan saat menghapus dokumen retur.',
      });
    }
  }

  async function handleCopyMessage(ret: SupplierReturnWithDetails) {
    const message = buildSupplierReturnMessage(ret);
    try {
      await navigator.clipboard.writeText(message);
      setCopiedId(ret.id);
      setTimeout(() => setCopiedId(null), 2500);
    } catch {
      setPreviewReturn(ret);
    }
  }

  return (
    <div className="space-y-6">
      {migrationMissing && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 print:hidden">
          <h2 className="font-semibold">
            Migrasi Database Fitur Retur Belum Dijalankan
          </h2>
          <p className="mt-1 text-xs text-amber-800">
            Jalankan migrasi hingga <code>011_retur_stok.sql</code> di Supabase SQL Editor,
            lalu muat ulang data.
          </p>
        </div>
      )}

      <div role="group" aria-label="Retur dan pemasok" className="flex flex-wrap items-center gap-2 print:hidden">
        {([
          ['list', 'Daftar retur'],
          ['suppliers', 'Pemasok'],
          ['create', 'Ajukan retur'],
        ] as const).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={subTab === key}
            onClick={() => setSubTab(key)}
            className="toolbar-button grow px-2 text-xs max-[355px]:px-1 aria-pressed:border-emerald-700 aria-pressed:bg-emerald-700 aria-pressed:text-white sm:grow-0 sm:px-4 sm:text-sm">
            {label}
          </button>
        ))}
      </div>

      {subTab === 'list' && returns.length > 0 && (
        <dl className="panel grid grid-cols-2 gap-4 p-5 tabular-nums sm:grid-cols-4 print:hidden">
          {[
            ['Pemasok', suppliers.length],
            ['Retur diproses', returnSummary.activeReturnsCount],
            ['Retur selesai', returnSummary.completedReturnsCount],
            ['Estimasi klaim', formatRupiah(returnSummary.totalEstimatedClaimValue)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-slate-500">{label}</dt>
              <dd className="mt-1 text-xl font-semibold">{value}</dd>
            </div>
          ))}
          <div className="col-span-full flex flex-wrap gap-2 text-xs text-slate-600">
            <dt>Jumlah item</dt>
            <dd>{returnSummary.categoryCounts.bahan} bahan · {returnSummary.categoryCounts.barang} barang · {returnSummary.categoryCounts.alat} alat</dd>
          </div>
        </dl>
      )}

      {subTab === 'create' && suppliers.length === 0 && !migrationMissing && (
        <div className="panel flex flex-wrap items-center justify-between gap-3 p-5">
          <p>Tambahkan pemasok tujuan sebelum membuat retur.</p>
          <button type="button" className="primary-button" onClick={() => setSubTab('suppliers')}>Tambah pemasok</button>
        </div>
      )}

      {feedback && (
        <div
          ref={feedbackRef}
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-sm print:hidden ${
            feedback.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Tutup notifikasi"
            className="rounded-lg p-1 opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Compact Candidate Callout on List View */}
      {subTab === 'list' && candidateBatches.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3.5 print:hidden">
          <div className="flex items-center gap-2.5">
            <AlertCircle
              className="h-5 w-5 shrink-0 text-amber-600"
              aria-hidden="true"
            />
            <p className="text-xs font-medium text-amber-950">
              <strong className="tabular-nums">
                {candidateBatches.length} batch bahan
              </strong>{' '}
              kedaluwarsa atau mendekati kedaluwarsa. Periksa sebelum mengajukan retur.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSubTab('create')}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 text-xs font-semibold text-white transition-[background-color] duration-150 hover:bg-amber-700"
          >
            Periksa batch
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {subTab === 'create' && suppliers.length > 0 && remainingBatches.length > 0 && (
        <details className="rounded-xl border border-amber-200 bg-amber-50 p-4"
          open={!initialBatchId}>
          <summary className="min-h-10 content-center text-sm font-semibold text-amber-950">
            {remainingBatches.length} batch bisa ditambahkan ke retur
          </summary>
          <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {remainingBatches.map((candidate) => (
              <div
                key={candidate.batchId}
                className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-white p-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">
                    {candidate.ingredientName}
                  </p>
                  <p className="text-slate-600">
                    {candidate.quantity} {candidate.unit} •{' '}
                    {candidate.storageLocation}
                  </p>
                  <p
                    className={`mt-0.5 font-medium ${
                      candidate.batchStatus === 'expired'
                        ? 'text-rose-600'
                        : 'text-amber-700'
                    }`}
                  >
                    {candidate.batchStatus === 'expired'
                      ? `Kedaluwarsa (${candidate.expiresAt})`
                      : `Hampir basi (${candidate.expiresAt})`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleAddCandidateBatch(candidate)}
                  className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-amber-700"
                >
                  + Retur
                </button>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Tab Master Supplier */}
      {subTab === 'suppliers' && (
        <div className="animate-panel-enter grid grid-cols-1 gap-5 lg:grid-cols-12">
          <form
            onSubmit={handleCreateSupplier}
            className="lg:col-span-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4"
          >
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Tambah pemasok
              </h2>
              <p className="text-xs text-slate-500">
                Kontak ini juga tersedia di Pengadaan.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="field-supName" className="mb-1 block text-xs font-medium text-slate-700">
                  Nama pemasok *
                </label>
                <input id="field-supName"
                  type="text"
                  required
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  placeholder="Contoh: PT Segar Makmur / Toko Alat Dapur Jaya"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="field-supContact" className="mb-1 block text-xs font-medium text-slate-700">
                  Nama PIC / Sales
                </label>
                <input id="field-supContact"
                  type="text"
                  value={supContact}
                  onChange={(e) => setSupContact(e.target.value)}
                  placeholder="Contoh: Pak Budi"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="field-supPhone" className="mb-1 block text-xs font-medium text-slate-700">
                  No. Telepon / WhatsApp
                </label>
                <input id="field-supPhone"
                  type="text"
                  value={supPhone}
                  onChange={(e) => setSupPhone(e.target.value)}
                  placeholder="0812xxxxxxxx"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="field-supEmail" className="mb-1 block text-xs font-medium text-slate-700">
                  Email (Opsional)
                </label>
                <input id="field-supEmail"
                  type="email"
                  value={supEmail}
                  onChange={(e) => setSupEmail(e.target.value)}
                  placeholder="retur@supplier.co.id"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="field-supAddress" className="mb-1 block text-xs font-medium text-slate-700">
                  Alamat Gudang / Toko Supplier (Opsional)
                </label>
                <input id="field-supAddress"
                  type="text"
                  value={supAddress}
                  onChange={(e) => setSupAddress(e.target.value)}
                  placeholder="Jl. Raya Pasar Induk No. 12"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={migrationMissing || supSubmitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {supSubmitting ? 'Menyimpan...' : 'Simpan pemasok'}
            </button>
          </form>

          {/* Daftar Supplier */}
          <div className="lg:col-span-7 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Pemasok terdaftar ({suppliers.length})
            </h3>
            {suppliers.length === 0 ? (
              <p className="text-xs text-slate-500">
                Belum ada pemasok terdaftar.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
                {suppliers.map((sup) => (
                  <li
                    key={sup.id}
                    className="flex items-start justify-between gap-2 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">{sup.name}</p>
                      <p className="text-slate-500">
                        {[sup.contact_name, sup.phone, sup.email]
                          .filter(Boolean)
                          .join(' • ') || 'Tanpa kontak'}
                      </p>
                      {sup.address && (
                        <p className="text-xs text-slate-400">
                          {sup.address}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteSupplier(sup.id)}
                      title="Hapus supplier"
                      className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Tab Ajukan Retur */}
      {subTab === 'create' && suppliers.length > 0 && (
        <form
          onSubmit={handleCreateReturn}
          className="animate-panel-enter rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Ajukan retur ke pemasok
              </h2>
              <p className="text-xs text-slate-500">
                {draftItems.some(item => item.inventory_batch_id)
                  ? 'Periksa pemasok, jumlah, dan pilihan pengurangan stok sebelum menyimpan.'
                  : 'Tambahkan bahan, barang, atau alat yang akan dikembalikan.'}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 px-3.5 py-2 text-right ring-1 ring-inset ring-slate-200/70">
              <p className="text-xs text-slate-500">Estimasi Klaim</p>
              <p className="tabular-nums text-sm font-bold text-slate-900">
                {formatRupiah(draftEstimatedTotal)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="field-activeSupplierId" className="mb-1 block text-xs font-medium text-slate-700">
                Pemasok tujuan *
              </label>
              <select id="field-activeSupplierId"
                value={activeSupplierId}
                onChange={(e) => setRetSupplierId(e.target.value)}
                disabled={suppliers.length === 0}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
              >
                {suppliers.length === 0 ? (
                  <option value="">Tambahkan supplier dahulu</option>
                ) : (
                  suppliers.map((sup) => (
                    <option key={sup.id} value={sup.id}>
                      {sup.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label htmlFor="field-effectiveReturnDate" className="mb-1 block text-xs font-medium text-slate-700">
                Tanggal Retur *
              </label>
              <input id="field-effectiveReturnDate"
                type="date"
                required
                value={effectiveReturnDate}
                onChange={(e) => setRetDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="field-retResolution" className="mb-1 block text-xs font-medium text-slate-700">
                Resolusi yang Diharapkan
              </label>
              <select id="field-retResolution"
                value={retResolution}
                onChange={(e) =>
                  setRetResolution(e.target.value as ReturnResolutionType)
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              >
                {(
                  Object.keys(RETURN_RESOLUTION_LABELS) as ReturnResolutionType[]
                ).map((key) => (
                  <option key={key} value={key}>
                    {RETURN_RESOLUTION_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="field-retStatus" className="mb-1 block text-xs font-medium text-slate-700">
                Status Awal Dokumen
              </label>
              <select id="field-retStatus"
                value={retStatus}
                onChange={(e) =>
                  setRetStatus(e.target.value as 'draft' | 'diajukan')
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              >
                <option value="diajukan">Catat sebagai diajukan</option>
                <option value="draft">Simpan sebagai draf</option>
              </select>
            </div>
          </div>

          {/* Daftar Item Retur */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Item yang Diretur ({draftItems.length})
              </h3>
              <button
                type="button"
                onClick={() =>
                  setDraftItems((prev) => [...prev, createEmptyDraftItem()])
                }
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Baris Item
              </button>
            </div>

            <div className="space-y-3">
              {draftItems.map((item, idx) => {
                const matchingBatches = item.ingredient_id
                  ? (batchesByIngredient.get(item.ingredient_id) ?? [])
                  : [];

                return (
                  <div
                    key={item.localId}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700">
                        Item #{idx + 1}
                      </span>
                      {draftItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraftItems((prev) =>
                              prev.filter((r) => r.localId !== item.localId),
                            )
                          }
                          className="text-xs text-rose-600 hover:underline"
                        >
                          Hapus baris
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                      {/* Kategori */}
                      <div className="sm:col-span-4">
                        <label htmlFor={`ret-${item.localId}-item_category`} className="mb-1 block text-xs font-medium text-slate-600">
                          Kategori *
                        </label>
                        <select id={`ret-${item.localId}-item_category`}
                          value={item.item_category}
                          onChange={(e) => {
                            const nextCat = e.target.value as ReturnItemCategory;
                            const isDefaultUnit =
                              item.unit ===
                              getDefaultUnitForCategory(item.item_category);
                            updateDraftItem(item.localId, {
                              item_category: nextCat,
                              ingredient_id:
                                nextCat === 'bahan' ? item.ingredient_id : '',
                              inventory_batch_id:
                                nextCat === 'bahan'
                                  ? item.inventory_batch_id
                                  : '',
                              deduct_from_batch:
                                nextCat === 'bahan'
                                  ? item.deduct_from_batch
                                  : false,
                              unit:
                                item.ingredient_id || isDefaultUnit || !item.unit
                                  ? getDefaultUnitForCategory(nextCat)
                                  : item.unit,
                            });
                          }}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                        >
                          <option value="bahan">Bahan Baku</option>
                          <option value="barang">Barang / Kemasan</option>
                          <option value="alat">Alat / Peralatan</option>
                        </select>
                      </div>

                      {/* Pilih Master Bahan jika kategori bahan */}
                      {item.item_category === 'bahan' && (
                        <div className="sm:col-span-8">
                          <label htmlFor={`ret-${item.localId}-ingredient_id`} className="mb-1 block text-xs font-medium text-slate-600">
                            Ambil dari Master Bahan (Opsional)
                          </label>
                          <select id={`ret-${item.localId}-ingredient_id`}
                            value={item.ingredient_id}
                            onChange={(e) => {
                              const ingId = e.target.value;
                              const selectedIng = ingredients.find(
                                (ing) => ing.id === ingId,
                              );
                              updateDraftItem(item.localId, {
                                ingredient_id: ingId,
                                inventory_batch_id: '',
                                deduct_from_batch: false,
                                item_name: selectedIng
                                  ? selectedIng.name
                                  : item.item_name,
                                unit: selectedIng
                                  ? selectedIng.unit
                                  : item.unit,
                              });
                            }}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                          >
                            <option value="">
                              -- Ketik manual atau pilih bahan --
                            </option>
                            {ingredients.map((ing) => (
                              <option key={ing.id} value={ing.id}>
                                {ing.name} ({ing.unit})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {/* Nama Item */}
                      <div
                        className={
                          item.item_category === 'bahan'
                            ? 'sm:col-span-6'
                            : 'sm:col-span-8'
                        }
                      >
                        <label htmlFor={`ret-${item.localId}-item_name`} className="mb-1 block text-xs font-medium text-slate-600">
                          Nama {RETURN_CATEGORY_LABELS[item.item_category]} *
                        </label>
                        <input id={`ret-${item.localId}-item_name`}
                          type="text"
                          required
                          value={item.item_name}
                          onChange={(e) =>
                            updateDraftItem(item.localId, {
                              item_name: e.target.value,
                            })
                          }
                          placeholder={
                            item.item_category === 'alat'
                              ? 'Contoh: Timbangan Digital / Blender'
                              : item.item_category === 'barang'
                                ? 'Contoh: Cup Plastik 16oz / Kardus'
                                : 'Contoh: Dada Ayam Fillet'
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                        />
                      </div>

                      {/* Jumlah & Satuan */}
                      <div className="sm:col-span-3">
                        <label htmlFor={`ret-${item.localId}-quantity`} className="mb-1 block text-xs font-medium text-slate-600">
                          Jumlah *
                        </label>
                        <input id={`ret-${item.localId}-quantity`}
                          type="number"
                          min="0.001"
                          step="0.001"
                          required
                          value={item.quantity}
                          onChange={(e) =>
                            updateDraftItem(item.localId, {
                              quantity: e.target.value,
                            })
                          }
                          placeholder="0"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label htmlFor={`ret-${item.localId}-unit`} className="mb-1 block text-xs font-medium text-slate-600">
                          Satuan *
                        </label>
                        <input id={`ret-${item.localId}-unit`}
                          type="text"
                          required
                          readOnly={!!item.inventory_batch_id}
                          value={item.unit}
                          onChange={(e) =>
                            updateDraftItem(item.localId, {
                              unit: e.target.value,
                            })
                          }
                          placeholder="kg / pcs / unit"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                        />
                      </div>

                      {/* Alasan Retur */}
                      <div className="sm:col-span-6">
                        <label htmlFor={`ret-${item.localId}-reason`} className="mb-1 block text-xs font-medium text-slate-600">
                          Alasan Retur *
                        </label>
                        <select id={`ret-${item.localId}-reason`}
                          value={item.reason}
                          onChange={(e) =>
                            updateDraftItem(item.localId, {
                              reason: e.target.value as ReturnReason,
                            })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                        >
                          {(Object.keys(RETURN_REASON_LABELS) as ReturnReason[]).map(
                            (reasonKey) => (
                              <option key={reasonKey} value={reasonKey}>
                                {RETURN_REASON_LABELS[reasonKey]}
                              </option>
                            ),
                          )}
                        </select>
                      </div>

                      {/* Estimasi Harga Satuan */}
                      <div className="sm:col-span-6">
                        <label htmlFor={`ret-${item.localId}-unit_price`} className="mb-1 block text-xs font-medium text-slate-600">
                          Estimasi Harga Satuan (Rp)
                        </label>
                        <input id={`ret-${item.localId}-unit_price`}
                          type="number"
                          min="0"
                          step="0.01"
                          value={item.unit_price}
                          onChange={(e) =>
                            updateDraftItem(item.localId, {
                              unit_price: e.target.value,
                            })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                        />
                      </div>

                      {/* Tautkan Batch Gudang jika ada */}
                      {item.item_category === 'bahan' &&
                        (matchingBatches.length > 0 || item.inventory_batch_id) && (
                          <div className="sm:col-span-12 rounded-md border border-slate-200 bg-white p-2.5 space-y-2">
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:items-center">
                              <div>
                                <label htmlFor={`ret-${item.localId}-inventory_batch_id`} className="mb-1 block text-xs font-medium text-slate-600">
                                  Tautkan Batch Gudang (Opsional)
                                </label>
                                <select id={`ret-${item.localId}-inventory_batch_id`}
                                  value={item.inventory_batch_id}
                                  onChange={(e) => {
                                    const bId = e.target.value;
                                    const selectedBatch = matchingBatches.find(
                                      (b) => b.id === bId,
                                    );
                                    updateDraftItem(item.localId, {
                                      inventory_batch_id: bId,
                                      unit: ingredients.find(ing => ing.id === item.ingredient_id)?.unit ?? item.unit,
                                      deduct_from_batch: Boolean(bId),
                                      quantity:
                                        selectedBatch && !item.quantity
                                          ? String(selectedBatch.quantity)
                                          : item.quantity,
                                    });
                                  }}
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                                >
                                  <option value="">
                                    -- Tidak terikat batch tertentu --
                                  </option>
                                  {item.inventory_batch_id && !matchingBatches.some(b => b.id === item.inventory_batch_id) &&
                                    <option disabled value={item.inventory_batch_id}>Batch sudah tidak tersedia</option>}
                                  {matchingBatches.map((b) => (
                                    <option key={b.id} value={b.id}>
                                      {b.quantity} {item.unit} • Exp{' '}
                                      {b.expires_at} ({b.storage_location})
                                    </option>
                                  ))}
                                </select>
                              </div>

                              {item.inventory_batch_id && (
                                <label className="flex items-center gap-2 pt-3 text-xs text-slate-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={item.deduct_from_batch}
                                    onChange={(e) =>
                                      updateDraftItem(item.localId, {
                                        deduct_from_batch: e.target.checked,
                                      })
                                    }
                                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                                  />
                                  Kurangi stok saat retur diajukan
                                </label>
                              )}
                            </div>
                          </div>
                        )}

                      {/* Catatan Kondisi */}
                      <div className="sm:col-span-12">
                        <label htmlFor={`ret-${item.localId}-condition_notes`} className="mb-1 block text-xs font-medium text-slate-600">
                          Catatan Kondisi / Nomor Seri / Bukti Kerusakan
                        </label>
                        <input id={`ret-${item.localId}-condition_notes`}
                          type="text"
                          value={item.condition_notes}
                          onChange={(e) =>
                            updateDraftItem(item.localId, {
                              condition_notes: e.target.value,
                            })
                          }
                          placeholder="Contoh: Kemasan bocor saat diterima / tombol power tidak menyala"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="field-retNotes" className="mb-1 block text-xs font-medium text-slate-700">
              Catatan Umum Retur (Opsional)
            </label>
            <input id="field-retNotes"
              type="text"
              value={retNotes}
              onChange={(e) => setRetNotes(e.target.value)}
              placeholder="Contoh: Mohon dijemput kurir supplier sebelum pukul 14.00"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <ReturnStockPreview changes={changes} draft={retStatus === 'draft'} />
          <p className="text-xs text-slate-600">Pesan ke pemasok perlu dikirim sendiri setelah menyimpan retur.</p>
          <button
            type="submit"
            disabled={
              changes.some(change => !change.valid) ||
              migrationMissing ||
              retSubmitting ||
              suppliers.length === 0
            }
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            {retSubmitting ? 'Menyimpan…' : retStatus === 'draft' ? 'Simpan draf retur'
              : changes.length ? 'Catat retur dan kurangi stok' : 'Catat pengajuan retur'}
          </button>
        </form>
      )}

      {/* Tab Daftar & Pelacakan Dokumen Retur */}
      {subTab === 'list' && (
      <div
        className={`animate-panel-enter rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
          previewReturn ? 'print:hidden' : ''
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Riwayat retur
            </h2>
            <p className="text-xs text-slate-500">
              Kelola status retur, salin pesan koordinasi WhatsApp/Email, dan
              cetak nota retur.
            </p>
          </div>

          <div className="grid w-full grid-cols-1 items-center gap-2 sm:grid-cols-[1fr_auto_auto]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-3.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                aria-label="Cari dokumen retur berdasarkan nomor, supplier, atau item"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nomor atau pemasok"
                className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter kategori retur"
              value={filterCategory}
              onChange={(e) =>
                setFilterCategory(e.target.value as ReturnItemCategory | 'all')
              }
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
            >
              <option value="all">Semua Kategori</option>
              <option value="bahan">Bahan Baku</option>
              <option value="barang">Barang / Kemasan</option>
              <option value="alat">Alat / Peralatan</option>
            </select>

            <select
              aria-label="Filter status retur"
              value={filterStatus}
              onChange={(e) =>
                setFilterStatus(
                  e.target.value as SupplierReturnStatus | 'all',
                )
              }
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
            >
              <option value="all">Semua Status</option>
              {(Object.keys(RETURN_STATUS_LABELS) as SupplierReturnStatus[]).map(
                (st) => (
                  <option key={st} value={st}>
                    {RETURN_STATUS_LABELS[st]}
                  </option>
                ),
              )}
            </select>
          </div>
        </div>

        {filteredReturns.length === 0 ? (
          <div className="p-10 text-center">
            <Wrench className="mx-auto h-10 w-10 text-slate-300" />
            <h3 className="mt-3 text-sm font-medium text-slate-900">
              {returns.length ? 'Tidak ada retur yang cocok' : 'Belum ada dokumen retur'}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {returns.length ? 'Ubah filter atau kata kunci pencarian.' : 'Pilih “Ajukan retur” untuk membuat dokumen pertama.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filteredReturns.map((ret) => {
              const badge = STATUS_BADGE[ret.status];
              const nextStatuses = getNextReturnStatuses(ret.status);
              const waPhone = normalizeWhatsAppPhone(ret.supplier?.phone);
              const deducted = ret.items.some(item => item.deducted_from_batch);
              const pending = ret.status === 'draft' ? previewReturnDeductions(
                ret.items.filter(item => item.deduct_on_submit && !item.deducted_from_batch), batchesById,
              ) : [];

              return (
                <div key={ret.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-slate-900">
                          {ret.return_number}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                          {RETURN_RESOLUTION_LABELS[ret.resolution_type]}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        Supplier:{' '}
                        <strong className="text-slate-700">
                          {ret.supplier?.name ?? 'Tidak diketahui'}
                        </strong>
                        {ret.supplier?.phone ? ` (${ret.supplier.phone})` : ''} •
                        Tanggal: {ret.return_date}
                      </p>
                      {ret.notes && (
                        <p className="mt-1 text-xs text-slate-600">
                          Catatan: {ret.notes}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {ret.totalEstimatedValue > 0 && (
                        <div className="mr-2 text-right">
                          <p className="text-xs text-slate-500">
                            Estimasi Klaim
                          </p>
                          <p className="text-sm font-semibold text-slate-900">
                            {formatRupiah(ret.totalEstimatedValue)}
                          </p>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleCopyMessage(ret)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {copiedId === ret.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            Tersalin
                          </>
                        ) : (
                          <>
                            <ClipboardCopy className="h-3.5 w-3.5" />
                            Salin Pesan
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setPreviewReturn(ret)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Nota &amp; Draf
                      </button>

                      {waPhone && (
                        <a
                          href={`https://wa.me/${waPhone}?text=${encodeURIComponent(
                            buildSupplierReturnMessage(ret),
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                        >
                          <MessageSquareText className="h-3.5 w-3.5" />
                          Kirim WA
                        </a>
                      )}

                      {ret.status === 'draft' && !deducted && <button
                        type="button"
                        onClick={() => handleDeleteReturn(ret.id)}
                        disabled={updating}
                        aria-label={`Hapus draf ${ret.return_number}`}
                        title="Hapus draf retur"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>}
                    </div>
                  </div>

                  {/* Tabel Item Retur */}
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="responsive-table w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-medium">Kategori</th>
                          <th className="px-3 py-2 font-medium">Nama Item</th>
                          <th className="px-3 py-2 font-medium">Jumlah</th>
                          <th className="px-3 py-2 font-medium">Alasan</th>
                          <th className="px-3 py-2 font-medium">
                            Kondisi / Catatan
                          </th>
                          <th className="px-3 py-2 text-right font-medium">
                            Subtotal
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {ret.items.map((item) => (
                          <tr key={item.id}>
                            <td data-label="Kategori" className="px-3 py-2">
                              <span
                                className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${CATEGORY_BADGE[item.item_category]}`}
                              >
                                {RETURN_CATEGORY_LABELS[item.item_category]}
                              </span>
                            </td>
                            <td data-label="Nama item" className="px-3 py-2 font-medium text-slate-900">
                              {item.item_name}
                              {item.deducted_from_batch && (
                                <span className="ml-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-xs font-normal text-emerald-700">
                                  Stok gudang dikurangi
                                </span>
                              )}
                            </td>
                            <td data-label="Jumlah" className="px-3 py-2 text-slate-700">
                              {qty.format(item.quantity)} {item.unit}
                            </td>
                            <td data-label="Alasan" className="px-3 py-2 text-slate-600">
                              {RETURN_REASON_LABELS[item.reason]}
                            </td>
                            <td data-label="Catatan" className="px-3 py-2 text-slate-500">
                              {item.condition_notes || '—'}
                            </td>
                            <td data-label="Subtotal" className="px-3 py-2 text-right font-medium text-slate-900">
                              {item.unit_price > 0
                                ? formatRupiah(item.quantity * item.unit_price)
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Status Workflow Action Bar */}
                  <ReturnStockPreview changes={pending} draft={false} />
                  {deducted && (ret.status === 'ditolak' || ret.status === 'draft') && (
                    <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
                      Stok sudah dikurangi. Perubahan status tidak mengembalikan atau memotong stok lagi.
                      Bila barang kembali, periksa fisiknya dan catat di Stok gudang.
                    </p>
                  )}
                  {nextStatuses.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-xs font-medium text-slate-500">
                        Tindak lanjut status:
                      </span>
                      {nextStatuses.map((nextSt) => (
                        <button
                          key={nextSt}
                          type="button"
                          onClick={() => handleUpdateStatus(ret, nextSt, pending)}
                          disabled={updating || (nextSt === 'diajukan' && pending.some(change => !change.valid))}
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition disabled:opacity-50 ${
                            nextSt === 'ditolak'
                              ? 'bg-rose-50 text-rose-700 ring-rose-200 hover:bg-rose-100'
                              : nextSt === 'selesai'
                                ? 'bg-emerald-50 text-emerald-700 ring-emerald-200 hover:bg-emerald-100'
                                : 'bg-slate-50 text-slate-700 ring-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <ArrowRight className="h-3 w-3" />
                          {nextSt === 'diajukan' && pending.length ? 'Ajukan dan kurangi stok' : RETURN_STATUS_LABELS[nextSt]}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      {/* Modal Preview Nota Retur & Draf Pesan */}
      {previewReturn && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="return-receipt-title"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4 print:static print:bg-white print:p-0"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl space-y-5 print:max-h-none print:overflow-visible print:rounded-none print:p-0 print:shadow-none">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4 print:hidden">
              <div>
                <h3
                  id="return-receipt-title"
                  className="text-base font-bold text-slate-900"
                >
                  Nota Retur &amp; Draf Komunikasi Supplier
                </h3>
                <p className="text-xs text-slate-500">
                  {previewReturn.return_number} •{' '}
                  {previewReturn.supplier?.name ?? 'Supplier'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup modal nota retur"
                onClick={() => setPreviewReturn(null)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Nota Ringkas */}
            <div className="rounded-xl border border-slate-200 p-4 space-y-3 print:border-none">
              <div className="flex flex-wrap justify-between gap-2 text-xs">
                <div>
                  <p className="font-semibold text-slate-900">
                    FRESHFLOW AI — BERITA ACARA RETUR
                  </p>
                  <p className="text-slate-500">
                    No. Dokumen: {previewReturn.return_number}
                  </p>
                  <p className="text-slate-500">
                    Tanggal: {previewReturn.return_date}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-semibold text-slate-900">
                    Kepada: {previewReturn.supplier?.name ?? '-'}
                  </p>
                  {previewReturn.supplier?.contact_name && (
                    <p className="text-slate-500">
                      UP: {previewReturn.supplier.contact_name}
                    </p>
                  )}
                  {previewReturn.supplier?.phone && (
                    <p className="text-slate-500">
                      Telp: {previewReturn.supplier.phone}
                    </p>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="responsive-table w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-medium">Kategori</th>
                      <th className="px-3 py-2 font-medium">Item</th>
                      <th className="px-3 py-2 font-medium">Qty</th>
                      <th className="px-3 py-2 font-medium">Alasan</th>
                      <th className="px-3 py-2 text-right font-medium">Nilai</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewReturn.items.map((item) => (
                      <tr key={item.id}>
                        <td data-label="Kategori" className="px-3 py-2">
                          {RETURN_CATEGORY_LABELS[item.item_category]}
                        </td>
                        <td data-label="Item" className="px-3 py-2 font-medium">
                          {item.item_name}
                          {item.condition_notes
                            ? ` (${item.condition_notes})`
                            : ''}
                        </td>
                        <td data-label="Jumlah" className="px-3 py-2">
                          {item.quantity} {item.unit}
                        </td>
                        <td data-label="Alasan" className="px-3 py-2">
                          {RETURN_REASON_LABELS[item.reason]}
                        </td>
                        <td data-label="Nilai" className="px-3 py-2 text-right">
                          {item.unit_price > 0
                            ? formatRupiah(item.quantity * item.unit_price)
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between text-xs text-slate-600">
                <span>
                  Resolusi:{' '}
                  <strong>
                    {RETURN_RESOLUTION_LABELS[previewReturn.resolution_type]}
                  </strong>
                </span>
                {previewReturn.totalEstimatedValue > 0 && (
                  <span>
                    Total Klaim:{' '}
                    <strong className="text-slate-900">
                      {formatRupiah(previewReturn.totalEstimatedValue)}
                    </strong>
                  </span>
                )}
              </div>
            </div>

            {/* Draf Pesan Siap Kirim */}
            <div className="space-y-2 print:hidden">
              <div className="flex items-center justify-between">
                <label htmlFor="return-message" className="text-xs font-semibold text-slate-700">
                  Draf Pesan WhatsApp / Email ke Supplier
                </label>
                <button
                  type="button"
                  onClick={() => void handleCopyMessage(previewReturn)}
                  className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
                >
                  {copiedId === previewReturn.id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      Tersalin
                    </>
                  ) : (
                    <>
                      <ClipboardCopy className="h-3.5 w-3.5" />
                      Salin Teks
                    </>
                  )}
                </button>
              </div>
              <textarea id="return-message"
                readOnly
                rows={9}
                value={buildSupplierReturnMessage(previewReturn)}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 p-3 font-mono text-xs text-slate-800 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4 print:hidden">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" />
                Cetak Nota
              </button>
              <button
                type="button"
                onClick={() => setPreviewReturn(null)}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
