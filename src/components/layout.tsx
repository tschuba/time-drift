import type { Child } from "hono/jsx";
import { readFileSync, statSync } from "node:fs";
import Decimal from "decimal.js";
import { Ico } from "./icons.js";
import { currentPath, lang, t } from "../lib/i18n.js";
import { formatHM } from "../lib/time.js";

// Cache-bust static assets by mtime, computed once at startup (rebuilt assets need a restart).
const ver = (f: string) => { try { return Math.floor(statSync(`public/${f}`).mtimeMs).toString(36); } catch { return "0"; } };
const CSS = `/static/css/app.css?v=${ver("css/app.css")}`;
const HTMX = `/static/js/htmx.min.js?v=${ver("js/htmx.min.js")}`;

// Read from package.json at startup (cwd-relative, like public/ above); release-please keeps it current.
export const VERSION: string = (() => { try { return JSON.parse(readFileSync("package.json", "utf8")).version; } catch { return "dev"; } })();

export const Layout = ({ title, nav, children }: { title: string; nav?: string; children?: Child }) => (
  <html lang={lang()}>
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
      {/* Apply a saved theme before first paint; without one, daisyUI follows prefers-color-scheme. */}
      <script dangerouslySetInnerHTML={{ __html: `try{var s=localStorage.getItem("theme");if(s)document.documentElement.dataset.theme=s}catch(e){}addEventListener("DOMContentLoaded",function(){var s="";try{s=localStorage.getItem("theme")||""}catch(e){}document.querySelectorAll("input[name=theme]").forEach(function(r){r.checked=r.value===s;r.onchange=function(){var d=document.documentElement;if(r.value)d.dataset.theme=r.value;else delete d.dataset.theme;try{r.value?localStorage.setItem("theme",r.value):localStorage.removeItem("theme")}catch(e){}document.getElementById("theme-pop").hidePopover()}})})` }} />
      <link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials" />
      <meta name="theme-color" content="#2563eb" />
      <link rel="apple-touch-icon" href="/static/icons/apple-touch-icon.png" />
      <title>{title} — Time Drift</title>
      <link rel="stylesheet" href={CSS} />
      <script src={HTMX} defer />
    </head>
    <body>
      <nav class="navbar relative bg-base-200 px-4 gap-x-2" aria-label={t("nav.label")}>
        <a href="/" class="font-bold text-lg flex-1 whitespace-nowrap">Time Drift</a>
        <ul id="nav-links" class="hidden sm:flex menu menu-horizontal menu-md gap-1 order-2">
          {[["/", t("nav.dashboard")], ["/month", t("nav.month")], ["/analytics", t("nav.analytics")], ["/history", t("nav.history")]].map(([href, text]) => (
            <li><a href={href} class={nav === href ? "menu-active" : ""} aria-current={nav === href ? "page" : undefined}>{text}</a></li>
          ))}
        </ul>
        <div class="order-3">
          <button type="button" id="theme-btn" popovertarget="theme-pop" style="anchor-name:--theme" class="btn btn-ghost btn-md sm:btn-sm" aria-label={t("settings.label")} title={t("settings.label")}>
            <Ico c="icon-[tabler--adjustments-horizontal]" />
          </button>
          <div id="theme-pop" popover="auto" style="position-anchor:--theme" class="dropdown dropdown-end mt-1 p-4 sm:p-3 bg-base-200 border border-base-300 rounded-box shadow-lg w-72 sm:w-64 max-w-[calc(100vw-1rem)] max-h-[calc(100dvh-5rem)] overflow-y-auto">
           <div class="flex flex-col gap-5 sm:gap-3">
            {/* Mobile only: version lives here because the footer is hidden below sm. */}
            <div class="sm:hidden flex items-center justify-between">
              <span class="font-bold">{t("settings.label")}</span>
              <a class="badge badge-outline badge-sm gap-1 relative before:absolute before:-inset-2 active:scale-95 transition" target="_blank" rel="noopener noreferrer" href={`https://github.com/tschuba/time-drift/releases/tag/v${VERSION}`} aria-label={`Release notes v${VERSION}`}>v{VERSION}<Ico c="icon-[tabler--external-link]" /></a>
            </div>
            <div class="text-xs font-semibold uppercase tracking-wide opacity-60">{t("theme.label")}</div>
            <div class="join w-full" role="radiogroup" aria-label={t("theme.label")}>
              {([["light", t("theme.light"), "icon-[tabler--sun]"], ["", t("theme.auto"), "icon-[tabler--device-desktop]"], ["dark", t("theme.dark"), "icon-[tabler--moon]"]]).map(([v, l, ic]) => (
                <label class="btn h-auto min-h-11 py-1.5 flex-1 flex-col gap-0.5 text-xs font-normal join-item has-checked:btn-primary" title={l}>
                  <input type="radio" name="theme" value={v} class="sr-only" aria-label={l} />
                  <Ico c={ic} />
                  {l}
                </label>
              ))}
            </div>
            <div class="divider my-0 max-sm:hidden" />
            <div class="text-xs font-semibold uppercase tracking-wide opacity-60">{t("lang.label")}</div>
            <div class="join w-full" role="group" aria-label={t("lang.label")}>
              {[["de", "Deutsch"], ["en", "English"]].map(([l, n]) => (
                <a class={`btn btn-md join-item flex-1 ${l === lang() ? "btn-primary" : ""}`} href={`/lang/${l}?next=${encodeURIComponent(currentPath())}`} hreflang={l} aria-current={l === lang() ? "true" : undefined}>{n}</a>
              ))}
            </div>
            <div class="sm:hidden -mx-4 -mb-4 min-h-11 flex items-center justify-center bg-base-300/50 text-[11px] opacity-80">
              © {new Date().getFullYear()} <a class="link inline-block py-2.5 px-1" target="_blank" rel="noopener noreferrer" href="https://github.com/tschuba">tschuba</a> · <a class="link inline-block py-2.5 px-1" target="_blank" rel="noopener noreferrer" href="https://github.com/tschuba/time-drift/blob/main/LICENSE">AGPL-3.0</a>
            </div>
           </div>
          </div>
        </div>
      </nav>
      <main class="max-w-4xl mx-auto p-3 pb-24 sm:p-4">{children}</main>
      <footer class="hidden sm:block text-center text-xs opacity-60 p-4">
        © {new Date().getFullYear()} <a class="link" target="_blank" rel="noopener noreferrer" href="https://github.com/tschuba">tschuba</a> · <a class="link" target="_blank" rel="noopener noreferrer" href="https://github.com/tschuba/time-drift/blob/main/LICENSE">AGPL-3.0</a> ·{" "}
        <a class="link" target="_blank" rel="noopener noreferrer" href={`https://github.com/tschuba/time-drift/releases/tag/v${VERSION}`}>v{VERSION}</a>
      </footer>
      <nav class="fixed inset-x-0 bottom-0 z-20 sm:hidden px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pointer-events-none" aria-label={t("nav.label")}>
       <div class="pointer-events-auto flex gap-1 p-1 rounded-2xl border border-base-300 bg-base-200/80 backdrop-blur-md shadow-lg">
        {[["/", t("nav.dashboard"), "icon-[tabler--layout-dashboard]"], ["/month", t("nav.month"), "icon-[tabler--calendar-month]"], ["/analytics", t("nav.analytics"), "icon-[tabler--chart-bar]"], ["/history", t("nav.history"), "icon-[tabler--history]"]].map(([href, text, ic]) => (
          <a href={href} class={`flex-1 flex flex-col items-center gap-0.5 py-1 text-[11px] transition-colors active:scale-95 ${nav === href ? "text-primary font-semibold" : "opacity-60"}`} aria-current={nav === href ? "page" : undefined}>
            <span class={`rounded-full px-5 py-1 transition-colors ${nav === href ? "bg-primary/15" : ""}`}><span class={`${ic} size-6 block`} aria-hidden="true" /></span>
            <span>{text}</span>
          </a>
        ))}
       </div>
      </nav>
      <div id="flash" class="toast toast-end mb-24 sm:mb-0" role="status" />
      {/* PWA: service worker; an expired Authentik session makes htmx requests fail cross-origin, so reload to reach the login. */}
      <script dangerouslySetInnerHTML={{ __html: `if("serviceWorker"in navigator)navigator.serviceWorker.register("/sw.js");addEventListener("htmx:sendError",function(){location.reload()})` }} />
      {/* One-shot flash message set by POST handlers; static string, no user input. */}
      {/* Running blocks: reload each minute unless a form field differs from its initial value. */}
      <script dangerouslySetInnerHTML={{ __html: `(function(){var d=function(){return[].some.call(document.querySelectorAll("main input,main select,main textarea"),function(e){return e.type==="checkbox"||e.type==="radio"?e.checked!==e.defaultChecked:e.value!==e.defaultValue})};var run=document.querySelector("[data-running]");if(navigator.setAppBadge&&(run||document.getElementById("block-editor")))(run?navigator.setAppBadge():navigator.clearAppBadge()).catch(function(){});if(run)setInterval(function(){if(!d()&&!document.hidden)location.reload()},60000)})()` }} />
      {/* htmx drops 4xx bodies by default; show them as an error toast (textContent, so no injection). */}
      <script dangerouslySetInnerHTML={{ __html: `addEventListener("htmx:beforeSwap",function(e){var x=e.detail.xhr;if(x.status<400||x.status>=500)return;e.detail.shouldSwap=false;var f=document.getElementById("flash");if(!f)return;f.innerHTML='<div class="alert alert-error"><span></span></div>';f.firstChild.firstChild.textContent=x.responseText;clearTimeout(f._t);f._t=setTimeout(function(){f.innerHTML=""},4000)})` }} />
      <script dangerouslySetInnerHTML={{ __html: `(function(){var m=document.cookie.match(/(?:^|; )flash=([^;]+)/);if(!m)return;document.cookie="flash=; path=/; max-age=0";var f=document.getElementById("flash");f.innerHTML='<div class="alert alert-success"><span></span></div>';f.firstChild.firstChild.textContent=decodeURIComponent(m[1]);setTimeout(function(){f.remove()},3000)})()` }} />
    </body>
  </html>
);

export const SaldoBadge = ({ value }: { value: Decimal | null }) => (
  <span class={`badge badge-sm sm:badge-md ${value?.gt(0) ? "badge-success" : value?.lt(0) ? "badge-error" : "badge-ghost"}`}>
    {value ? formatHM(value, true) : "—"}
  </span>
);

export const ErrorPage = ({ message, back = "/" }: { message: string; back?: string }) => (
  <Layout title={t("err.title")}>
    <div class="alert alert-error" role="alert"><span>{message}</span></div>
    <a class="btn btn-md mt-4" href={back}>{t("back")}</a>
  </Layout>
);
