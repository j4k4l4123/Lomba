import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title:
    "FreshFlow AI — Audit Gudang, BOM, Retur Supplier, Pengaman & Live Chat",
  description:
    "FreshFlow AI: Audit stok bahan baku mudah rusak (perishable), kalkulasi kebutuhan resep (BOM), retur barang/bahan/alat ke supplier, fitur pengaman pengadaan, dan live chat client realtime berbasis PostgreSQL & Supabase.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="id"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background font-sans text-foreground selection:bg-emerald-100 selection:text-emerald-950">
        {children}
      </body>
    </html>
  );
}
