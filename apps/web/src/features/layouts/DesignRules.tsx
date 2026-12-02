import type { DesignScore } from "@/lib/api";

/**
 * A layout's design preferences (docs/08), each with the measurement behind it.
 * Preferences, not fit: the fit check alone decides what fits.
 */
export function DesignRules({ design, open = false }: { design: DesignScore; open?: boolean }) {
  return (
    <details className="text-sm" open={open} data-testid="design-rules">
      <summary className="cursor-pointer text-muted">
        Design preferences: <span className="tabular-nums">{Math.round(design.total * 100)}</span>
        /100
      </summary>
      <ul className="mt-2 space-y-1.5">
        {design.rules.map((rule) => (
          <li key={rule.rule}>
            <span className="flex justify-between gap-2">
              <span>{rule.label}</span>
              <span className={`tabular-nums ${rule.score >= 0.8 ? "text-valid" : "text-caution"}`}>
                {Math.round(rule.score * 100)}
              </span>
            </span>
            <span className="block text-xs text-muted">{rule.detail}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
