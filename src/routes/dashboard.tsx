import Decimal from "decimal.js";
import { Hono } from "hono";
import { Layout, SaldoBadge } from "../components/layout.js";
import { getDay, getRange, getTotalSaldo } from "../db/queries.js";
import { dateLong, dateShort, t, weekday } from "../lib/i18n.js";
import {dailySaldo, dayActualHours, defaultTargetHours, formatBreak, formatHM } from "../lib/time.js";
import { Ico } from "../components/icons.js";
import { BlocksSection, Lbl } from "./day.js";

// Local calendar date (server TZ), not UTC.
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const LiveDesc = ({ v }: { v: Decimal }) => (
  <div class={`stat-desc ${v.gt(0) ? "text-success" : v.lt(0) ? "text-error" : ""}`}>
    <span class="animate-pulse">●</span> {formatHM(v, true)} {t("dash.live")}
  </div>
);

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

  // Running blocks count up to now, so the stat is live.
  const nowT = `${now.getHours()}:${now.getMinutes()}:${now.getSeconds()}`;
  const todayActual = dayActualHours(toBlocks({ blocks }).map((b) => ({ ...b, end: b.end ?? nowT })));
  const todaySaldo = (todayActual ?? new Decimal(0)).minus(target);
  // Settled values count closed blocks only; a day with just a running block stays out (like the total).
  const isRunning = blocks.some((b) => !b.endTime);
  const closedActual = dayActualHours(toBlocks({ blocks: blocks.filter((b) => b.endTime) }).map((b) => ({ ...b })));
  const hasClosed = blocks.some((b) => b.endTime);
  const closedSaldo = hasClosed ? closedActual!.minus(target) : null;
  const liveTotal = total.minus(closedSaldo ?? 0).plus(todaySaldo);
  const todayBreak = blocks.reduce((s, b) => s.plus(b.breakHours), new Decimal(0));
  const cls = (v: Decimal) => (v.gt(0) ? "text-success" : v.lt(0) ? "text-error" : "");

  return c.html(
    <Layout title={t("nav.dashboard")} nav="/">
      <div class="stats bg-base-200 w-full mb-4">
        <div class="stat">
          <div class="stat-title">{t("dash.running")}</div>
          <div class={`stat-value ${total.gt(0) ? "text-success" : total.lt(0) ? "text-error" : ""}`}>{formatHM(total, true)}</div>
          {isRunning && <LiveDesc v={liveTotal} />}
        </div>
        <div class="stat">
          <div class="stat-title">{t("dash.todaySaldo")}</div>
          <div class={`stat-value ${cls(closedSaldo ?? new Decimal(0))}`}>{closedSaldo ? formatHM(closedSaldo, true) : "—"}</div>
          {isRunning && <LiveDesc v={todaySaldo} />}
        </div>
        <div class="stat">
          <div class="stat-title">{t("actual")}</div>
          <div class="stat-value">{formatHM(todayActual ?? new Decimal(0))}</div>
        </div>
        <div class="stat">
          <div class="stat-title">{t("dash.todayBreak")}</div>
          <div class="stat-value">{formatBreak(todayBreak)}</div>
        </div>
      </div>

      <div class="card bg-base-200 p-4 mb-4">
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
            <button class="btn btn-primary btn-md" aria-label={t("save")} title={t("save")}><Ico c="icon-[tabler--device-floppy] sm:hidden" /><Lbl>{t("save")}</Lbl></button>
          </div>
          <input type="hidden" name="note" value={todayDay?.entry.note ?? ""} />
        </form>
        <div class="mt-4"><BlocksSection date={today} blocks={blocks} /></div>
      </div>

      <div class="card bg-base-200 p-4">
        <h2 class="font-semibold mb-2">{t("dash.last7")}</h2>
        <div class="overflow-x-auto"><table class="table table-xs sm:table-sm">
          <thead><tr><th>{t("date")}</th><th class="text-right">{t("actual")}</th><th class="text-right">{t("target")}</th><th class="text-right">{t("saldo")}</th></tr></thead>
          <tbody>
            {days.map((date) => {
              const d = byDate.get(date);
              const t = d ? new Decimal(d.entry.targetHours) : defaultTargetHours(date);
              const a = d ? dayActualHours(toBlocks(d)) : null;
              const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
              return (
                <tr class={wd === 0 || wd === 6 ? "opacity-60" : ""}>
                  <td class="whitespace-nowrap"><a class="link" href={`/day/${date}`}>{weekday(wd, "short")} {dateShort(date)}</a></td>
                  <td class="text-right">{a ? formatHM(a) : "—"}</td>
                  <td class="text-right">{formatHM(t)}</td>
                  <td class="text-right">{d && dailySaldo(a, t) && <SaldoBadge value={dailySaldo(a, t)} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      </div>
    </Layout>,
  );
});
