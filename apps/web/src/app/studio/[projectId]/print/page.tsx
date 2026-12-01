import type { Metadata } from "next";

import { PrintPage } from "@/features/sheet/PrintPage";

export const metadata: Metadata = { title: "Printable plan · RoomFit" };

export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <PrintPage projectId={projectId} />;
}
