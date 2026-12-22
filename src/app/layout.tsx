import type { Metadata } from "next";
import type { ReactNode } from "react";
import { JetBrains_Mono, Space_Grotesk } from "next/font/google";
import LiveChatWidget from "@/components/chat/LiveChatWidget";
import SupportWidget from "@/components/SupportWidget";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  display: "swap",
});

const jetBrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Escrow Arena — Put Your Money on the Table",
  description:
    "Peer-to-peer 1v1 wagering arena: double-entry escrow, commit–reveal rounds, provably fair settlement and real-time RPS + Coin Flip duels.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${spaceGrotesk.variable} ${jetBrainsMono.variable}`}>
      <body className="min-h-screen bg-obsidian font-sans text-zinc-100 antialiased">
        <div className="arena-backdrop" aria-hidden="true">
          <div className="arena-grid" />
          <div className="arena-rings" />
          <div className="arena-scanlines" />
          <div className="arena-scanbar" />
          <div className="arena-vignette" />
        </div>
        {children}
        <SupportWidget />
        <LiveChatWidget />
      </body>
    </html>
  );
}
