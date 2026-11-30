import type { ComponentType } from "react";

import { CautionIcon, CheckIcon, ConflictIcon, PendingIcon } from "./icons";

export type Tone = "conflict" | "caution" | "ok" | "neutral";

export const TONE_CLASSES: Record<Tone, string> = {
  conflict: "bg-conflict-wash text-conflict",
  caution: "bg-caution-wash text-caution",
  ok: "bg-valid-wash text-valid",
  neutral: "bg-wash text-muted",
};

/** Status is never colour alone: every tone has its own shape. */
export const TONE_ICONS: Record<Tone, ComponentType<{ size?: number }>> = {
  conflict: ConflictIcon,
  caution: CautionIcon,
  ok: CheckIcon,
  neutral: PendingIcon,
};

export function StatusBadge({
  tone,
  children,
  size = "sm",
  testId,
}: {
  tone: Tone;
  children: React.ReactNode;
  size?: "sm" | "md";
  testId?: string;
}) {
  const Icon = TONE_ICONS[tone];
  const scale = size === "md" ? "px-3 py-1.5 text-sm" : "px-2.5 py-1 text-xs";
  return (
    <span
      data-testid={testId}
      className={`inline-flex items-center gap-1.5 rounded-full font-semibold ${scale} ${TONE_CLASSES[tone]}`}
    >
      <Icon size={size === "md" ? 16 : 14} />
      {children}
    </span>
  );
}
