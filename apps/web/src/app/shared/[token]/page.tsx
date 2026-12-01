import type { Metadata } from "next";

import { SharedRoomPage } from "@/features/sharing/SharedRoomPage";

// Shared rooms are private by default: no search engines, no referrer to other sites.
export const metadata: Metadata = {
  title: "Shared room · RoomFit",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <SharedRoomPage token={token} />;
}
