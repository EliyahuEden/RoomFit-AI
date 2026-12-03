import type { Metadata } from "next";
import { Jost, Mona_Sans } from "next/font/google";
import { connection } from "next/server";

import "./globals.css";

// Interface and reading: a contemporary grotesk with clear, aligned figures for
// measurements and a width axis for compact labels.
const ui = Mona_Sans({ subsets: ["latin"], axes: ["wdth"], variable: "--font-ui" });
// Display: a Futura revival, the lettering of modernist architecture and of
// film title cards. Page titles and marketing only, never controls or data.
const display = Jost({ subsets: ["latin"], variable: "--font-jost" });

export const metadata: Metadata = {
  title: "RoomFit AI",
  description: "Design your room to measure, see it in 3D, and know what fits.",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Every page renders per request, so its scripts carry that request's CSP nonce (src/proxy.ts).
  await connection();
  return (
    <html lang="en" dir="ltr" className={`${ui.variable} ${display.variable}`}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
