import Decimal from "decimal.js";
import { Hono } from "hono";
import { Layout } from "../components/layout.js";
import { getDay, getRange, getTotalSaldo } from "../db/queries.js";
import { dateLong, t, weekday } from "../lib/i18n.js";
import {dailySaldo, dayActual, defaultTargetHours, formatHM } from "../lib/time.js";
import { Ico } from "../components/icons.js";
import { BlocksSection, DayStats, Lbl } from "./day.js";

// Local calendar date (server TZ), not UTC.
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const dashboardRoutes = new Hono();

dashboardRoutes.get("/", async (c) => {
  const now = new Date();
  const today = iso(now);
  const days = Array.from({ length: 7 }, (_, i) => iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)));
  const [total, todayDay, recent] = await Promise.all([getTotalSaldo(), getDay(today), getRange(days[6]!, today)]);
  const byDate = new Map(recent.map((d) => [d.entry.date, d]));
  const toBlocks = (d: { blocks: { startTime: string; endTime: string | null; breakHours: string }[] }) =>
    d.blocks.map((b) => ({ start: b.startTime, end: b.endTime, breakHours: b.breakHours }));

  const target = todayDay ? new Decimal(todayDay.entry.targetHours) : defaultTargetHours(today);
  const blocks = todayDay?.blocks ?? [];

  return c.html(
    <Layout title={t("nav.dashboard")} nav="/">
      <DayStats date={today} blocks={blocks} target={target} total={total} now={now} />

      <div class="card bg-base-200 p-3 sm:p-4 mb-4">
        <div class="flex flex-wrap justify-between gap-2 mb-2">
          <h2 class="font-semibold">{t("dash.today")} — {weekday(now.getDay(), "long")}, {dateLong(today)}</h2>
          <a class="btn btn-md" href={`/day/${today}?from=dashboard`} aria-label={t("dash.fullEditor")} title={t("dash.fullEditor")}><Ico c="icon-[tabler--arrows-maximize] sm:hidden" /><Lbl>{t("dash.fullEditor")}</Lbl></a>
        </div>
        <form method="post" action={`/day/${today}`}>
          <input type="hidden" name="return_to" value="/" />
          <div class="flex flex-wrap gap-3 items-center mb-3">
            <label class="floating-label">
              <span>{t("dash.targetH")}</span>
              <input class="input input-md w-28" placeholder={t("dash.targetH")} type="number" inputmode="decimal" name="target_hours" value={target.toString()} step="0.5" min="0" max="24" />
            </label>
            <button class="btn btn-primary btn-md" aria-label={t("save")} title={t("save")}><Ico c="icon-[tabler--device-floppy]" /><span>{t("save")}</span></button>
          </div>
          <input type="hidden" name="note" value={todayDay?.entry.note ?? ""} />
        </form>
        <div class="mt-4"><BlocksSection date={today} blocks={blocks} /></div>
      </div>

      <div class="card bg-base-200 p-3 sm:p-4">
        <h2 class="font-semibold mb-2">{t("dash.last7")}</h2>
        <div class="grid grid-cols-7 gap-1 text-center text-sm -mx-1 sm:mx-0">
          {[...days].reverse().map((date) => {
            const d = byDate.get(date);
            const tgt = d ? new Decimal(d.entry.targetHours) : defaultTargetHours(date);
            const act = d ? dayActual(toBlocks(d), date === today, now) : null;
            const saldo = d ? dailySaldo(act, tgt) : null;
            const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
            const brk = (d?.blocks ?? []).reduce((a, b) => a.plus(b.breakHours), new Decimal(0));
            const running = !!d?.blocks.some((b) => !b.endTime);
            return (
              <a
                href={`/day/${date}`}
                title={`${t("actual")} ${act ? formatHM(act) : "—"} · ${t("target")} ${formatHM(tgt)} · ${formatHM(brk)} ☕`}
                class={`block rounded px-0.5 py-1.5 sm:p-2 border ${d ? (saldo?.isNegative() ? "bg-[color-mix(in_oklab,var(--color-error)_14%,var(--color-base-100))] border-error" : saldo ? "bg-[color-mix(in_oklab,var(--color-success)_14%,var(--color-base-100))] border-success" : "bg-[color-mix(in_oklab,var(--color-warning)_16%,var(--color-base-100))] border-warning") : "bg-base-100 border-base-300"} ${wd === 0 || wd === 6 ? "opacity-60" : ""} ${date === today ? "ring-2 ring-accent" : ""}`}
              >
                <div class="text-xs opacity-60">{weekday(wd, "short")}</div>
                <div class="text-base font-bold mb-0.5">{Number(date.slice(8))}</div>
                <div class="text-[10px] sm:text-xs tabular-nums whitespace-nowrap tracking-tighter sm:tracking-normal">{running && <span class="animate-pulse">▶ </span>}{saldo ? formatHM(saldo, true) : "\u00a0"}</div>
                <div class="hidden sm:block text-xs opacity-70 h-4">{brk.gt(0) ? `☕ ${formatHM(brk)}` : ""}</div>
                {tgt.gt(0) && (
                  <div class="h-1 mt-1 rounded bg-base-300 overflow-hidden">
                    <div class={`h-full ${saldo && !saldo.isNegative() ? "bg-success" : "bg-primary"}`} style={`width:${Math.min(100, new Decimal(act ?? 0).div(tgt).times(100).toNumber())}%`} />
                  </div>
                )}
              </a>
            );
          })}
        </div>
      </div>
    </Layout>,
  );
});
