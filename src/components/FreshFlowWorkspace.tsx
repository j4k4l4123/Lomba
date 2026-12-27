'use client';

import { Calendar, Menu as MenuIcon, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ChatSessionWithPreview,
  Ingredient,
  InventoryAuditItem,
  InventoryAuditSummary,
  MenuWithRecipe,
  Supplier,
  SupplierReturnSummary,
  SupplierReturnWithDetails,
} from '@/lib/domain/types';
import { BomCalculatorTab } from './BomCalculatorTab';
import { ClientChatWidget } from './ClientChatWidget';
import { LiveChatTab } from './LiveChatTab';
import {
  OverviewDashboard,
  type OverviewNavigateTarget,
  type OverviewSafetyDigest,
} from './OverviewDashboard';
import { RecipesTab } from './RecipesTab';
import { SafetyGuardsTab } from './SafetyGuardsTab';
import { SupplierReturnsTab } from './SupplierReturnsTab';
import {
  WarehouseAuditTab,
  type AuditStatusFilter,
} from './WarehouseAuditTab';
import {
  TAB_META,
  WorkspaceSidebar,
  type WorkspaceTabKey,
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

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function FreshFlowWorkspace() {
  const [activeTab, setActiveTab] = useState<WorkspaceTabKey>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [referenceDate, setReferenceDate] = useState<string>('');
  const [supabaseConfigured, setSupabaseConfigured] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Deep-link states with version tokens so user clicks inside tabs never get overwritten by refreshes
  const [auditFilterIntent, setAuditFilterIntent] = useState<{
    filter: AuditStatusFilter;
    version: number;
  }>({ filter: 'all', version: 0 });
  const [safetySectionIntent, setSafetySectionIntent] = useState<{
    section: 'price' | 'fallback' | 'anomaly' | 'reminders';
    version: number;
  }>({ section: 'price', version: 0 });
  const [returnsSubTabIntent, setReturnsSubTabIntent] = useState<{
    subTab: 'list' | 'create' | 'suppliers';
    version: number;
  }>({ subTab: 'list', version: 0 });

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

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const fetchWorkspaceData = useCallback(async (dateToAudit: string) => {
    const statusRes = await fetch('/api/status');
    const statusJson = await statusRes.json();
    const isConfigured = Boolean(statusJson?.data?.configured);

    if (!isConfigured) {
      return {
        isConfigured: false,
        ingredients: [] as Ingredient[],
        auditItems: [] as InventoryAuditItem[],
        summary: {
          referenceDate: dateToAudit,
          totalIngredients: 0,
          usableBatchesCount: 0,
          expiringSoonBatchesCount: 0,
          expiredBatchesCount: 0,
          criticalIngredientsCount: 0,
        },
        menus: [] as MenuWithRecipe[],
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
        fetch(`/api/safety-guards?date=${encodeURIComponent(dateToAudit)}`),
        fetch('/api/chat/sessions'),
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
      safetyRes.json().catch(() => ({ success: false })),
      chatRes.json().catch(() => ({ success: false })),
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

    let nextSafetyDigest = EMPTY_SAFETY_DIGEST;
    if (safetyRes.ok && safetyJson?.success && safetyJson.data) {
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
    }

    let nextOpenChatCount = 0;
    if (chatRes.ok && chatJson?.success && Array.isArray(chatJson.data)) {
      nextOpenChatCount = (chatJson.data as ChatSessionWithPreview[]).filter(
        (session) => session.status === 'open',
      ).length;
    }

    return {
      isConfigured: true,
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
    const targetDate = referenceDate || getTodayIso();
    const reqId = requestIdRef.current + 1;
    requestIdRef.current = reqId;
    setLoading(true);
    setLoadError(null);
    try {
      const next = await fetchWorkspaceData(targetDate);
      if (reqId !== requestIdRef.current) return;
      lastFetchedDateRef.current = targetDate;
      setSupabaseConfigured(next.isConfigured);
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
    lastFetchedDateRef.current = null;
    setLoading(true);
    setReferenceDate(nextDate);
  }, []);

  useEffect(() => {
    const targetDate = referenceDate || getTodayIso();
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

  const handleNavigate = useCallback((target: OverviewNavigateTarget) => {
    if (target.auditFilter) {
      setAuditFilterIntent((prev) => ({
        filter: target.auditFilter!,
        version: prev.version + 1,
      }));
    }
    if (target.safetySection) {
      setSafetySectionIntent((prev) => ({
        section: target.safetySection!,
        version: prev.version + 1,
      }));
    }
    if (target.returnsSubTab) {
      setReturnsSubTabIntent((prev) => ({
        subTab: target.returnsSubTab!,
        version: prev.version + 1,
      }));
    }
    setActiveTab(target.tab);
    setMobileMenuOpen(false);
    const prefersReduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
  }, []);

  const handleSidebarSelectTab = useCallback(
    (tab: WorkspaceTabKey) => {
      if (tab === 'audit') {
        handleNavigate({ tab: 'audit', auditFilter: 'all' });
        return;
      }
      setActiveTab(tab);
    },
    [handleNavigate],
  );

  const activeMeta = TAB_META[activeTab];
  const badges = {
    auditUrgent: auditItems.filter((item) => item.status !== 'aman').length,
    recipesTotal: menus.length,
    safetyAlerts:
      safetyDigest.spikeAlertCount + safetyDigest.dueReminderCount,
    activeReturns: returnSummary.activeReturnsCount,
    openChats: openChatCount,
  };

  return (
    <div className="flex min-h-screen w-full overflow-x-clip bg-[#f6f7f4]">
      {/* Left Navigation Sidebar */}
      <WorkspaceSidebar
        activeTab={activeTab}
        onSelectTab={handleSidebarSelectTab}
        badges={badges}
        supabaseConfigured={supabaseConfigured}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Right Main Workspace */}
      <div className="flex min-w-0 w-full flex-1 flex-col">
        {/* Sticky Contextual Topbar */}
        <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md print:hidden">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Buka menu navigasi"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-[background-color] duration-150 hover:bg-slate-50 lg:hidden"
              >
                <MenuIcon className="h-5 w-5" aria-hidden="true" />
              </button>
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-lg font-bold tracking-tight text-slate-900">
                  {activeMeta.title}
                </h1>
                <p className="text-xs text-slate-500 sm:truncate">
                  {activeMeta.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 py-1.5 focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20">
                <Calendar
                  className="h-3.5 w-3.5 shrink-0 text-slate-500"
                  aria-hidden="true"
                />
                <label
                  htmlFor="global-audit-date"
                  className="hidden text-xs font-medium text-slate-500 sm:inline"
                >
                  Tanggal:
                </label>
                <input
                  id="global-audit-date"
                  type="date"
                  value={referenceDate}
                  onChange={(e) => handleReferenceDateChange(e.target.value)}
                  className="tabular-nums bg-transparent text-xs font-semibold text-slate-800 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => void loadWorkspaceData()}
                disabled={loading}
                aria-label="Muat ulang seluruh data"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition-[background-color,border-color,transform] duration-150 hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Muat Ulang</span>
              </button>
            </div>
          </div>
        </header>

        {/* Main Content Canvas */}
        <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 pt-6 pb-24 sm:px-6">
          {/* Setup Banner when Supabase env vars are missing */}
          {!loading && !supabaseConfigured && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
              <h2 className="font-bold">
                Database Supabase Belum Dikonfigurasi
              </h2>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-amber-900">
                <li>
                  Salin <code>.env.example</code> menjadi{' '}
                  <code>.env.local</code>, lalu isi{' '}
                  <code>NEXT_PUBLIC_SUPABASE_URL</code> dan{' '}
                  <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>.
                </li>
                <li>
                  Jalankan SQL migrasi berurutan di{' '}
                  <strong>Supabase SQL Editor</strong>:{' '}
                  <code>001_audit_gudang_dan_resep.sql</code>,{' '}
                  <code>002_live_chat_client.sql</code>,{' '}
                  <code>003_fitur_pengaman.sql</code>, dan{' '}
                  <code>004_retur_bahan_baku.sql</code>.
                </li>
                <li>
                  Restart server (<code>npm run dev</code>) lalu klik{' '}
                  <strong>Muat Ulang</strong>.
                </li>
              </ol>
            </div>
          )}

          {loadError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-sm text-rose-900"
            >
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => void loadWorkspaceData()}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition-[background-color] duration-150 hover:bg-rose-700"
              >
                Coba Lagi
              </button>
            </div>
          )}

          {/* Active Screen */}
          {activeTab === 'overview' && (
            <OverviewDashboard
              loading={loading}
              supabaseConfigured={supabaseConfigured}
              referenceDate={referenceDate}
              ingredients={ingredients}
              auditSummary={summary}
              menus={menus}
              suppliers={suppliers}
              returnSummary={returnSummary}
              safetyDigest={safetyDigest}
              openChatCount={openChatCount}
              onNavigate={handleNavigate}
            />
          )}

          {activeTab === 'audit' && (
            <WarehouseAuditTab
              key={`audit-${auditFilterIntent.version}`}
              supabaseConfigured={supabaseConfigured}
              ingredients={ingredients}
              auditItems={auditItems}
              summary={summary}
              referenceDate={referenceDate}
              onReferenceDateChange={handleReferenceDateChange}
              onRefresh={loadWorkspaceData}
              initialFilter={auditFilterIntent.filter}
              onOpenReturns={() =>
                handleNavigate({ tab: 'returns', returnsSubTab: 'create' })
              }
            />
          )}

          {activeTab === 'recipes' && (
            <RecipesTab
              supabaseConfigured={supabaseConfigured}
              ingredients={ingredients}
              menus={menus}
              onRefresh={loadWorkspaceData}
              onOpenAudit={() =>
                handleNavigate({ tab: 'audit', auditFilter: 'all' })
              }
              onOpenBom={() => handleNavigate({ tab: 'bom' })}
            />
          )}

          {activeTab === 'bom' && (
            <BomCalculatorTab
              supabaseConfigured={supabaseConfigured}
              menus={menus}
              referenceDate={referenceDate}
              onOpenRecipes={() => handleNavigate({ tab: 'recipes' })}
            />
          )}

          {activeTab === 'returns' && (
            <SupplierReturnsTab
              key={`returns-${returnsSubTabIntent.version}`}
              supabaseConfigured={supabaseConfigured}
              migrationMissing={returnMigrationMissing}
              suppliers={suppliers}
              returns={returns}
              returnSummary={returnSummary}
              ingredients={ingredients}
              auditItems={auditItems}
              referenceDate={referenceDate}
              onRefresh={loadWorkspaceData}
              initialSubTab={returnsSubTabIntent.subTab}
            />
          )}

          {activeTab === 'safety' && (
            <SafetyGuardsTab
              key={`safety-${safetySectionIntent.version}`}
              supabaseConfigured={supabaseConfigured}
              ingredients={ingredients}
              menus={menus}
              referenceDate={referenceDate}
              onSuppliersChanged={loadWorkspaceData}
              initialSection={safetySectionIntent.section}
            />
          )}

          {activeTab === 'chat' && (
            <LiveChatTab
              supabaseConfigured={supabaseConfigured}
              onOpenCountChange={setOpenChatCount}
            />
          )}
        </main>
      </div>

      <ClientChatWidget
        supabaseConfigured={supabaseConfigured}
        onSessionCreated={() => void loadWorkspaceData()}
      />
    </div>
  );
}
