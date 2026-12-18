import Decimal from "decimal.js";
import { Hono, type Context } from "hono";
import { setCookie } from "hono/cookie";
import { raw } from "hono/html";
import { Ico } from "../components/icons.js";
import { ErrorPage, Layout } from "../components/layout.js";
import { addBlock, deleteBlock, deleteDay, getDay, getTotalSaldo, saveEntry, updateBlock, type BlockInput, type BlockRow } from "../db/queries.js";
import { dateLong, t, weekday as weekdayName } from "../lib/i18n.js";
import {dailySaldo, dayActual, dayActualHours, defaultTargetHours, localDate, formatBreak, formatHM, parseTimeInput } from "../lib/time.js";

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
export const hhmm = (t: string | null) => (t ? t.slice(0, 5) : "");
export const brkHHmm = (s: string) => {
  const m = Math.round(Number(s) * 60);
  return m > 0 ? `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}` : "";
};
export const num = (s: string) => (Number(s) === 0 ? "" : new Decimal(s).toString());
/** Only same-site paths, to avoid open redirects. */
const safeReturn = (r: unknown, fallback: string) => (typeof r === "string" && /^\/(?!\/)/.test(r) ? r : fallback);

const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const localIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const target = { "hx-target": "#block-editor", "hx-swap": "innerHTML" };

/** Day timeline: one bar, each block a clickable segment at its real clock position. */
const Timeline = ({ date, blocks }: { date: string; blocks: BlockRow[] }) => {
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const isToday = localIso(now) === date;
  // End may be past midnight (>1440) for blocks crossing it; running blocks have end=null.
  const segs = blocks.map((b) => {
    const s = mins(b.startTime);
    let e = b.endTime ? mins(b.endTime) : null;
    if (e !== null && e < s) e += 1440;
    return { b, s, e };
  });
  const ends = segs.map((x) => x.e ?? (isToday ? Math.max(nowMin, x.s + 15) : x.s + 60));
  const lo = segs.length ? Math.max(0, Math.floor(Math.min(...segs.map((x) => x.s)) / 60) * 60 - 60) : 360;
  const hi = segs.length ? Math.ceil(Math.max(...ends) / 60) * 60 + 60 : 1200;
  const span = hi - lo;
  const pct = (m: number) => (((m - lo) / span) * 100).toFixed(2);
  const step = span > 720 ? 120 : 60;
  const ticks = Array.from({ length: Math.floor(span / step) + 1 }, (_, i) => lo + i * step);
  return (
    <div class="mb-3">
      <div class="relative h-16 sm:h-14 rounded-box bg-base-300 overflow-hidden">
        {segs.map(({ b, s, e }) => {
          const end = e ?? (isToday ? Math.max(nowMin, s + 15) : hi);
          const m = Math.max(0, Math.round(end - s - Number(b.breakHours) * 60));
          const dur = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
          return (
            <button type="button" data-block={b.id} hx-get={`/day/${date}/block/${b.id}/edit`} {...target}
              hx-on--before-request={`if(document.querySelector('#block-editor form[hx-post$="/block/${b.id}"]')){event.preventDefault();htmx.ajax('GET','/day/${date}/block-form',{target:'#block-editor',swap:'innerHTML'})}`}
              class={`@container absolute top-1 bottom-1 rounded-field bg-primary text-primary-content text-xs px-1 overflow-hidden whitespace-nowrap hover:brightness-110 focus-visible:outline`}
              style={`left:${pct(s)}%;width:${pct(end - s + lo)}%;${e === null ? "background-image:repeating-linear-gradient(45deg,transparent 0 6px,rgb(255 255 255/.25) 6px 12px)" : ""}`}
              title={`${hhmm(b.startTime)} – ${e === null ? t("day.running") : hhmm(b.endTime)} · ${dur}${Number(b.breakHours) > 0 ? ` · ${t("day.breakShown", { h: formatBreak(b.breakHours) })}` : ""}`}>
              {/* Detail by segment width: range + duration, then duration only, then nothing. */}
              <span class="hidden @[9rem]:inline">{hhmm(b.startTime)}–{e === null ? <span data-running class="badge badge-warning badge-sm font-bold uppercase gap-1 align-middle"><span class="inline-block size-1.5 rounded-full bg-current animate-pulse" />{t("day.running")}</span> : hhmm(b.endTime)} · </span>
              <span class="hidden @[3rem]:inline font-semibold">{dur}</span>
              {Number(b.breakHours) > 0 && <span class="hidden @[14rem]:inline"> · {t("day.breakShown", { h: formatBreak(b.breakHours) })}</span>}
            </button>
          );
        })}
      </div>
      <div class="relative h-5 text-[11px] sm:text-xs tabular-nums opacity-60">
        {ticks.map((m, i) => <span class={`absolute ${i === 0 ? "" : i === ticks.length - 1 ? "-translate-x-full" : "-translate-x-1/2"}`} style={`left:${pct(m)}%`}>{String((m / 60) % 24).padStart(2, "0")}</span>)}
      </div>
    </div>
  );
};

// cq: reveal by editor width (container query) instead of viewport; 34rem = fields share one row, buttons wrap below; from 46rem everything fits on one row, so back to icon-only.
export const Lbl = ({ children, cq, keep }: { children: string; cq?: boolean; keep?: boolean }) => <span class={cq ? `hidden max-sm:inline @[34rem]:inline${keep ? "" : " @[46rem]:hidden"}` : "hidden sm:inline"}>{children}</span>;

/** One editor under the bar: new block (no id) or the selected segment. */
export const BlockEditor = ({ date, id, start = "", end = "", brk = "" }: { date: string; id?: string; start?: string; end?: string; brk?: string }) => (
  <form class="@container p-2 rounded-box bg-base-100 border border-base-300" hx-post={id ? `/day/${date}/block/${id}` : `/day/${date}/blocks`} oninput="const s=this.querySelector('[data-stop]');if(s){const m=this.end.value||this.brk.value!==this.brk.defaultValue||this.start.value!==this.start.defaultValue;s.classList.toggle('hidden',!!m);this.querySelector('[data-save]').classList.toggle('hidden',!m)}" hx-swap="none">
    {/* Highlight the bar being edited; the style disappears with the form. */}
    {id && <style>{raw(`[data-block="${id}"]{box-shadow:inset 0 0 0 3px light-dark(#0e7490,#facc15),inset 0 0 0 5px var(--color-base-100)}`)}</style>}
    <div class="flex flex-wrap items-end gap-2">
      <label class="floating-label flex-1 min-w-36">
        <span>{t("start")}</span>
        <div class="input input-md w-full relative">
          <input class="grow min-w-0 pr-12 max-sm:pr-16" placeholder={t("start")} type="time" name="start" value={start} required />
          <button type="button" class="btn btn-ghost btn-xs max-sm:btn-sm absolute right-9 top-1/2 -translate-y-1/2" onclick="this.form.start.value=new Date().toTimeString().slice(0,5);this.form.dispatchEvent(new Event('input'))">{t("now")}</button>
        </div>
      </label>
      <label class="floating-label flex-1 min-w-36">
        <span>{t("end")}</span>
        <div class="input input-md w-full relative">
          <input class="grow min-w-0 pr-12 max-sm:pr-16" placeholder={t("end")} type="time" name="end" value={end} />
          <button type="button" class="btn btn-ghost btn-xs max-sm:btn-sm absolute right-9 top-1/2 -translate-y-1/2" onclick="this.form.end.value=new Date().toTimeString().slice(0,5);this.form.dispatchEvent(new Event('input'))">{t("now")}</button>
        </div>
      </label>
      <label class="floating-label flex-1 min-w-52">
        <span>{t("breakH")}</span>
        <div class="input input-md w-full relative">
          <input class="grow min-w-0 pr-28 max-sm:pr-36" type="time" name="brk" value={brk} placeholder={t("breakH")} />
          <span class="absolute right-9 top-1/2 -translate-y-1/2 flex">
            {[["00:30", "30m"], ["01:00", "1h"]].map(([v, l]) => <button type="button" class="btn btn-ghost btn-xs max-sm:btn-sm" onclick={`this.form.brk.value='${v}';this.form.dispatchEvent(new Event('input'))`}>{l}</button>)}
          </span>
        </div>
      </label>
      <div class="flex gap-2 max-sm:gap-1 w-full sm:w-auto sm:ml-auto max-sm:[&>.btn]:flex-1 max-sm:[&>.btn]:min-w-0 max-sm:[&>.btn]:px-2">
        {id && <button type="button" class="btn btn-ghost btn-md text-error" hx-post={`/day/${date}/block/${id}/delete`} hx-confirm={t("day.confirmRemoveBlock")} hx-swap="none" aria-label={t("delete")} title={t("delete")}><Ico c="icon-[tabler--trash]" /><Lbl cq>{t("delete")}</Lbl></button>}
        {id && <button type="button" class="btn btn-ghost btn-md" hx-get={`/day/${date}/block-form`} {...target} aria-label={t("cancel")} title={t("cancel")}><Ico c="icon-[tabler--x]" /><Lbl cq>{t("cancel")}</Lbl></button>}
        {id && !end && <button type="button" data-stop class="btn btn-warning btn-md" onclick="this.form.end.value=new Date().toTimeString().slice(0,5);this.form.requestSubmit()" aria-label={t("day.stopBlock")} title={t("day.stopBlock")}><Ico c="icon-[tabler--clock-stop] animate-pulse motion-reduce:animate-none" /><Lbl cq>{t("day.stopBlock")}</Lbl></button>}
        {id ? <button data-save class={`btn btn-primary btn-md${end ? "" : " hidden"}`} aria-label={t("day.saveBlock")} title={t("day.saveBlock")}><Ico c="icon-[tabler--check]" /><Lbl cq>{t("day.saveBlock")}</Lbl></button> : <button class="btn btn-primary btn-md" onclick="const f=this.form;if(!f.start.value&&!f.end.value&&!f.brk.value)f.start.value=new Date().toTimeString().slice(0,5)" aria-label={t("day.addBlock")} title={t("day.addBlock")}><Ico c="icon-[tabler--clock-plus]" /><Lbl cq keep>{t("day.addBlock")}</Lbl></button>}
      </div>
    </div>
  </form>
);

/** Start of a new block = end of the last block, if set. */
const nextStart = (blocks: BlockRow[]) => hhmm(blocks.at(-1)?.endTime ?? null);

/** Timeline + always-visible editor; lives outside the day form. */
export const BlocksSection = ({ date, blocks }: { date: string; blocks: BlockRow[] }) => (
  <div>
    <p class="text-xs opacity-70 mb-1">{t("day.blocksHint")}</p>
    <Timeline date={date} blocks={blocks} />
    <div id="block-editor">{(() => {
      const r = blocks.find((b) => !b.endTime); // preselect the running block
      return r ? <BlockEditor date={date} id={r.id} start={hhmm(r.startTime)} end="" brk={brkHHmm(r.breakHours)} /> : <BlockEditor date={date} start={nextStart(blocks)} />;
    })()}</div>
  </div>
);

const parseBlock = (f: Record<string, unknown>): BlockInput | null => {
  const start = parseTimeInput(String(f.start ?? ""));
  const brk = parseTimeInput(String(f.brk ?? ""));
  if (!start || (String(f.brk ?? "").trim() && !brk)) return null;
  const [bh, bm] = (brk ?? "00:00").split(":").map(Number);
  return { start, end: parseTimeInput(String(f.end ?? "")), breakHours: String(+((bh! * 60 + bm!) / 60).toFixed(2)) };
};
/** Blocks are half-open [start,end); a missing end means open-ended. Midnight-crossing ends wrap by +24h. */
const span = (start: string, end: string | null): [number, number] => {
  const a = mins(start);
  const e = end ? mins(end) : Infinity;
  return [a, e < a ? e + 1440 : e];
};
const overlaps = (blocks: BlockRow[], b: BlockInput, exceptId?: string) => {
  const [s, e] = span(b.start, b.end);
  return blocks.some((x) => {
    if (x.id === exceptId) return false;
    const [xs, xe] = span(x.startTime, x.endTime);
    return s < xe && xs < e;
  });
};
const isId = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
/** Race fallback: Postgres exclusion_violation (23P01), possibly wrapped by drizzle in `cause`. */
const isOverlapErr = (e: any) => (e?.cause?.code ?? e?.code) === "23P01";
const refresh = (c: Context) => { c.header("HX-Refresh", "true"); return c.body(null, 204); };

export const dayRoutes = new Hono();

dayRoutes.get("/day/today", (c) => c.redirect(`/day/${localIso(new Date())}`, 302));

dayRoutes.get("/day/:date/block-form", async (c) => {
  const date = c.req.param("date");
  if (!isDate(date)) return c.text("", 400);
  return c.html(<BlockEditor date={date} start={nextStart((await getDay(date))?.blocks ?? [])} />);
});

dayRoutes.post("/day/:date/blocks", async (c) => {
  const date = c.req.param("date");
  const b = parseBlock(await c.req.parseBody());
  if (!isDate(date) || !b) return c.text(t("err.date"), 400);
  if (overlaps((await getDay(date))?.blocks ?? [], b)) return c.text(t("err.overlap"), 400);
  try { await addBlock(date, defaultTargetHours(date).toString(), b); } catch (e) { if (isOverlapErr(e)) return c.text(t("err.overlap"), 400); throw e; }
  return refresh(c);
});

dayRoutes.get("/day/:date/block/:id/edit", async (c) => {
  const date = c.req.param("date");
  const b = (isDate(date) ? ((await getDay(date))?.blocks ?? []) : []).find((x) => x.id === c.req.param("id"));
  if (!b) return c.text("", 404);
  return c.html(<BlockEditor date={date} id={b.id} start={hhmm(b.startTime)} end={hhmm(b.endTime)} brk={brkHHmm(b.breakHours)} />);
});

dayRoutes.post("/day/:date/block/:id", async (c) => {
  const b = parseBlock(await c.req.parseBody());
  if (!isId(c.req.param("id")) || !b) return c.text(t("err.date"), 400);
  const date = c.req.param("date");
  if (!isDate(date)) return c.text(t("err.date"), 400);
  if (overlaps((await getDay(date))?.blocks ?? [], b, c.req.param("id"))) return c.text(t("err.overlap"), 400);
  try { await updateBlock(c.req.param("id"), b); } catch (e) { if (isOverlapErr(e)) return c.text(t("err.overlap"), 400); throw e; }
  return refresh(c);
});

dayRoutes.post("/day/:date/block/:id/delete", async (c) => {
  if (!isId(c.req.param("id"))) return c.text("", 400);
  await deleteBlock(c.req.param("id"));
  return refresh(c);
});

const cls = (v: Decimal) => (v.gt(0) ? "text-success" : v.lt(0) ? "text-error" : "");
const LiveDesc = ({ v }: { v: Decimal }) => (
  <div class={`stat-desc ${cls(v)}`}>
    <span class="animate-pulse">●</span> {formatHM(v, true)} {t("dash.live")}
  </div>
);

/** The four stat tiles, shared by the dashboard and the full editor. `total` is the settled saldo up to this day. */
export const DayStats = ({ date, blocks, target, total, now }: { date: string; blocks: BlockRow[]; target: Decimal; total: Decimal; now: Date }) => {
  const live = date === localDate(now);
  const inputs = blocks.map((b) => ({ start: b.startTime, end: b.endTime, breakHours: b.breakHours }));
  // Running blocks count up to now on today, so the live lines move.
  const actual = dayActual(inputs, live, now) ?? new Decimal(0);
  const saldo = actual.minus(target);
  // Settled values count closed blocks only; a day with just a running block stays out (like the total).
  const isRunning = live && blocks.some((b) => !b.endTime);
  const hasClosed = blocks.some((b) => b.endTime);
  const closedSaldo = hasClosed ? dayActualHours(inputs.filter((b) => b.end))!.minus(target) : null;
  const liveTotal = total.minus(closedSaldo ?? 0).plus(saldo);
  const brk = blocks.reduce((s, b) => s.plus(b.breakHours), new Decimal(0));
  return (
    <div class="stats bg-base-200 w-full mb-4 max-sm:grid max-sm:grid-flow-row max-sm:grid-cols-2 max-sm:overflow-visible [&>.stat]:max-sm:border-0 [&>.stat:nth-child(n+3)]:max-sm:border-t [&>.stat:nth-child(n+3)]:max-sm:border-dashed [&>.stat:nth-child(n+3)]:max-sm:border-base-content/20">
      <div class="stat">
        <div class="stat-title">{t("dash.running")}</div>
        <div class={`stat-value text-2xl sm:text-3xl ${cls(total)}`}>{formatHM(total, true)}</div>
        {isRunning && <LiveDesc v={liveTotal} />}
      </div>
      <div class="stat">
        <div class="stat-title">{t("dash.todaySaldo")}</div>
        <div class={`stat-value text-2xl sm:text-3xl ${cls(closedSaldo ?? new Decimal(0))}`}>{closedSaldo ? formatHM(closedSaldo, true) : "—"}</div>
        {isRunning && <LiveDesc v={saldo} />}
      </div>
      <div class="stat">
        <div class="stat-title">{t("actual")}</div>
        <div class="stat-value text-2xl sm:text-3xl">{formatHM(actual)}</div>
      </div>
      <div class="stat">
        <div class="stat-title">{t("dash.todayBreak")}</div>
        <div class="stat-value text-2xl sm:text-3xl">{formatBreak(brk)}</div>
      </div>
    </div>
  );
};

dayRoutes.get("/day/:date", async (c) => {
  const date = c.req.param("date");
  if (!isDate(date)) return c.html(<ErrorPage message={t("err.date")} />, 400);
  const [day, total] = await Promise.all([getDay(date), getTotalSaldo(date)]);
  const target = day ? new Decimal(day.entry.targetHours) : defaultTargetHours(date);
  const blocks = day?.blocks ?? [];
  const now = new Date();
  const returnTo = c.req.query("from") === "dashboard" ? "/" : `/month/${date.slice(0, 7)}`;
  const weekday = weekdayName(new Date(`${date}T00:00:00Z`).getUTCDay(), "long");

  return c.html(
    <Layout title={dateLong(date)}>
      <div class="flex justify-between items-start gap-2 mb-4">
        <h1 class="text-xl sm:text-2xl font-bold">{weekday}, <span class="whitespace-nowrap">{dateLong(date)}</span></h1>
        {day && (
          <>
            <button type="button" class="btn btn-error btn-md" onclick="document.getElementById('delete-modal').showModal()">{t("delete")}</button>
            <dialog id="delete-modal" class="modal modal-bottom sm:modal-middle">
              <div class="modal-box">
                <h3 class="font-bold text-lg">{t("day.deleteTitle")}</h3>
                <p class="py-4">{t("day.deleteText", { date: dateLong(date) })}</p>
                <form method="post" action={`/day/${date}/delete`} class="modal-action">
                  <input type="hidden" name="return_to" value={returnTo} />
                  <button type="button" class="btn" onclick="this.closest('dialog').close()">{t("cancel")}</button>
                  <button class="btn btn-error">{t("delete")}</button>
                </form>
              </div>
              <form method="dialog" class="modal-backdrop"><button aria-label={t("close")}>{t("close")}</button></form>
            </dialog>
          </>
        )}
      </div>
      <DayStats date={date} blocks={blocks} target={target} total={total} now={now} />
      <div class="card bg-base-200 p-4 space-y-4">
        <BlocksSection date={date} blocks={blocks} />
        <form method="post" action={`/day/${date}`} class="space-y-3">
          <input type="hidden" name="return_to" value={returnTo} />
          <div class="flex flex-wrap gap-3">
            <label class="floating-label">
              <span>{t("day.targetHours")}</span>
              <input class="input input-md w-28" placeholder={t("day.targetHours")} type="number" inputmode="decimal" name="target_hours" value={target.toString()} step="0.5" min="0" max="24" />
            </label>
            <label class="floating-label flex-1 min-w-48">
              <span>{t("note")}</span>
              <textarea class="textarea textarea-md w-full" name="note" rows={1} placeholder={t("day.notePlaceholder")}>{day?.entry.note ?? ""}</textarea>
            </label>
          </div>
          <div class="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <a href={returnTo} class="btn btn-ghost btn-md">{t("cancel")}</a>
            <button class="btn btn-primary btn-md sm:px-10">{t("save")}</button>
          </div>
        </form>
      </div>
    </Layout>,
  );
});

dayRoutes.post("/day/:date", async (c) => {
  const date = c.req.param("date");
  if (!isDate(date)) return c.html(<ErrorPage message={t("err.date")} />, 400);
  const f = await c.req.parseBody();
  const target = Number(f.target_hours);
  if (!Number.isFinite(target) || target < 0 || target > 24) return c.html(<ErrorPage message={t("err.target")} />, 400);
  const note = typeof f.note === "string" && f.note.trim() ? f.note : null;
  await saveEntry(date, String(target), note);
  setCookie(c, "flash", t("flash.saved"), { path: "/", maxAge: 10 });
  return c.redirect(safeReturn(f.return_to, `/month/${date.slice(0, 7)}`), 303);
});

dayRoutes.post("/day/:date/delete", async (c) => {
  const date = c.req.param("date");
  if (!isDate(date)) return c.html(<ErrorPage message={t("err.date")} />, 400);
  const f = await c.req.parseBody();
  await deleteDay(date);
  setCookie(c, "flash", t("flash.deleted"), { path: "/", maxAge: 10 });
  return c.redirect(safeReturn(f.return_to, `/month/${date.slice(0, 7)}`), 303);
});
