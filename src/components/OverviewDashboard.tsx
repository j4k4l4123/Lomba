'use client';

import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  Calculator,
  CheckCircle2,
  Clock,
  MessageSquare,
  Package,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Warehouse,
} from 'lucide-react';
import type {
  Ingredient,
  InventoryAuditSummary,
  MenuWithRecipe,
  Supplier,
  SupplierReturnSummary,
} from '@/lib/domain/types';
import type { WorkspaceTabKey } from './WorkspaceSidebar';

export interface OverviewSafetyDigest {
  spikeAlertCount: number;
  onlineSuppliersCount: number;
  excludedAnomalyCount: number;
  dueReminderCount: number;
  pendingPoCount: number;
}

export interface OverviewNavigateTarget {
  tab: WorkspaceTabKey;
  auditFilter?: 'all' | 'kritis' | 'segera_kedaluwarsa' | 'kedaluwarsa' | 'aman';
  safetySection?: 'price' | 'fallback' | 'anomaly' | 'reminders';
  returnsSubTab?: 'list' | 'create' | 'suppliers';
}

interface OverviewDashboardProps {
  loading: boolean;
  supabaseConfigured: boolean;
  referenceDate: string;
  ingredients: Ingredient[];
  auditSummary: InventoryAuditSummary;
  menus: MenuWithRecipe[];
  suppliers: Supplier[];
  returnSummary: SupplierReturnSummary;
  safetyDigest: OverviewSafetyDigest;
  openChatCount: number;
  onNavigate: (target: OverviewNavigateTarget) => void;
}

function formatRupiah(amount: number): string {
  return `Rp${new Intl.NumberFormat('id-ID').format(Math.round(amount))}`;
}

export function OverviewDashboard({
  loading,
  supabaseConfigured,
  referenceDate,
  ingredients,
  auditSummary,
  menus,
  suppliers,
  returnSummary,
  safetyDigest,
  openChatCount,
  onNavigate,
}: OverviewDashboardProps) {
  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Memuat ringkasan operasional">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-32 animate-pulse rounded-2xl border border-slate-200/80 bg-white p-5"
            >
              <div className="h-3 w-28 rounded bg-slate-200" />
              <div className="mt-4 h-7 w-24 rounded bg-slate-200" />
              <div className="mt-3 h-3 w-40 rounded bg-slate-100" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-28 animate-pulse rounded-2xl border border-slate-200/80 bg-white p-4"
            >
              <div className="h-4 w-44 rounded bg-slate-200" />
              <div className="mt-3 h-3 w-full rounded bg-slate-100" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  const isDatabaseEmpty =
    supabaseConfigured &&
    ingredients.length === 0 &&
    menus.length === 0 &&
    suppliers.length === 0;

  // Bangun daftar tindakan prioritas hari ini secara dinamis
  const priorityActions: Array<{
    id: string;
    tone: 'rose' | 'amber' | 'emerald' | 'sky';
    title: string;
    detail: string;
    cta: string;
    icon: typeof AlertTriangle;
    target: OverviewNavigateTarget;
  }> = [];

  if (auditSummary.criticalIngredientsCount > 0) {
    priorityActions.push({
      id: 'critical-stock',
      tone: 'rose',
      title: `${auditSummary.criticalIngredientsCount} bahan di bawah batas aman`,
      detail: 'Stok layak pakai menipis — cek detail batch atau langsung hitung kebutuhan belanja BOM.',
      cta: 'Cek Stok Kritis',
      icon: AlertTriangle,
      target: { tab: 'audit', auditFilter: 'kritis' },
    });
  }

  if (
    auditSummary.expiredBatchesCount > 0 ||
    auditSummary.expiringSoonBatchesCount > 0
  ) {
    const expiredText =
      auditSummary.expiredBatchesCount > 0
        ? `${auditSummary.expiredBatchesCount} kedaluwarsa`
        : '';
    const soonText =
      auditSummary.expiringSoonBatchesCount > 0
        ? `${auditSummary.expiringSoonBatchesCount} hampir basi`
        : '';
    const combined = [expiredText, soonText].filter(Boolean).join(' & ');

    priorityActions.push({
      id: 'expiring-batches',
      tone: 'amber',
      title: `Batch bermasalah: ${combined}`,
      detail: 'Segera pisahkan dari pemakaian dapur atau ajukan klaim lewat Asisten Retur Supplier.',
      cta: 'Buka Asisten Retur',
      icon: Clock,
      target: { tab: 'returns', returnsSubTab: 'create' },
    });
  }

  if (safetyDigest.spikeAlertCount > 0) {
    priorityActions.push({
      id: 'price-spike',
      tone: 'rose',
      title: `${safetyDigest.spikeAlertCount} peringatan lonjakan harga (>15%)`,
      detail: 'Harga katalog pemasok naik di atas rata-rata 7 hari terakhir — pertimbangkan pemasok cadangan.',
      cta: 'Periksa Harga',
      icon: TrendingUp,
      target: { tab: 'safety', safetySection: 'price' },
    });
  }

  if (safetyDigest.dueReminderCount > 0 || safetyDigest.pendingPoCount > 0) {
    priorityActions.push({
      id: 'pending-po',
      tone: 'amber',
      title: `${safetyDigest.pendingPoCount} draf PO menunggu persetujuan`,
      detail:
        safetyDigest.dueReminderCount > 0
          ? `${safetyDigest.dueReminderCount} pengingat bertingkat (21/22 WIB) siap dikirim sekarang.`
          : 'Tinjau draf pembelian sebelum batas waktu pengingat malam.',
      cta: 'Tinjau Draf PO',
      icon: Bell,
      target: { tab: 'safety', safetySection: 'reminders' },
    });
  }

  if (returnSummary.activeReturnsCount > 0) {
    priorityActions.push({
      id: 'active-returns',
      tone: 'sky',
      title: `${returnSummary.activeReturnsCount} dokumen retur sedang berjalan`,
      detail: `Estimasi klaim aktif ${formatRupiah(returnSummary.totalEstimatedClaimValue)} — pantau status atau kirim draf WA ke supplier.`,
      cta: 'Pantau Retur',
      icon: RotateCcw,
      target: { tab: 'returns', returnsSubTab: 'list' },
    });
  }

  if (openChatCount > 0) {
    priorityActions.push({
      id: 'open-chats',
      tone: 'emerald',
      title: `${openChatCount} percakapan client masih aktif`,
      detail: 'Outlet atau client menunggu konfirmasi stok dan jadwal pengiriman di Live Chat.',
      cta: 'Balas Chat',
      icon: MessageSquare,
      target: { tab: 'chat' },
    });
  }

  const toneStyles = {
    rose: {
      card: 'border-rose-200/90 bg-white hover:border-rose-300',
      iconBox: 'bg-rose-50 text-rose-600 ring-1 ring-inset ring-rose-200/70',
      cta: 'text-rose-700 group-hover:text-rose-800',
    },
    amber: {
      card: 'border-amber-200/90 bg-white hover:border-amber-300',
      iconBox: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200/70',
      cta: 'text-amber-800 group-hover:text-amber-900',
    },
    sky: {
      card: 'border-sky-200/90 bg-white hover:border-sky-300',
      iconBox: 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200/70',
      cta: 'text-sky-700 group-hover:text-sky-800',
    },
    emerald: {
      card: 'border-emerald-200/90 bg-white hover:border-emerald-300',
      iconBox: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200/70',
      cta: 'text-emerald-700 group-hover:text-emerald-800',
    },
  };

  return (
    <div className="space-y-6">
      {/* 1. Ringkasan KPI Utama — 4 Kartu Tinggi-Sinyal yang Bisa Diklik */}
      <section aria-label="Ringkasan kondisi operasional">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <button
            type="button"
            onClick={() => onNavigate({ tab: 'audit', auditFilter: 'all' })}
            className="group rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-[border-color,box-shadow,transform] duration-150 ease-out hover:border-emerald-300 hover:shadow-sm active:scale-[0.99]"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                Kesehatan Gudang
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                <Warehouse className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <p className="tabular-nums mt-3 text-2xl font-bold tracking-tight text-slate-900">
              {auditSummary.usableBatchesCount}{' '}
              <span className="text-sm font-medium text-slate-500">
                batch layak
              </span>
            </p>
            <p className="tabular-nums mt-1.5 text-xs text-slate-500">
              {auditSummary.totalIngredients} bahan •{' '}
              <span
                className={
                  auditSummary.criticalIngredientsCount > 0
                    ? 'font-semibold text-rose-600'
                    : 'text-emerald-700'
                }
              >
                {auditSummary.criticalIngredientsCount} kritis
              </span>{' '}
              • {auditSummary.expiredBatchesCount} basi
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              onNavigate({ tab: 'safety', safetySection: 'price' })
            }
            className="group rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-[border-color,box-shadow,transform] duration-150 ease-out hover:border-emerald-300 hover:shadow-sm active:scale-[0.99]"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                Pengaman Pengadaan
              </span>
              <span
                className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                  safetyDigest.spikeAlertCount > 0
                    ? 'bg-rose-50 text-rose-600'
                    : 'bg-emerald-50 text-emerald-700'
                }`}
              >
                {safetyDigest.spikeAlertCount > 0 ? (
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
            </div>
            <p className="tabular-nums mt-3 text-2xl font-bold tracking-tight text-slate-900">
              {safetyDigest.spikeAlertCount}{' '}
              <span className="text-sm font-medium text-slate-500">
                lonjakan harga
              </span>
            </p>
            <p className="tabular-nums mt-1.5 text-xs text-slate-500">
              {safetyDigest.onlineSuppliersCount} pemasok online •{' '}
              {safetyDigest.excludedAnomalyCount} anomali tersaring
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              onNavigate({ tab: 'returns', returnsSubTab: 'list' })
            }
            className="group rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-[border-color,box-shadow,transform] duration-150 ease-out hover:border-emerald-300 hover:shadow-sm active:scale-[0.99]"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                Retur Supplier
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <p className="tabular-nums mt-3 text-2xl font-bold tracking-tight text-slate-900">
              {returnSummary.activeReturnsCount}{' '}
              <span className="text-sm font-medium text-slate-500">
                retur aktif
              </span>
            </p>
            <p className="tabular-nums mt-1.5 text-xs text-slate-500">
              Total klaim {formatRupiah(returnSummary.totalEstimatedClaimValue)} •{' '}
              {suppliers.length} supplier
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate({ tab: 'chat' })}
            className="group rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-[border-color,box-shadow,transform] duration-150 ease-out hover:border-emerald-300 hover:shadow-sm active:scale-[0.99]"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                Live Chat &amp; Menu
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <p className="tabular-nums mt-3 text-2xl font-bold tracking-tight text-slate-900">
              {openChatCount}{' '}
              <span className="text-sm font-medium text-slate-500">
                chat terbuka
              </span>
            </p>
            <p className="tabular-nums mt-1.5 text-xs text-slate-500">
              {menus.length} menu resep siap hitung BOM
            </p>
          </button>
        </div>
      </section>

      {/* 2. Perlu Tindakan Hari Ini (ATAU Panduan Mulai Cepat jika DB masih kosong) */}
      <section aria-labelledby="priority-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="priority-heading"
              className="text-base font-bold text-slate-900"
            >
              {isDatabaseEmpty
                ? 'Mulai Cepat dalam 4 Langkah'
                : 'Perlu Tindakan Hari Ini'}
            </h2>
            <p className="text-xs text-slate-500">
              {isDatabaseEmpty
                ? 'Database masih kosong. Ikuti urutan ini agar semua fitur saling terhubung otomatis.'
                : `Prioritas otomatis per tanggal audit ${referenceDate || 'hari ini'} — klik kartu untuk langsung mengeksekusi.`}
            </p>
          </div>
          {!isDatabaseEmpty && priorityActions.length > 0 && (
            <span className="tabular-nums rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold text-white">
              {priorityActions.length} prioritas
            </span>
          )}
        </div>

        {isDatabaseEmpty ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            {[
              {
                step: '01',
                title: 'Daftarkan Bahan & Batch',
                desc: 'Catat master bahan segar dan tanggal kedaluwarsanya di Audit Gudang.',
                cta: 'Buka Audit Gudang',
                target: { tab: 'audit' as const, auditFilter: 'all' as const },
              },
              {
                step: '02',
                title: 'Susun Menu & Resep',
                desc: 'Atur gramasi tiap bahan baku per 1 porsi menu jualan.',
                cta: 'Buat Menu Pertama',
                target: { tab: 'recipes' as const },
              },
              {
                step: '03',
                title: 'Hitung Belanja BOM',
                desc: 'Masukkan target porsi harian agar sistem menghitung belanja bersih.',
                cta: 'Coba Kalkulator BOM',
                target: { tab: 'bom' as const },
              },
              {
                step: '04',
                title: 'Aktifkan Pengaman & Retur',
                desc: 'Tambahkan supplier untuk memantau lonjakan harga & klaim retur.',
                cta: 'Atur Supplier',
                target: { tab: 'returns' as const, returnsSubTab: 'suppliers' as const },
              },
            ].map((guide) => (
              <button
                key={guide.step}
                type="button"
                onClick={() => onNavigate(guide.target)}
                className="group flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-[border-color,box-shadow,transform] duration-150 ease-out hover:border-emerald-400 hover:shadow-sm active:scale-[0.99]"
              >
                <div>
                  <span className="tabular-nums inline-flex rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700">
                    Langkah {guide.step}
                  </span>
                  <h3 className="mt-3 text-sm font-bold text-slate-900">
                    {guide.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    {guide.desc}
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  {guide.cta}
                  <ArrowRight
                    className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </span>
              </button>
            ))}
          </div>
        ) : !supabaseConfigured ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-8 text-center">
            <ShieldCheck
              className="mx-auto h-10 w-10 text-slate-300"
              aria-hidden="true"
            />
            <h3 className="mt-3 text-sm font-bold text-slate-900">
              Menunggu Koneksi Database Supabase
            </h3>
            <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
              Ikuti panduan konfigurasi di atas untuk menghubungkan{' '}
              <code>.env.local</code>, lalu klik <strong>Muat Ulang</strong>{' '}
              agar prioritas operasional muncul otomatis di sini.
            </p>
          </div>
        ) : priorityActions.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-emerald-200/80 bg-emerald-50/50 p-8 text-center">
            <CheckCircle2
              className="h-10 w-10 text-emerald-600"
              aria-hidden="true"
            />
            <h3 className="mt-3 text-sm font-bold text-emerald-950">
              Semua Operasional Terkendali
            </h3>
            <p className="mt-1 max-w-md text-xs text-emerald-800/80">
              Tidak ada stok kritis, bahan kedaluwarsa, lonjakan harga, maupun
              retur mendesak hari ini. Lanjutkan ke simulasi belanja BOM bila
              ingin merencanakan produksi besok.
            </p>
            <button
              type="button"
              onClick={() => onNavigate({ tab: 'bom' })}
              className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-emerald-700 active:scale-[0.98]"
            >
              <Calculator className="h-4 w-4" aria-hidden="true" />
              Hitung Rencana Belanja BOM
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {priorityActions.map((item) => {
              const Icon = item.icon;
              const tone = toneStyles[item.tone];
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.target)}
                  className={`group flex flex-col justify-between rounded-2xl border p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-[border-color,box-shadow,transform] duration-150 ease-out hover:shadow-sm active:scale-[0.99] ${tone.card}`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone.iconBox}`}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-bold text-slate-900">
                        {item.title}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">
                        {item.detail}
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-end">
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold ${tone.cta}`}
                    >
                      {item.cta}
                      <ArrowRight
                        className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Akses Cepat Alur Kerja (Biar Tidak Pernah Bingung Mau Klik Mana) */}
      <section aria-labelledby="workflow-heading" className="space-y-3">
        <div>
          <h2
            id="workflow-heading"
            className="text-base font-bold text-slate-900"
          >
            Alur Kerja FreshFlow AI
          </h2>
          <p className="text-xs text-slate-500">
            Pilih modul sesuai pekerjaan yang ingin Anda selesaikan sekarang.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[
            {
              title: 'Audit Stok & Batch',
              desc: 'Tambah bahan baru, catat batch masuk, dan pisahkan stok basi.',
              icon: Package,
              action: 'Buka Gudang',
              target: { tab: 'audit' as const, auditFilter: 'all' as const },
            },
            {
              title: 'Kelola Menu & Takaran',
              desc: 'Susun standar resep BOM agar perhitungan bahan selalu presisi.',
              icon: BookOpen,
              action: 'Atur Resep',
              target: { tab: 'recipes' as const },
            },
            {
              title: 'Hitung Belanja Bersih',
              desc: 'Simulasikan target porsi besok & lihat bahan yang kurang.',
              icon: Calculator,
              action: 'Hitung BOM',
              target: { tab: 'bom' as const },
            },
            {
              title: 'Cek Pengaman Harga & PO',
              desc: 'Pantau spike harga >15%, fallback supplier, anomali, & reminder PO.',
              icon: ShieldCheck,
              action: 'Buka Pengaman',
              target: { tab: 'safety' as const, safetySection: 'price' as const },
            },
            {
              title: 'Ajukan & Cetak Retur',
              desc: 'Klaim bahan/barang/alat rusak, salin draf WA, & cetak nota.',
              icon: RotateCcw,
              action: 'Kelola Retur',
              target: { tab: 'returns' as const, returnsSubTab: 'list' as const },
            },
            {
              title: 'Balas Live Chat Client',
              desc: 'Koordinasi real-time dengan outlet atau tim dapur.',
              icon: MessageSquare,
              action: 'Buka Inbox',
              target: { tab: 'chat' as const },
            },
          ].map((mod) => {
            const Icon = mod.icon;
            return (
              <button
                key={mod.title}
                type="button"
                onClick={() => onNavigate(mod.target)}
                className="group flex items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-[border-color,background-color,transform] duration-150 ease-out hover:border-emerald-300 hover:bg-emerald-50/20 active:scale-[0.99]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 transition-[background-color,color] duration-150 group-hover:bg-emerald-600 group-hover:text-white">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {mod.title}
                    </p>
                    <p className="line-clamp-1 text-xs text-slate-500">
                      {mod.desc}
                    </p>
                  </div>
                </div>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-slate-400 transition-[color,transform] duration-150 group-hover:translate-x-0.5 group-hover:text-emerald-600"
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
