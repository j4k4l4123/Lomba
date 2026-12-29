import type { Metadata } from 'next';
import { ClientChat } from '@/components/ClientChatWidget';

export const metadata: Metadata = {
  title: 'Hubungi tim FreshFlow',
  description: 'Tanyakan ketersediaan stok dan pesanan langsung kepada tim FreshFlow.',
};

export default function ChatPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-5xl items-center justify-center px-3 py-3 sm:px-6 sm:py-8">
      <div className="panel grid w-full overflow-hidden shadow-lg shadow-emerald-950/5 md:grid-cols-[0.85fr_1.15fr]">
        <section className="relative isolate flex flex-col overflow-hidden bg-emerald-950 px-5 py-4 text-white sm:px-9 sm:py-8">
          <div className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <svg width="32" height="32" viewBox="0 0 36 36" fill="none" aria-hidden="true">
              <path d="M10 26V15Q10 7 18 7H28C28 15 24 18 17 18H14V26Z" fill="#c5ef82"/>
              <path d="M16 27C16 22 19 20 22 20H27C26 25 24 27 19 27Z" fill="white"/>
            </svg>
            FreshFlow AI
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight md:mt-16 md:text-4xl">Ada yang bisa kami bantu?</h1>
          <p className="mt-4 hidden text-base leading-relaxed text-emerald-100 md:block">
            Tanyakan ketersediaan bahan atau status pesanan langsung kepada tim kami.
          </p>
          <div aria-hidden="true" className="absolute inset-x-0 bottom-0 -z-10 hidden h-2/5 bg-[url('/harvest.svg')] bg-contain bg-right-bottom bg-no-repeat md:block" />
        </section>
        <section aria-label="Chat pelanggan" className="h-[min(40rem,calc(100dvh-8rem))] min-h-96 min-w-0 md:h-[40rem]">
          <ClientChat />
        </section>
      </div>
    </main>
  );
}
