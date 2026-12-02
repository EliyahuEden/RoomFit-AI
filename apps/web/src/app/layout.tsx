import type { Metadata } from "next";
import { Archivo, Schibsted_Grotesk } from "next/font/google";
import { connection } from "next/server";

import "./globals.css";

// Interface and body: a precise grotesk with clear figures for measurements.
const ui = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-ui" });
// Display: Archivo set wide, like the lettering on a measured plan. Titles only.
const display = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo" });

export const metadata: Metadata = {
  title: "RoomFit AI",
  description: "Plan real furniture in your measured room.",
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
