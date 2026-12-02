import type { Metadata } from "next";

import { PrivacyPage } from "@/features/legal/PrivacyPage";

export const metadata: Metadata = {
  title: "Privacy · RoomFit AI",
  description: "What RoomFit keeps about you, why, for how long, and how to delete it.",
};

export default function Page() {
  return <PrivacyPage />;
}
