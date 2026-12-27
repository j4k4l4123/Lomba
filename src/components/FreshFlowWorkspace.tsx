'use client';

import {
  BookOpen,
  Calculator,
  Database,
  Leaf,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Warehouse,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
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
import { ClientChatWidget } from './ClientChatWidget';
import { LiveChatTab } from './LiveChatTab';
import { RecipesTab } from './RecipesTab';
import { SafetyGuardsTab } from './SafetyGuardsTab';
import { SupplierReturnsTab } from './SupplierReturnsTab';
import { WarehouseAuditTab } from './WarehouseAuditTab';

type TabKey = 'audit' | 'recipes' | 'bom' | 'returns' | 'safety' | 'chat';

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
  const [activeTab, setActiveTab] = useState<TabKey>('audit');
  const [referenceDate, setReferenceDate] = useState<string>('');
  const [supabaseConfigured, setSupabaseConfigured] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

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
      };
    }

    const [ingRes, auditRes, menuRes, supRes, retRes] = await Promise.all([
      fetch('/api/ingredients'),
      fetch(`/api/inventory/audit?date=${encodeURIComponent(dateToAudit)}`),
      fetch('/api/menus'),
      fetch('/api/suppliers'),
      fetch('/api/returns'),
    ]);

    const [ingJson, auditJson, menuJson, supJson, retJson] = await Promise.all([
      ingRes.json(),
      auditRes.json(),
      menuRes.json(),
      supRes.json(),
      retRes.json(),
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
    };
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const targetDate = referenceDate || getTodayIso();
    try {
      const next = await fetchWorkspaceData(targetDate);
      setSupabaseConfigured(next.isConfigured);
      setIngredients(next.ingredients);
      setAuditItems(next.auditItems);
      setSummary(next.summary);
      setMenus(next.menus);
      setSuppliers(next.suppliers);
      setReturns(next.returns);
      setReturnSummary(next.returnSummary);
      setReturnMigrationMissing(next.returnMigrationMissing);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Gagal terhubung ke server FreshFlow AI.',
      );
    } finally {
      setLoading(false);
    }
  }, [fetchWorkspaceData, referenceDate]);

  useEffect(() => {
    let cancelled = false;
    const targetDate = referenceDate || getTodayIso();

    fetchWorkspaceData(targetDate)
      .then((next) => {
        if (cancelled) return;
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
        setLoadError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Gagal terhubung ke server FreshFlow AI.',
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [fetchWorkspaceData, referenceDate]);

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Header */}
      <header className="border-b border-slate-200 bg-white print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
              <Leaf className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900">
                FreshFlow AI
              </h1>
              <p className="text-xs text-slate-500">
                Audit Gudang, BOM, Retur Supplier, Fitur Pengaman &amp; Live
                Chat • PostgreSQL (Supabase)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset ${
                supabaseConfigured
                  ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                  : 'bg-amber-50 text-amber-700 ring-amber-200'
              }`}
            >
              <Database className="h-3.5 w-3.5" />
              {supabaseConfigured
                ? 'Supabase Terkoneksi'
                : 'Supabase Belum Dikonfigurasi'}
            </span>

            <button
              type="button"
              onClick={() => void loadWorkspaceData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {/* Non-blocking Setup Banner when Supabase env vars are missing */}
        {!loading && !supabaseConfigured && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <h2 className="font-semibold">
              Langkah Setup Database Supabase (Belum Terdeteksi)
            </h2>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-amber-800">
              <li>
                Salin file <code>.env.example</code> menjadi{' '}
                <code>.env.local</code>, lalu isi{' '}
                <code>NEXT_PUBLIC_SUPABASE_URL</code> dan{' '}
                <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>.
              </li>
              <li>
                Jalankan seluruh SQL migrasi secara berurutan di{' '}
                <strong>Supabase SQL Editor</strong>:{' '}
                <code>001_audit_gudang_dan_resep.sql</code>,{' '}
                <code>002_live_chat_client.sql</code>,{' '}
                <code>003_fitur_pengaman.sql</code>, dan{' '}
                <code>004_retur_bahan_baku.sql</code> (di folder{' '}
                <code>supabase/migrations/</code>).
              </li>
              <li>
                Restart server (<code>npm run dev</code>) atau klik tombol{' '}
                <strong>Refresh</strong>.
              </li>
            </ol>
          </div>
        )}

        {loadError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
            {loadError}
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 print:hidden">
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
              activeTab === 'audit'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Warehouse className="h-4 w-4" />
            Audit Gudang
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('recipes')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
              activeTab === 'recipes'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            <BookOpen className="h-4 w-4" />
            Menu &amp; Resep (BOM)
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('bom')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
              activeTab === 'bom'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Calculator className="h-4 w-4" />
            Kalkulasi Kebutuhan (BOM)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('returns')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
              activeTab === 'returns'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            <RotateCcw className="h-4 w-4" />
            Retur Supplier
            {returnSummary.activeReturnsCount > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                  activeTab === 'returns'
                    ? 'bg-white/20 text-white'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {returnSummary.activeReturnsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('safety')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
              activeTab === 'safety'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            Fitur Pengaman
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('chat')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
              activeTab === 'chat'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            Live Chat Client
          </button>
        </div>

        {/* Tab Content */}
        {activeTab === 'audit' && (
          <WarehouseAuditTab
            supabaseConfigured={supabaseConfigured}
            ingredients={ingredients}
            auditItems={auditItems}
            summary={summary}
            referenceDate={referenceDate}
            onReferenceDateChange={setReferenceDate}
            onRefresh={loadWorkspaceData}
          />
        )}

        {activeTab === 'recipes' && (
          <RecipesTab
            supabaseConfigured={supabaseConfigured}
            ingredients={ingredients}
            menus={menus}
            onRefresh={loadWorkspaceData}
          />
        )}

        {activeTab === 'bom' && (
          <BomCalculatorTab
            supabaseConfigured={supabaseConfigured}
            menus={menus}
            referenceDate={referenceDate}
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
          />
        )}

        {activeTab === 'safety' && (
          <SafetyGuardsTab
            supabaseConfigured={supabaseConfigured}
            ingredients={ingredients}
            menus={menus}
            referenceDate={referenceDate}
            onSuppliersChanged={loadWorkspaceData}
          />
        )}

        {activeTab === 'chat' && (
          <LiveChatTab supabaseConfigured={supabaseConfigured} />
        )}
      </main>

      <ClientChatWidget supabaseConfigured={supabaseConfigured} />
    </div>
  );
}
