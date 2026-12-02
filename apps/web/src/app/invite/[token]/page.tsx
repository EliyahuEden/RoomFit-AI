import type { Metadata } from "next";

import { InvitePage } from "@/features/collab/InvitePage";

// The token is in the address: no search engines, no referrer to other sites.
export const metadata: Metadata = {
  title: "Invitation · RoomFit",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <InvitePage token={token} />;
}
