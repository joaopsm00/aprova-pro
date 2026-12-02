import "./globals.css";
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = { title: "AprovaPost", description: "Planejamento e entrega de conteúdo" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0f0d0c" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,400..900&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
