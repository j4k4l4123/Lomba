'use client';

import { Menu as MenuIcon, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  Ingredient,
  InventoryAuditItem,
  InventoryAuditSummary,
  MenuWithRecipe,
  Supplier,
  SupplierReturnSummary,
  SupplierReturnWithDetails,
} from '@/lib/domain/types';
import { BomCalculatorTab } from './BomCalculatorTab';
import { BooksTab } from './BooksTab';
import { ClientChatWidget } from './ClientChatWidget';
import { LiveChatTab } from './LiveChatTab';
import { AutomationTab } from './AutomationTab';
import { ForecastTab } from './ForecastTab';
import {
  OverviewDashboard,
  type OverviewNavigateTarget,
  type OverviewSafetyDigest,
} from './OverviewDashboard';
import { RecipesTab } from './RecipesTab';
import { SafetyGuardsTab } from './SafetyGuardsTab';
import { SupplierReturnsTab } from './SupplierReturnsTab';
import { WarehouseAuditTab } from './WarehouseAuditTab';
import { matchesAuditFilter } from '@/lib/domain/audit-filters';
import { todayWib } from '@/lib/domain/stock';
import {
  TAB_META,
  WorkspaceSidebar,
} from './WorkspaceSidebar';

const EMPTY_RETURN_SUMMARY: SupplierReturnSummary = {
  totalReturns: 0,
  activeReturnsCount: 0,
  completedReturnsCount: 0,
  totalEstimatedClaimValue: 0,
  categoryCounts: {
    bahan: 0,
    barang: 0,
    alat: 0,
  },
};

const EMPTY_SAFETY_DIGEST: OverviewSafetyDigest = {
  spikeAlertCount: 0,
  onlineSuppliersCount: 0,
  excludedAnomalyCount: 0,
  dueReminderCount: 0,
  pendingPoCount: 0,
};

function isMissingTableError(message?: string | null): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('does not exist') ||
    lower.includes('could not find the table') ||
    lower.includes('schema cache')
  );
}

export function FreshFlowWorkspace() {
  const [target, setTarget] = useState<OverviewNavigateTarget>({ tab: 'overview' });
  const activeTab = target.tab;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [referenceDate, setReferenceDate] = useState<string>('');
  const [supabaseConfigured, setSupabaseConfigured] = useState<boolean>(false);
  const [localStock, setLocalStock] = useState(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [unavailable, setUnavailable] = useState<string[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [auditItems, setAuditItems] = useState<InventoryAuditItem[]>([]);
  const [summary, setSummary] = useState<InventoryAuditSummary>({
    referenceDate: '',
    totalIngredients: 0,
    usableBatchesCount: 0,
    expiringSoonBatchesCount: 0,
    expiredBatchesCount: 0,
    criticalIngredientsCount: 0,
  });
  const [menus, setMenus] = useState<MenuWithRecipe[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [returns, setReturns] = useState<SupplierReturnWithDetails[]>([]);
  const [returnSummary, setReturnSummary] = useState<SupplierReturnSummary>(
    EMPTY_RETURN_SUMMARY,
  );
  const [returnMigrationMissing, setReturnMigrationMissing] =
    useState<boolean>(false);
  const [safetyDigest, setSafetyDigest] =
    useState<OverviewSafetyDigest>(EMPTY_SAFETY_DIGEST);
  const [openChatCount, setOpenChatCount] = useState<number>(0);
  const lastFetchedDateRef = useRef<string | null>(null);
  const requestIdRef = useRef<number>(0);

  const fetchWorkspaceData = useCallback(async (dateToAudit: string) => {
    const statusRes = await fetch('/api/status');
    const statusJson = await statusRes.json();
    if (!statusRes.ok || typeof statusJson?.data?.configured !== 'boolean') {
      throw new Error('Status koneksi belum tersedia.');
    }
    const isConfigured = Boolean(statusJson?.data?.configured);

    if (!isConfigured) {
      const localStock = statusJson.data.localStock === true;
      let localAudit: { items: InventoryAuditItem[]; summary: InventoryAuditSummary } | undefined;
      let localMenus: MenuWithRecipe[] = [];
      if (localStock) {
        const [res, menuRes] = await Promise.all([
          fetch('/api/inventory/audit?date=' + encodeURIComponent(dateToAudit)),
          fetch('/api/menus'),
        ]);
        if (!res.ok || !menuRes.ok) throw new Error('Gagal memuat gudang atau menu lokal.');
        localAudit = (await res.json()).data;
        localMenus = (await menuRes.json()).data;
      }
      return {
        isConfigured: false,
        localStock,
        unavailable: [],
        ingredients: localAudit?.items.map(item => item.ingredient) ?? [],
        auditItems: localAudit?.items ?? [],
        summary: localAudit?.summary ?? {
          referenceDate: dateToAudit,
          totalIngredients: 0,
          usableBatchesCount: 0,
          expiringSoonBatchesCount: 0,
          expiredBatchesCount: 0,
          criticalIngredientsCount: 0,
        },
        menus: localMenus,
        suppliers: [] as Supplier[],
        returns: [] as SupplierReturnWithDetails[],
        returnSummary: EMPTY_RETURN_SUMMARY,
        returnMigrationMissing: false,
        safetyDigest: EMPTY_SAFETY_DIGEST,
        openChatCount: 0,
      };
    }

    const [ingRes, auditRes, menuRes, supRes, retRes, safetyRes, chatRes] =
      await Promise.all([
        fetch('/api/ingredients'),
        fetch(`/api/inventory/audit?date=${encodeURIComponent(dateToAudit)}`),
        fetch('/api/menus'),
        fetch('/api/suppliers'),
        fetch('/api/returns'),
        fetch(`/api/safety-guards?date=${encodeURIComponent(dateToAudit)}`).catch(() => null),
        fetch('/api/chat/sessions?summary=open').catch(() => null),
      ]);

    const [
      ingJson,
      auditJson,
      menuJson,
      supJson,
      retJson,
      safetyJson,
      chatJson,
    ] = await Promise.all([
      ingRes.json(),
      auditRes.json(),
      menuRes.json(),
      supRes.json(),
      retRes.json(),
      safetyRes?.json().catch(() => ({ success: false })),
      chatRes?.json().catch(() => ({ success: false })),
    ]);

    if (!ingRes.ok || !ingJson.success) {
      throw new Error(ingJson.error ?? 'Gagal memuat data bahan baku.');
    }
    if (!auditRes.ok || !auditJson.success) {
      throw new Error(auditJson.error ?? 'Gagal memuat audit gudang.');
    }
    if (!menuRes.ok || !menuJson.success) {
      throw new Error(menuJson.error ?? 'Gagal memuat data menu.');
    }

    const supMissing = !supRes.ok && isMissingTableError(supJson?.error);
    const retMissing = !retRes.ok && isMissingTableError(retJson?.error);
    const migrationMissing = supMissing || retMissing;

    if (!supMissing && (!supRes.ok || !supJson.success)) {
      throw new Error(supJson.error ?? 'Gagal memuat data supplier.');
    }
    if (!retMissing && (!retRes.ok || !retJson.success)) {
      throw new Error(retJson.error ?? 'Gagal memuat data retur supplier.');
    }

    const unavailable: string[] = [];
    if (migrationMissing) unavailable.push('Retur & pemasok');
    let nextSafetyDigest = EMPTY_SAFETY_DIGEST;
    if (safetyRes?.ok && safetyJson?.success && safetyJson.data) {
      const sData = safetyJson.data;
      const suppliersList = Array.isArray(sData.suppliers)
        ? sData.suppliers
        : [];
      const draftPos = Array.isArray(sData.draftPurchaseOrders)
        ? sData.draftPurchaseOrders
        : [];
      nextSafetyDigest = {
        spikeAlertCount: Number(sData.evaluations?.spikeAlertCount ?? 0),
        onlineSuppliersCount: suppliersList.filter(
          (s: { is_active?: boolean; api_status?: string }) =>
            s.is_active && s.api_status === 'online',
        ).length,
        excludedAnomalyCount: Array.isArray(
          sData.evaluations?.bulkOrderAnalysis?.excludedAnomalies,
        )
          ? sData.evaluations.bulkOrderAnalysis.excludedAnomalies.length
          : 0,
        dueReminderCount: Array.isArray(
          sData.evaluations?.reminderEvaluation?.actions,
        )
          ? sData.evaluations.reminderEvaluation.actions.length
          : 0,
        pendingPoCount: draftPos.filter(
          (po: { status?: string }) => po.status === 'pending_approval',
        ).length,
      };
    } else {
      unavailable.push('Pengadaan');
    }

    let nextOpenChatCount = 0;
    if (chatRes?.ok && chatJson?.success && typeof chatJson.data?.openCount === 'number') {
      nextOpenChatCount = chatJson.data.openCount;
    } else {
      unavailable.push('Pesan masuk');
    }

    return {
      isConfigured: true,
      localStock: false,
      unavailable,
      ingredients: ingJson.data as Ingredient[],
      auditItems: auditJson.data.items as InventoryAuditItem[],
      summary: auditJson.data.summary as InventoryAuditSummary,
      menus: menuJson.data as MenuWithRecipe[],
      suppliers: migrationMissing ? [] : (supJson.data as Supplier[]),
      returns: migrationMissing
        ? []
        : (retJson.data.items as SupplierReturnWithDetails[]),
      returnSummary: migrationMissing
        ? EMPTY_RETURN_SUMMARY
        : (retJson.data.summary as SupplierReturnSummary),
      returnMigrationMissing: migrationMissing,
      safetyDigest: nextSafetyDigest,
      openChatCount: nextOpenChatCount,
    };
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    const targetDate = referenceDate || todayWib();
    const reqId = requestIdRef.current + 1;
    requestIdRef.current = reqId;
    setLoading(true);
    setLoadError(null);
    try {
      const next = await fetchWorkspaceData(targetDate);
      if (reqId !== requestIdRef.current) return;
      lastFetchedDateRef.current = targetDate;
      if (!referenceDate) setReferenceDate(targetDate);
      setSupabaseConfigured(next.isConfigured);
      setLocalStock(next.localStock);
      setUnavailable(next.unavailable);
      setIngredients(next.ingredients);
      setAuditItems(next.auditItems);
      setSummary(next.summary);
      setMenus(next.menus);
      setSuppliers(next.suppliers);
      setReturns(next.returns);
      setReturnSummary(next.returnSummary);
      setReturnMigrationMissing(next.returnMigrationMissing);
      setSafetyDigest(next.safetyDigest);
      setOpenChatCount(next.openChatCount);
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Gagal terhubung ke server FreshFlow AI.',
      );
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [fetchWorkspaceData, referenceDate]);

  const handleReferenceDateChange = useCallback((nextDate: string) => {
    if (!nextDate || nextDate === referenceDate) return;
    lastFetchedDateRef.current = null;
    setLoading(true);
    setReferenceDate(nextDate);
  }, [referenceDate]);

  useEffect(() => {
    const targetDate = referenceDate || todayWib();
    if (lastFetchedDateRef.current === targetDate) return;

    const reqId = requestIdRef.current + 1;
    requestIdRef.current = reqId;
    let cancelled = false;

    fetchWorkspaceData(targetDate)
      .then((next) => {
        if (cancelled || reqId !== requestIdRef.current) return;
        lastFetchedDateRef.current = targetDate;
        if (!referenceDate) {
          setReferenceDate(targetDate);
        }
        setSupabaseConfigured(next.isConfigured);
        setLocalStock(next.localStock);
        setUnavailable(next.unavailable);
        setIngredients(next.ingredients);
        setAuditItems(next.auditItems);
        setSummary(next.summary);
        setMenus(next.menus);
        setSuppliers(next.suppliers);
        setReturns(next.returns);
        setReturnSummary(next.returnSummary);
        setReturnMigrationMissing(next.returnMigrationMissing);
        setSafetyDigest(next.safetyDigest);
        setOpenChatCount(next.openChatCount);
        setLoadError(null);
      })
      .catch((err) => {
        if (cancelled || reqId !== requestIdRef.current) return;
        lastFetchedDateRef.current = null;
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Gagal terhubung ke server FreshFlow AI.',
        );
      })
      .finally(() => {
        if (!cancelled && reqId === requestIdRef.current) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [fetchWorkspaceData, referenceDate]);

  const handleNavigate = useCallback((next: OverviewNavigateTarget) => {
    setTarget(next);
    setMobileMenuOpen(false);
    requestAnimationFrame(() => {
      titleRef.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    });
  }, []);

  const badges = {
    audit: {
      count: auditItems.filter(item => !matchesAuditFilter(item, 'aman')).length,
      label: 'bahan perlu perhatian',
    },
    safety: {
      count: safetyDigest.spikeAlertCount + safetyDigest.dueReminderCount,
      label: 'peringatan',
    },
    returns: { count: returnSummary.activeReturnsCount, label: 'retur aktif' },
    chat: { count: openChatCount, label: 'percakapan terbuka' },
  };
  const currentDate = summary.referenceDate === referenceDate;
  const localTab = localStock && ['audit', 'recipes', 'forecast', 'bom', 'safety', 'books'].includes(activeTab);
  const showDate = !['automation', 'forecast', 'books'].includes(activeTab) && !target.forecastPlan;

  return (
    <div className="flex min-h-screen w-full">
      <WorkspaceSidebar
        activeTab={activeTab}
        onSelectTab={tab => handleNavigate({ tab })}
        badges={(supabaseConfigured || localStock) && currentDate ? badges : { chat: badges.chat }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="min-w-0 flex-1">
        <header className="border-b border-slate-200 bg-white sm:sticky sm:top-0 sm:z-30 print:hidden">
          <div className="mx-auto flex min-h-20 max-w-7xl flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2 sm:px-6 xl:px-10">
            <button type="button" onClick={() => setMobileMenuOpen(true)}
              aria-expanded={mobileMenuOpen} aria-label="Buka menu navigasi"
              className="-ml-2 grid size-11 place-items-center rounded-lg hover:bg-slate-100 lg:hidden">
              <MenuIcon size={23} aria-hidden="true" />
            </button>
            <h1 ref={titleRef} tabIndex={-1}
              className="mr-auto text-xl font-bold tracking-tight outline-none sm:text-2xl">
              {TAB_META[activeTab].title}
            </h1>
            {showDate && <div className="order-last flex w-full items-center gap-2 sm:order-none sm:w-auto">
              <label className="toolbar-button h-11 flex-1 cursor-pointer justify-between py-0 focus-within:border-emerald-700">
                <span className="text-xs text-slate-500 max-[355px]:sr-only sm:sr-only xl:not-sr-only">Tanggal audit</span>
                <input id="global-audit-date" type="date" value={referenceDate}
                  onChange={e => handleReferenceDateChange(e.target.value)}
                  className="min-h-0 bg-transparent py-2 text-sm font-semibold tabular-nums" />
              </label>
              <button type="button" onClick={() => void loadWorkspaceData()} disabled={loading}
                aria-label="Muat ulang seluruh data" title="Muat ulang seluruh data"
                className="toolbar-button disabled:opacity-50">
                <RefreshCw size={18} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
              </button>
            </div>}
            <ClientChatWidget onSessionCreated={() => void loadWorkspaceData()} />
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl space-y-6 px-4 pt-5 pb-14 sm:px-6 sm:pt-7 xl:px-10">
          {loading && (
            <div role="status" className={supabaseConfigured && currentDate ? 'sr-only' : 'panel flex items-center gap-3 p-6'}>
              <RefreshCw size={18} className="animate-spin" aria-hidden="true" />
              Memuat data dapur…
            </div>
          )}
          {localStock && activeTab === 'overview' && (
            <section className="panel space-y-3 p-6">
              <h2 className="text-xl font-bold">Gudang lokal</h2>
              <p>{summary.totalIngredients} bahan · {summary.usableBatchesCount} batch layak pakai · {summary.criticalIngredientsCount} bahan kritis</p>
              <p className="text-sm text-slate-600">Coba alur dari stok dan prediksi hingga pengadaan dan pembukuan. Data uji hilang saat server dimulai ulang.</p>
              <div className="flex flex-wrap gap-3">
                <button className="primary-button" onClick={() => handleNavigate({ tab: 'audit' })}>Buka stok gudang</button>
                <button className="toolbar-button" onClick={() => handleNavigate({ tab: 'automation' })}>Pemicu otomatis</button>
                <button className="toolbar-button" onClick={() => handleNavigate({ tab: 'forecast' })}>Prediksi permintaan</button>
                <button className="toolbar-button" onClick={() => handleNavigate({ tab: 'safety', safetySection: 'orders' })}>Draf &amp; persetujuan</button>
                <button className="toolbar-button" onClick={() => handleNavigate({ tab: 'books' })}>Pembukuan</button>
                <button className="toolbar-button" onClick={() => handleNavigate({ tab: 'safety', safetySection: 'price' })}>Pengaman harga</button>
              </div>
            </section>
          )}
          {!loading && !loadError && !supabaseConfigured && activeTab !== 'chat' && activeTab !== 'automation' &&
            !localTab && !(localStock && activeTab === 'overview') && (
            <section className="panel space-y-3 p-6">
              <h2 className="text-xl font-bold">Koneksi data belum diatur</h2>
              <p>Hubungi pengelola untuk menghubungkan Supabase, lalu muat ulang data.</p>
              <details className="text-sm text-slate-600">
                <summary className="font-semibold text-emerald-700">Petunjuk untuk pengelola</summary>
                <ol className="mt-2 list-decimal space-y-1 pl-5">
                  <li>Salin <code>.env.example</code> ke <code>.env.local</code>. Isi <code>NEXT_PUBLIC_SUPABASE_URL</code> dan <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>.</li>
                  <li>Jalankan migrasi 001 sampai 010 dari folder <code>supabase/migrations</code> secara berurutan di SQL Editor Supabase.</li>
                  <li>Untuk pembukuan, isi <code>SUPABASE_SERVICE_ROLE_KEY</code> dan <code>BOOKKEEPING_KEY</code> di server.</li>
                  <li>Untuk persetujuan pesanan, isi <code>SUPABASE_SERVICE_ROLE_KEY</code> dan <code>PO_APPROVAL_KEY</code> di server.</li>
                  <li>Untuk pemicu otomatis, isi <code>SUPABASE_SERVICE_ROLE_KEY</code> dan <code>AUTOMATION_ADMIN_KEY</code> di server.</li>
                  <li>Untuk chat pelanggan, isi <code>SUPABASE_SERVICE_ROLE_KEY</code> dan <code>CHAT_ADMIN_KEY</code> di server.</li>
                  <li>Mulai ulang server dengan <code>npm run dev</code>.</li>
                </ol>
              </details>
              <button type="button" className="primary-button" onClick={() => void loadWorkspaceData()}>Muat ulang</button>
            </section>
          )}
          {loadError && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-900">
              <div>
                <p className="font-semibold">Data gagal dimuat.{supabaseConfigured && currentDate && ' Data terakhir masih ditampilkan.'}</p>
                <p className="text-sm">{loadError}</p>
              </div>
              <button type="button" onClick={() => void loadWorkspaceData()}
                className="rounded-lg bg-rose-700 px-4 text-xs font-semibold text-white hover:bg-rose-800">
                Coba lagi
              </button>
            </div>
          )}
          {supabaseConfigured && currentDate && unavailable.length > 0 && (
            <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
              Sebagian data belum tersedia ({unavailable.join(', ')}).{' '}
              <button type="button" onClick={() => void loadWorkspaceData()} className="font-semibold underline">Coba lagi</button>
            </p>
          )}
          {activeTab === 'chat' && <LiveChatTab onOpenCountChange={setOpenChatCount} />}
          {activeTab === 'automation' && <AutomationTab onWarehouse={() => handleNavigate({ tab: 'audit' })} />}
          {(supabaseConfigured || localTab) && activeTab !== 'chat' && activeTab !== 'automation' && (
            <div hidden={!currentDate}>
              {localStock && <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">Mode uji lokal · Stok dan riwayat hilang saat server dimulai ulang.</p>}
              {activeTab === 'overview' && (
                <OverviewDashboard
                  auditItems={auditItems}
                  auditSummary={summary}
                  menus={menus}
                  suppliers={suppliers}
                  returnSummary={returnSummary}
                  safetyDigest={safetyDigest}
                  openChatCount={openChatCount}
                  unavailable={unavailable}
                  onNavigate={handleNavigate}
                />
              )}

              {activeTab === 'audit' && (
                <WarehouseAuditTab
                  ingredients={ingredients}
                  auditItems={auditItems}
                  summary={summary}
                  onRefresh={loadWorkspaceData}
                  initialFilter={target.auditFilter}
                  initialForm={target.auditForm}
                  onOpenReturns={localStock ? undefined : batchId =>
                    handleNavigate({ tab: 'returns', returnsSubTab: 'create', batchId })
                  }
                />
              )}

              {activeTab === 'recipes' && (
                <RecipesTab
                  createOnOpen={target.createRecipe}
                  storageReady={supabaseConfigured || localStock}
                  ingredients={ingredients}
                  menus={menus}
                  onRefresh={loadWorkspaceData}
                  onOpenAudit={() =>
                    handleNavigate({ tab: 'audit', auditForm: 'ingredient' })
                  }
                  onOpenBom={() => handleNavigate({ tab: 'bom' })}
                />
              )}

              {activeTab === 'forecast' && (
                <ForecastTab
                  menus={menus}
                  onCreateMenu={() => handleNavigate({ tab: 'recipes', createRecipe: ingredients.length > 0 })}
                  onPlan={(date, portions) => handleNavigate({ tab: 'bom', forecastPlan: { date, portions } })}
                />
              )}

              {activeTab === 'bom' && (
                <BomCalculatorTab
                  key={target.forecastPlan?.date ?? 'manual'}
                  storageReady={supabaseConfigured || localStock}
                  menus={menus}
                  referenceDate={target.forecastPlan?.date ?? referenceDate}
                  forecastPortions={target.forecastPlan?.portions}
                  onForecast={() => handleNavigate({ tab: 'forecast' })}
                  onDraft={result => handleNavigate({
                    tab: 'safety', safetySection: 'orders',
                    purchasePlan: {
                      date: result.referenceDate,
                      items: result.items.filter(item => item.netPurchaseNeeded > 0)
                        .map(item => ({ ingredientId: item.ingredientId, quantity: item.netPurchaseNeeded })),
                    },
                  })}
                  onOpenRecipes={() => handleNavigate({ tab: 'recipes', createRecipe: ingredients.length > 0 })}
                />
              )}

              {activeTab === 'returns' && (
                <SupplierReturnsTab
                  supabaseConfigured={supabaseConfigured}
                  migrationMissing={returnMigrationMissing}
                  suppliers={suppliers}
                  returns={returns}
                  returnSummary={returnSummary}
                  ingredients={ingredients}
                  auditItems={auditItems}
                  referenceDate={referenceDate}
                  onRefresh={loadWorkspaceData}
                  initialSubTab={target.returnsSubTab}
                  initialBatchId={target.batchId}
                />
              )}

              {activeTab === 'books' && <BooksTab />}
              {activeTab === 'safety' && (
                <SafetyGuardsTab
                  storageReady={supabaseConfigured || localStock}
                  purchasePlan={target.purchasePlan}
                  ingredients={ingredients}
                  menus={menus}
                  referenceDate={referenceDate}
                  onSuppliersChanged={loadWorkspaceData}
                  initialSection={target.safetySection}
                />
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
