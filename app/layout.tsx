import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "WYX Bridge Partners | Unified Clinical Development Platform",
  description: "WYX unifies EDC, eTMF, IWRS, PV, and CTMS with clinical strategy, global regulatory insight, and operational execution.",
  icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "WYX Clinical", statusBarStyle: "black-translucent" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
