import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { AdminOverview } from "@/lib/api";

import { Dashboard } from "./AdminPage";

const overview: AdminOverview = {
  counts: [{ label: "Rooms", total: 3, last_7_days: 1 }],
  active_sessions: 1,
  errors_last_24_hours: 0,
  assistant_cost_this_month_usd: 0.12,
  assistant_monthly_cap_usd: 2,
  paid_services: [
    { name: "3D models from photos", provider: "fixture", paid: false, uses_this_month: 2,
      spent_this_month_usd: 1.2, monthly_cap_usd: 5, per_account_monthly: 3 },
    { name: "Rooms suggested from photos", provider: "disabled", paid: false, uses_this_month: 0,
      spent_this_month_usd: 0, monthly_cap_usd: 0, per_account_monthly: 5 },
    { name: "Something paid", provider: "meshy", paid: true, uses_this_month: 1,
      spent_this_month_usd: 0.6, monthly_cap_usd: 10, per_account_monthly: 5 },
  ],
};

describe("the admin dashboard's paid services", () => {
  const html = renderToStaticMarkup(createElement(Dashboard, { overview, errors: [], runs: [] }));
  const row = (name: string) => html.slice(html.indexOf(name), html.indexOf("</tr>", html.indexOf(name)));

  it("says whether each service is off, a free test, or paid", () => {
    expect(row("Rooms suggested from photos")).toContain(">Off<");
    expect(row("3D models from photos")).toContain("fixture (test, free)");
    expect(row("Something paid")).toContain(">meshy<");
  });

  it("shows this month's use against the caps", () => {
    const models = row("3D models from photos");
    expect(models).toContain(">2<");
    expect(models).toMatch(/\$1\.20/);
    expect(models).toMatch(/\$5\.00/);
    expect(models).toContain("3 a month");
  });
});
