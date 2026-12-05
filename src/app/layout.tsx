import type { Metadata } from "next";
import { getPropertyDisplayName } from "@/lib/property-branding";
import "./globals.css";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const propertyName = await getPropertyDisplayName();
  return {
    title: `${propertyName} — Operasional & Laba Harian`,
    description: `PMS & Laporan Laba Harian ${propertyName}`,
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className="h-full antialiased">
      <body className="min-h-full bg-slate-50 text-slate-900 font-sans">{children}</body>
    </html>
  );
}
