'use client';

import {
  AlertTriangle, ArrowRight, Bell, BookOpen, CheckCircle2, ChevronRight,
  Clock, Inbox, PackagePlus, RotateCcw, ShoppingBasket, TrendingUp, Truck,
  type LucideIcon,
} from 'lucide-react';
import type {
  InventoryAuditItem, InventoryAuditSummary, MenuWithRecipe, Supplier, SupplierReturnSummary,
} from '@/lib/domain/types';
import type { WorkspaceTabKey } from './WorkspaceSidebar';
import { matchesAuditFilter, type AuditStatusFilter } from '@/lib/domain/audit-filters';

export interface OverviewSafetyDigest {
  spikeAlertCount: number;
  onlineSuppliersCount: number;
  excludedAnomalyCount: number;
  dueReminderCount: number;
  pendingPoCount: number;
}

export interface OverviewNavigateTarget {
  tab: WorkspaceTabKey;
  auditFilter?: AuditStatusFilter;
  auditForm?: 'ingredient' | 'batch';
  createRecipe?: boolean;
  forecastPlan?: { date: string; portions: Record<string, string> };
  safetySection?: 'price' | 'fallback' | 'anomaly' | 'reminders' | 'orders';
  purchasePlan?: { date: string; items: { ingredientId: string; quantity: number }[] };
  batchId?: string;
  returnsSubTab?: 'list' | 'create' | 'suppliers';
}

interface OverviewDashboardProps {
  unavailable: string[];
  auditItems: InventoryAuditItem[];
  auditSummary: InventoryAuditSummary;
  menus: MenuWithRecipe[];
  suppliers: Supplier[];
  returnSummary: SupplierReturnSummary;
  safetyDigest: OverviewSafetyDigest;
  openChatCount: number;
  onNavigate: (target: OverviewNavigateTarget) => void;
}


interface Action {
  label: string;
  icon: LucideIcon;
  target: OverviewNavigateTarget;
  detail?: string;
  tone?: 'warning' | 'danger';
}

function ActionList({ actions, onNavigate }: {
  actions: Action[];
  onNavigate: OverviewDashboardProps['onNavigate'];
}) {
  return (
    <ul className="divide-y divide-slate-100">
      {actions.map(({ label, detail, icon: Icon, tone, target }) => (
        <li key={label}>
          <button type="button" onClick={() => onNavigate(target)}
            className="group flex w-full items-center gap-3 px-4 py-4 text-left transition-colors hover:bg-slate-50 sm:gap-4 sm:px-6">
            <span className={`grid shrink-0 place-items-center rounded-xl ${
              !detail ? 'text-emerald-700' : tone === 'danger' ? 'size-11 bg-rose-50 text-rose-700' :
              tone === 'warning' ? 'size-11 bg-amber-50 text-amber-700' : 'size-11 bg-emerald-50 text-emerald-700'
            }`}>
              <Icon size={21} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold group-hover:text-emerald-700">{label}</span>
              {detail && <span className="mt-1 block text-sm text-slate-500">{detail}</span>}
            </span>
            <ChevronRight size={18} className="text-slate-400 group-hover:text-emerald-700" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function preview(items: InventoryAuditItem[]) {
  const names = items.slice(0, 2).map(item => item.ingredient.name).join(', ');
  return items.length > 2 ? `${names}, dan ${items.length - 2} lainnya` : names;
}

export function OverviewDashboard({
  auditItems, auditSummary, menus, suppliers, returnSummary, safetyDigest,
  openChatCount, unavailable, onNavigate,
}: OverviewDashboardProps) {
  const { totalIngredients, usableBatchesCount, criticalIngredientsCount,
    expiredBatchesCount, expiringSoonBatchesCount } = auditSummary;
  const { spikeAlertCount, dueReminderCount, pendingPoCount } = safetyDigest;
  const { activeReturnsCount } = returnSummary;
  const empty = !totalIngredients;
  const firstAction: OverviewNavigateTarget = empty
    ? { tab: 'audit', auditForm: 'ingredient' }
    : { tab: 'audit' };
  const priorities: Action[] = [];

  if (expiredBatchesCount) priorities.push({
    label: `${expiredBatchesCount} batch kedaluwarsa`,
    detail: preview(auditItems.filter(item => matchesAuditFilter(item, 'kedaluwarsa'))),
    icon: Clock, tone: 'danger', target: { tab: 'audit', auditFilter: 'kedaluwarsa' },
  });
  if (criticalIngredientsCount) priorities.push({
    label: `${criticalIngredientsCount} bahan dengan stok kritis`,
    detail: preview(auditItems.filter(item => matchesAuditFilter(item, 'kritis'))),
    icon: AlertTriangle, tone: 'danger', target: { tab: 'audit', auditFilter: 'kritis' },
  });
  if (expiringSoonBatchesCount) priorities.push({
    label: `${expiringSoonBatchesCount} batch mendekati kedaluwarsa`,
    detail: preview(auditItems.filter(item => matchesAuditFilter(item, 'segera_kedaluwarsa'))),
    icon: Clock, tone: 'warning', target: { tab: 'audit', auditFilter: 'segera_kedaluwarsa' },
  });
  if (spikeAlertCount) priorities.push({
    label: `${spikeAlertCount} lonjakan harga`,
    detail: 'Harga lebih dari 15% di atas rata-rata 7 hari.',
    icon: TrendingUp, tone: 'warning', target: { tab: 'safety', safetySection: 'price' },
  });
  if (pendingPoCount || dueReminderCount) priorities.push({
    label: pendingPoCount ? `${pendingPoCount} pesanan menunggu persetujuan` : 'Pengingat pembelian',
    detail: dueReminderCount ? `${dueReminderCount} pengingat siap dikirim.` : 'Tinjau draf pesanan pembelian (PO).',
    icon: Bell, tone: 'warning', target: { tab: 'safety', safetySection: pendingPoCount ? 'orders' : 'reminders' },
  });
  if (activeReturnsCount) priorities.push({
    label: `${activeReturnsCount} retur sedang diproses`, detail: 'Periksa status klaim ke pemasok.',
    icon: RotateCcw, target: { tab: 'returns', returnsSubTab: 'list' },
  });
  if (openChatCount) priorities.push({
    label: `${openChatCount} percakapan terbuka`, detail: 'Baca dan balas pesan pelanggan.',
    icon: Inbox, target: { tab: 'chat' },
  });

  const shortcuts: Action[] = [];
  if (!empty) {
    shortcuts.push(
      { label: 'Catat stok masuk', icon: PackagePlus, target: { tab: 'audit', auditForm: 'batch' } },
      { label: 'Buat resep', icon: BookOpen, target: { tab: 'recipes', createRecipe: true } },
    );
    if (menus.length) shortcuts.push({
      label: 'Hitung belanja', icon: ShoppingBasket, target: { tab: 'bom' },
    });
  }
  if (!unavailable.includes('Retur & pemasok')) shortcuts.push(suppliers.length ? {
    label: 'Ajukan retur', icon: RotateCcw, target: { tab: 'returns', returnsSubTab: 'create' },
  } : {
    label: 'Tambah pemasok', icon: Truck, target: { tab: 'returns', returnsSubTab: 'suppliers' },
  });

  return (
    <div className="space-y-5 sm:space-y-6">
      <section aria-labelledby="stock-title"
        className="relative isolate overflow-hidden rounded-2xl border border-[#cce6d3] bg-[#e0f2df] p-5 sm:p-7">
        <div aria-hidden="true"
          className={`absolute right-0 bottom-0 -z-10 h-full w-[44%] max-w-36 sm:max-w-none bg-[url('/harvest.svg')] bg-contain bg-right-bottom bg-no-repeat ${empty ? 'hidden sm:block' : 'max-[360px]:hidden'}`} />
        <h2 id="stock-title" className="text-xl font-bold tracking-tight text-emerald-950 sm:text-2xl">
          {empty ? 'Mulai dari bahan baku' : 'Ringkasan stok'}
        </h2>
        {empty ? (
          <p className="my-5 max-w-md text-emerald-950 sm:w-1/2">
            Tambahkan bahan pertama, satuan, dan batas stok amannya. Setelah itu, catat jumlah stok yang masuk.
          </p>
        ) : (
          <dl className="my-5 flex max-w-lg justify-between divide-x divide-emerald-900/20 text-emerald-950 sm:w-[56%]">
            {[
              ['Jenis bahan', totalIngredients],
              ['Batch layak pakai', usableBatchesCount],
              ['Bahan kritis', criticalIngredientsCount],
            ].map(([label, count]) => (
              <div key={label} className="flex flex-1 flex-col-reverse justify-end px-3 first:pl-0 last:pr-0 sm:px-5">
                <dt className="mt-1 text-xs font-medium sm:text-sm">{label}</dt>
                <dd className="text-3xl font-bold tracking-tight tabular-nums sm:text-4xl">{count}</dd>
              </div>
            ))}
          </dl>
        )}
        <button type="button" className="primary-button" onClick={() => onNavigate(firstAction)}>
          {empty ? 'Tambah bahan pertama' : 'Buka gudang'} <ArrowRight size={18} aria-hidden="true" />
        </button>
      </section>

      <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1.8fr)_minmax(16rem,1fr)] sm:gap-6">
        <section className="panel overflow-clip">
          <h2 className="flex items-center gap-3 border-b border-slate-200 px-4 py-4 text-lg font-semibold sm:px-6">
            {empty && !priorities.length ? 'Langkah berikutnya' : 'Perlu perhatian'}
            {priorities.length > 0 && <span className="rounded-md bg-amber-50 px-2 text-sm text-amber-800">{priorities.length}</span>}
          </h2>
          {priorities.length ? <ActionList actions={priorities} onNavigate={onNavigate} /> : empty ? (
            <ol className="list-decimal space-y-3 py-5 pr-5 pl-10 text-slate-700 marker:font-bold marker:text-emerald-700">
              <li>Catat stok masuk beserta tanggal kedaluwarsanya di <strong>Stok gudang</strong>.</li>
              <li>Susun takaran bahan per porsi di <strong>Menu &amp; resep</strong>.</li>
              <li>Masukkan target porsi di <strong>Rencana belanja</strong> untuk menghitung kekurangan bahan.</li>
            </ol>
          ) : (
            <div className="flex items-center gap-3 p-6 text-emerald-800">
              <CheckCircle2 aria-hidden="true" />
              {unavailable.length ? 'Belum ada peringatan dari data yang tersedia.' : 'Tidak ada peringatan untuk tanggal audit ini.'}
            </div>
          )}
        </section>
        {shortcuts.length > 0 && (
          <section className="panel overflow-clip">
            <h2 className="border-b border-slate-200 px-4 py-4 text-lg font-semibold sm:px-6">Aksi cepat</h2>
            <ActionList actions={shortcuts} onNavigate={onNavigate} />
          </section>
        )}
      </div>
      {!empty && (
        <section aria-label="Ringkasan operasional" className="panel grid grid-cols-2 overflow-clip sm:grid-cols-4">
          {([
            ['Menu & resep', menus.length, 'menu', 'recipes'],
            ['Pengadaan', safetyDigest.onlineSuppliersCount, 'pemasok online', 'safety'],
            ['Retur & pemasok', activeReturnsCount, 'retur aktif', 'returns'],
            ['Pesan masuk', openChatCount, 'chat terbuka', 'chat'],
          ] as const).map(([label, count, unit, tab]) => (
            <button key={tab} type="button" onClick={() => onNavigate({ tab })}
              className="p-4 text-left hover:bg-slate-50 sm:p-5">
              <span className="flex items-center justify-between gap-1 text-xs font-medium text-slate-500">
                {label} <ChevronRight size={16} aria-hidden="true" />
              </span>
              <span className="mt-1 block text-sm">{unavailable.includes(label) ? 'Belum tersedia' :
                <><strong className="text-xl tabular-nums">{count}</strong> {unit}</>}</span>
            </button>
          ))}
        </section>
      )}
    </div>
  );
}
