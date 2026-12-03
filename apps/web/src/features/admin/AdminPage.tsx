"use client";

import { useEffect, useState } from "react";

import { AppHeader } from "@/components/AppHeader";
import { useSession } from "@/features/account/useSession";
import {
  api,
  ApiError,
  messageOf,
  type AdminError,
  type AdminOverview,
  type AdminRun,
} from "@/lib/api";

const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });
const usd = (value: number, digits: number) => `$${value.toFixed(digits)}`;

type Loaded = { overview: AdminOverview; errors: AdminError[]; runs: AdminRun[] };

/**
 * The operator's view: usage, unexpected errors and assistant runs. Counts and
 * shapes only; it never shows room contents or what anyone typed.
 */
export function AdminPage() {
  const { state } = useSession();
  const [data, setData] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([api.adminOverview(), api.adminErrors(), api.adminRuns()]).then(
      ([overview, errors, runs]) => {
        if (active) setData({ overview, errors, runs });
      },
      (error) => {
        if (!active) return;
        setFailure(
          error instanceof ApiError && error.status === 404
            ? "This page isn’t available for your account."
            : messageOf(error),
        );
      },
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-dvh">
      <AppHeader email={state.status === "signed-in" ? state.email : undefined} />
      <main className="mx-auto max-w-6xl space-y-10 px-5 py-10 sm:px-8">
        <h1 className="display text-4xl">Admin</h1>
        {failure && (
          <p role="alert" className="text-muted">
            {failure}
          </p>
        )}
        {!data && !failure && <p className="text-muted">Loading…</p>}
        {data && <Dashboard {...data} />}
      </main>
    </div>
  );
}

function Tile({ label, value, note, alert = false }: {
  label: string;
  value: string | number;
  note?: string;
  alert?: boolean;
}) {
  return (
    <div className="bg-sheet px-4 py-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={`text-2xl font-semibold tabular-nums ${alert ? "text-conflict" : ""}`}>{value}</dd>
      {note && <dd className="text-xs text-muted tabular-nums">{note}</dd>}
    </div>
  );
}

/** The loaded view; exported for its rendering test. */
export function Dashboard({ overview, errors, runs }: Loaded) {
  const cap = overview.assistant_monthly_cap_usd;
  const share = cap ? Math.round((overview.assistant_cost_this_month_usd / cap) * 100) : 0;
  return (
    <>
      <section aria-labelledby="usage-title" className="space-y-3">
        <h2 id="usage-title" className="section-title">Usage</h2>
        <dl className="grid gap-px overflow-hidden rounded-sm border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {overview.counts.map((count) => (
            <Tile key={count.label} label={count.label} value={count.total}
              note={count.last_7_days === null ? undefined : `${count.last_7_days} in the last 7 days`} />
          ))}
          <Tile label="Signed-in sessions" value={overview.active_sessions} />
          <Tile label="Server errors, last 24 hours" value={overview.errors_last_24_hours}
            alert={overview.errors_last_24_hours > 0} />
          <Tile label="Assistant spend this month (estimated)"
            value={usd(overview.assistant_cost_this_month_usd, 4)}
            note={`of ${usd(cap, 2)} cap (${share}%)`} />
        </dl>
      </section>

      <section aria-labelledby="paid-title" className="space-y-3" data-testid="paid-services">
        <h2 id="paid-title" className="section-title">Paid services</h2>
        <p className="text-xs text-muted">
          Each is off until a provider, a key and a monthly cap are set. Test services cost nothing.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr className="border-b border-line text-xs text-muted">
                <th scope="col" className="py-2 pe-3 text-start font-medium">Service</th>
                <th scope="col" className="py-2 pe-3 text-start font-medium">Provider</th>
                <th scope="col" className="py-2 pe-3 text-end font-medium">Used this month</th>
                <th scope="col" className="py-2 pe-3 text-end font-medium">Spent this month</th>
                <th scope="col" className="py-2 pe-3 text-end font-medium">Monthly cap</th>
                <th scope="col" className="py-2 text-end font-medium">Per account</th>
              </tr>
            </thead>
            <tbody>
              {overview.paid_services.map((service) => (
                <tr key={service.name} className="border-b border-line/60">
                  <th scope="row" className="py-2 pe-3 text-start font-medium">{service.name}</th>
                  <td className="py-2 pe-3">
                    {service.provider === "disabled" ? "Off" : service.paid ? service.provider : `${service.provider} (test, free)`}
                  </td>
                  <td className="py-2 pe-3 text-end tabular-nums">{service.uses_this_month}</td>
                  <td className="py-2 pe-3 text-end tabular-nums">{usd(service.spent_this_month_usd, 2)}</td>
                  <td className="py-2 pe-3 text-end tabular-nums">{usd(service.monthly_cap_usd, 2)}</td>
                  <td className="py-2 text-end tabular-nums">{service.per_account_monthly} a month</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="errors-title" className="space-y-3">
        <h2 id="errors-title" className="section-title">Unexpected errors, last 30 days</h2>
        {errors.length === 0 ? (
          <p className="text-sm text-muted" data-testid="no-errors">None.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-muted">
                  <th scope="col" className="py-2 pe-3 text-start font-medium">Last seen</th>
                  <th scope="col" className="py-2 pe-3 text-start font-medium">Route</th>
                  <th scope="col" className="py-2 pe-3 text-start font-medium">Error</th>
                  <th scope="col" className="py-2 pe-3 text-start font-medium">Where</th>
                  <th scope="col" className="py-2 text-end font-medium">Times</th>
                </tr>
              </thead>
              <tbody>
                {errors.map((row) => (
                  <tr key={[row.method, row.route, row.error_type, row.location].join(" ")}
                    className="border-b border-line/60">
                    <td className="py-2 pe-3 whitespace-nowrap">{when.format(new Date(row.occurred_at))}</td>
                    <td className="py-2 pe-3 font-mono text-xs">{row.method} {row.route}</td>
                    <td className="py-2 pe-3">{row.error_type}</td>
                    <td className="py-2 pe-3 font-mono text-xs">{row.location ?? "?"}</td>
                    <td className="py-2 text-end tabular-nums">{row.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="runs-title" className="space-y-3">
        <h2 id="runs-title" className="section-title">Assistant runs</h2>
        <p className="text-xs text-muted">The 50 most recent: tools and outcomes, never what was asked.</p>
        {runs.length === 0 ? (
          <p className="text-sm text-muted">None yet.</p>
        ) : (
          <ul className="space-y-2">
            {runs.map((run, index) => (
              <li key={index} className="rounded-sm border border-line bg-sheet p-3 text-sm">
                <p className="flex flex-wrap gap-x-3 gap-y-1">
                  <span className="font-semibold">
                    {run.status}
                    {run.failure_code ? ` · ${run.failure_code}` : ""}
                  </span>
                  <span className="text-muted">{when.format(new Date(run.created_at))}</span>
                  <span className="text-muted">
                    {run.provider} {run.model} · prompt {run.prompt_version} · tools {run.tools_version}
                  </span>
                  <span className="text-muted tabular-nums">
                    {run.model_calls ?? 0} calls · {run.cost_usd === null ? "no cost" : usd(run.cost_usd, 4)}
                    {run.latency_ms !== null && ` · ${(run.latency_ms / 1000).toFixed(1)} s`}
                  </span>
                </p>
                {run.steps.length > 0 && (
                  <ol className="mt-2 flex flex-wrap gap-1">
                    {run.steps.map((step, n) => (
                      <li key={n} title={step.error_code ?? undefined}
                        className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${step.ok ? "bg-wash" : "bg-conflict-wash text-conflict"}`}>
                        {step.tool}
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
