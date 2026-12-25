import type { Metadata, Viewport } from "next";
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
  title: "Allswell × 穩發 · 空中魚探 地面站照片牆 Ground Station",
  description:
    "Ground-station photo wall: the photos Allswell drones take and send down over the mesh radio, shown per aircraft with capture time and position.",
  applicationName: "Allswell × 穩發 空中魚探",
  // The wall has its own language switch; a browser offering to translate it would park a pop-up on the TV.
  other: { google: "notranslate" },
};

export const viewport: Viewport = {
  themeColor: "#04070d",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-Hant-TW" translate="no" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="h-full overflow-hidden">{children}</body>
    </html>
  );
}
