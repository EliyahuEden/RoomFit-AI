import type { Metadata } from "next";
import { Fraunces, Instrument_Sans } from "next/font/google";
import { connection } from "next/server";

import "./globals.css";

const instrument = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument" });
// The editorial serif is for page titles and marketing only.
const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces" });

export const metadata: Metadata = {
  title: "RoomFit AI",
  description: "Plan real furniture in your measured room.",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Every page renders per request, so its scripts carry that request's CSP nonce (src/proxy.ts).
  await connection();
  return (
    <html lang="en" dir="ltr" className={`${instrument.variable} ${fraunces.variable}`}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
