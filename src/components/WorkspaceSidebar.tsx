'use client';

import {
  BookOpen,
  Calculator,
  Database,
  LayoutDashboard,
  Leaf,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  Warehouse,
  X,
} from 'lucide-react';
import type { ComponentType } from 'react';

export type WorkspaceTabKey =
  | 'overview'
  | 'audit'
  | 'recipes'
  | 'bom'
  | 'safety'
  | 'returns'
  | 'chat';

export interface WorkspaceBadgeCounts {
  auditUrgent: number;
  recipesTotal: number;
  safetyAlerts: number;
  activeReturns: number;
  openChats: number;
}

interface NavItemConfig {
  key: WorkspaceTabKey;
  label: string;
  hint: string;
  icon: ComponentType<{ className?: string }>;
  badge?: number;
  badgeTone?: 'rose' | 'amber' | 'emerald' | 'neutral';
}

interface NavGroupConfig {
  title: string;
  items: NavItemConfig[];
}

export const TAB_META: Record<
  WorkspaceTabKey,
  { title: string; subtitle: string }
> = {
  overview: {
    title: 'Beranda Operasional',
    subtitle: 'Lihat prioritas hari ini dan lompat langsung ke tindakan yang dibutuhkan.',
  },
  audit: {
    title: 'Audit Gudang',
    subtitle: 'Pantau stok layak pakai, bahan kritis, dan tanggal kedaluwarsa tiap batch.',
  },
  recipes: {
    title: 'Menu & Resep (BOM)',
    subtitle: 'Kelola daftar menu beserta takaran bahan baku per 1 porsi.',
  },
  bom: {
    title: 'Kalkulasi Belanja (BOM)',
    subtitle: 'Hitung belanja bersih otomatis dari target porsi dikurangi stok layak pakai.',
  },
  safety: {
    title: 'Fitur Pengaman',
    subtitle: 'Deteksi lonjakan harga >15%, pemasok cadangan, anomali pesanan, & pengingat PO.',
  },
  returns: {
    title: 'Retur Supplier',
    subtitle: 'Kelola klaim retur bahan, barang, atau alat rusak serta draf pesan supplier.',
  },
  chat: {
    title: 'Live Chat Client',
    subtitle: 'Balas pesan outlet dan client secara real-time dari satu inbox terpusat.',
  },
};

interface WorkspaceSidebarProps {
  activeTab: WorkspaceTabKey;
  onSelectTab: (tab: WorkspaceTabKey) => void;
  badges: WorkspaceBadgeCounts;
  supabaseConfigured: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

function getBadgeStyle(
  tone: NavItemConfig['badgeTone'],
  isActive: boolean,
): string {
  if (isActive) {
    return 'bg-emerald-950/55 text-white ring-1 ring-inset ring-white/25';
  }
  switch (tone) {
    case 'rose':
      return 'bg-rose-500/25 text-rose-100 ring-1 ring-inset ring-rose-400/35';
    case 'amber':
      return 'bg-amber-500/25 text-amber-100 ring-1 ring-inset ring-amber-400/35';
    case 'emerald':
      return 'bg-emerald-500/25 text-emerald-100 ring-1 ring-inset ring-emerald-400/35';
    default:
      return 'bg-white/15 text-emerald-50';
  }
}

export function WorkspaceSidebar({
  activeTab,
  onSelectTab,
  badges,
  supabaseConfigured,
  mobileOpen,
  onCloseMobile,
}: WorkspaceSidebarProps) {
  const navGroups: NavGroupConfig[] = [
    {
      title: 'Ringkasan',
      items: [
        {
          key: 'overview',
          label: 'Beranda',
          hint: 'Aksi prioritas hari ini',
          icon: LayoutDashboard,
        },
      ],
    },
    {
      title: 'Stok & Produksi',
      items: [
        {
          key: 'audit',
          label: 'Audit Gudang',
          hint: 'Stok, batch & expired',
          icon: Warehouse,
          badge: badges.auditUrgent,
          badgeTone: 'rose',
        },
        {
          key: 'recipes',
          label: 'Menu & Resep',
          hint: 'Takaran bahan per porsi',
          icon: BookOpen,
          badge: badges.recipesTotal,
          badgeTone: 'neutral',
        },
        {
          key: 'bom',
          label: 'Kalkulasi BOM',
          hint: 'Hitung belanja bersih',
          icon: Calculator,
        },
      ],
    },
    {
      title: 'Pengadaan & Komunikasi',
      items: [
        {
          key: 'safety',
          label: 'Fitur Pengaman',
          hint: 'Harga, fallback & PO',
          icon: ShieldCheck,
          badge: badges.safetyAlerts,
          badgeTone: 'rose',
        },
        {
          key: 'returns',
          label: 'Retur Supplier',
          hint: 'Klaim & nota retur',
          icon: RotateCcw,
          badge: badges.activeReturns,
          badgeTone: 'amber',
        },
        {
          key: 'chat',
          label: 'Live Chat Client',
          hint: 'Inbox real-time',
          icon: MessageSquare,
          badge: badges.openChats,
          badgeTone: 'emerald',
        },
      ],
    },
  ];

  const handleNavClick = (tab: WorkspaceTabKey) => {
    onSelectTab(tab);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0d211b] text-emerald-50">
      {/* Brand Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-5">
        <button
          type="button"
          onClick={() => handleNavClick('overview')}
          className="flex items-center gap-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-xl"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-white shadow-sm shadow-emerald-950/40">
            <Leaf className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-base font-bold tracking-tight text-white">
              FreshFlow AI
            </p>
            <p className="text-[11px] font-medium text-emerald-200/70">
              Kitchen Ops Console
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Tutup menu navigasi"
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-emerald-200/70 transition-[background-color,color] duration-150 hover:bg-white/10 hover:text-white lg:hidden"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Navigation Groups */}
      <nav
        aria-label="Navigasi utama FreshFlow AI"
        className="flex-1 space-y-6 overflow-y-auto px-3 py-5"
      >
        {navGroups.map((group) => (
          <div key={group.title} className="space-y-1.5">
            <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-emerald-100/75">
              {group.title}
            </p>
            <ul className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.key;
                const showBadge =
                  typeof item.badge === 'number' && item.badge > 0;

                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      onClick={() => handleNavClick(item.key)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`group flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
                        isActive
                          ? 'bg-emerald-700 text-white shadow-sm shadow-emerald-950/35'
                          : 'text-emerald-50/90 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon
                        aria-hidden="true"
                        className={`h-[18px] w-[18px] shrink-0 ${
                          isActive
                            ? 'text-white'
                            : 'text-emerald-200/80 group-hover:text-emerald-100'
                        }`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold leading-tight">
                          {item.label}
                        </span>
                        <span
                          className={`block truncate text-[11px] leading-tight mt-0.5 ${
                            isActive
                              ? 'text-emerald-50'
                              : 'text-emerald-100/70 group-hover:text-emerald-50/90'
                          }`}
                        >
                          {item.hint}
                        </span>
                      </span>
                      {showBadge && (
                        <span
                          className={`tabular-nums inline-flex min-w-6 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-bold ${getBadgeStyle(
                            item.badgeTone,
                            isActive,
                          )}`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Footer Status */}
      <div className="border-t border-white/10 p-4">
        <div
          className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs ${
            supabaseConfigured
              ? 'bg-emerald-500/15 text-emerald-100 ring-1 ring-inset ring-emerald-400/20'
              : 'bg-amber-500/15 text-amber-100 ring-1 ring-inset ring-amber-400/25'
          }`}
        >
          <Database className="h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-semibold leading-tight">
              {supabaseConfigured ? 'Supabase Aktif' : 'Belum Terhubung'}
            </p>
            <p className="truncate text-[11px] opacity-75">
              {supabaseConfigured
                ? 'PostgreSQL & Realtime siap'
                : 'Atur .env.local terlebih dulu'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Rail */}
      <aside className="hidden w-68 shrink-0 border-r border-slate-200/80 print:hidden lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex print:hidden lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi"
        >
          <button
            type="button"
            aria-label="Tutup menu"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
          />
          <div className="relative z-10 w-72 max-w-[85vw] shadow-2xl">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
}
