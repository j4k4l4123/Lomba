'use client';

import {
  AlarmClock, BookOpen, ChartColumn, ChartNoAxesCombined, House, Inbox, NotebookTabs, RotateCcw, ShieldCheck, ShoppingBasket, Warehouse, X,
} from 'lucide-react';
import { useEffect, useRef } from 'react';

export const TAB_META = {
  overview: { title: 'Beranda', icon: House },
  audit: { title: 'Stok gudang', icon: Warehouse },
  report: { title: 'Laporan gudang', icon: ChartColumn },
  automation: { title: 'Pemicu otomatis', icon: AlarmClock },
  recipes: { title: 'Menu & resep', icon: BookOpen },
  forecast: { title: 'Prediksi permintaan', icon: ChartNoAxesCombined },
  bom: { title: 'Rencana belanja', icon: ShoppingBasket },
  safety: { title: 'Pengadaan', icon: ShieldCheck },
  books: { title: 'Pembukuan', icon: NotebookTabs },
  returns: { title: 'Retur & pemasok', icon: RotateCcw },
  chat: { title: 'Pesan masuk', icon: Inbox },
};

export type WorkspaceTabKey = keyof typeof TAB_META;

const groups = [
  { title: '', items: ['overview'] },
  { title: 'Dapur', items: ['audit', 'report', 'automation', 'recipes', 'forecast', 'bom'] },
  { title: 'Pembelian', items: ['safety', 'books', 'returns'] },
  { title: 'Komunikasi', items: ['chat'] },
] as const;

interface WorkspaceSidebarProps {
  activeTab: WorkspaceTabKey;
  onSelectTab: (tab: WorkspaceTabKey) => void;
  badges: Partial<Record<WorkspaceTabKey, { count: number; label: string }>>;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function WorkspaceSidebar({
  activeTab, onSelectTab, badges, mobileOpen, onCloseMobile,
}: WorkspaceSidebarProps) {
  const drawer = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = drawer.current;
    if (!dialog || !mobileOpen) return;
    dialog.showModal();
    const desktop = window.matchMedia('(min-width: 64rem)');
    function handleResize() {
      if (desktop.matches) dialog?.close();
    }
    desktop.addEventListener('change', handleResize);
    return () => {
      desktop.removeEventListener('change', handleResize);
      dialog.close();
    };
  }, [mobileOpen]);

  const content = (
    <div className="flex h-full flex-col bg-white px-4 text-slate-800">
      <div className="flex min-h-20 items-center justify-between px-2">
        <button type="button" onClick={() => onSelectTab('overview')}
          className="flex items-center gap-2.5 text-[1.35rem] font-bold tracking-tight text-emerald-950"
          aria-label="FreshFlow AI, buka beranda">
          <svg width="36" height="36" viewBox="0 0 36 36" fill="none" aria-hidden="true">
            <rect width="36" height="36" rx="11" fill="currentColor"/>
            <path d="M10 26V15Q10 7 18 7H28C28 15 24 18 17 18H14V26Z" fill="#c5ef82"/>
            <path d="M16 27C16 22 19 20 22 20H27C26 25 24 27 19 27Z" fill="white"/>
          </svg>
          <span>FreshFlow <span className="text-emerald-700">AI</span></span>
        </button>
        <button type="button" onClick={onCloseMobile} aria-label="Tutup menu navigasi"
          className="grid size-11 place-items-center rounded-lg hover:bg-slate-100 lg:hidden">
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      <nav aria-label="Navigasi utama" className="space-y-7 overflow-y-auto pt-5 pb-8">
        {groups.map(group => (
          <div key={group.title}>
            {group.title && (
              <p className="mb-2 px-3 text-[13px] font-semibold tracking-wider text-slate-500 uppercase">
                {group.title}
              </p>
            )}
            <ul className="space-y-1">
              {group.items.map(key => {
                const { icon: Icon, title } = TAB_META[key];
                const current = key === activeTab;
                const badge = badges[key];
                return (
                  <li key={key}>
                    <button type="button" onClick={() => onSelectTab(key)}
                      aria-current={current ? 'page' : undefined}
                      className={`flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left font-medium transition-colors ${
                        current ? 'bg-emerald-700 text-white' : 'hover:bg-emerald-50 hover:text-emerald-900'
                      }`}>
                      <Icon size={20} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />
                      {title}
                      {badge && badge.count > 0 && (
                        <span title={badge.label} className={`ml-auto rounded-lg px-2 py-0.5 text-xs font-semibold tabular-nums ${
                          current ? 'bg-white text-emerald-900' :
                          key === 'audit' || key === 'safety' ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-800'
                        }`}>
                          {badge.count}<span className="sr-only"> {badge.label}</span>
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
    </div>
  );

  return (
    <>
      <aside className="hidden w-62 shrink-0 border-r border-slate-200 bg-white lg:block print:hidden">
        <div className="sticky top-0 h-dvh">{content}</div>
      </aside>
      <dialog ref={drawer} aria-label="Menu navigasi" onClose={onCloseMobile}
        onClick={event => { if (event.target === event.currentTarget) onCloseMobile(); }}
        className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-transparent backdrop:bg-slate-950/40 print:hidden">
        <div className="h-full w-72 max-w-[90vw]">{mobileOpen && content}</div>
      </dialog>
    </>
  );
}
