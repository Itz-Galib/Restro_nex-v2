import { createContext, Suspense, useContext, useEffect, useMemo, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useLang } from "../lib/i18n";
import { Icon, PageSkeleton, useNow, useToast } from "./ui";
import { soundOn, useTaskAlerts } from "./TaskAlerts";
import { get, getToken } from "../lib/api";
import { alertedOrders, connect, currentPrefs, disconnect, useAlertPrefs, useRealtime } from "../lib/realtime";
import { installUnlock, playAlert } from "../lib/alertSound";
import { SoundBanner, SoundGate, SoundMenu } from "./SoundControl";

/* Navigation. `k` is the route key used by App.jsx (/app/<k>) and `p` the permissions that unlock it —
   both are unchanged from the original; only grouping, order and labels are presentation. */
export const NAV = [
  { g: "g_work" },
  { to: "/app/dashboard", k: "dashboard", i: "dash", p: ["dashboard.view"], short: "nav_overview" },
  { to: "/app/waiter", k: "waiter", i: "waiter", p: ["tasks.use"], short: "nav_tasks" },
  { to: "/app/orders", k: "orders", i: "orders", p: ["orders.view"] },
  { to: "/app/pos", k: "pos", i: "pos", p: ["pos.use", "billing.collect"], short: "nav_pos" },
  { to: "/app/floor", k: "floor", i: "floor", p: ["floor.view"], short: "nav_tables" },
  { to: "/app/kitchen", k: "kitchen", i: "kds", p: ["kitchen.use"], short: "nav_kitchen" },
  { g: "g_manage" },
  { to: "/app/menu", k: "menu", i: "menu", p: ["menu.view"], short: "nav_menu" },
  { to: "/app/customers", k: "customers", i: "cust", p: ["customers.view"], short: "nav_customers" },
  { to: "/app/inventory", k: "inventory", i: "inv", p: ["inventory.view"], short: "nav_stock" },
  { g: "g_business" },
  { to: "/app/sales", k: "sales", i: "rep", p: ["reports.sales"], short: "nav_reports" },
  { to: "/app/finance", k: "finance", i: "fin", p: ["finance.view"], short: "nav_finance" },
  { to: "/app/insights", k: "insights", i: "ai", p: ["insights.use"] },
  { to: "/app/mailbox", k: "mailbox", i: "mail", p: ["mailbox.view"] },
  { g: "g_admin" },
  { to: "/app/staff", k: "staff", i: "staff", p: ["staff.manage"] },
  { to: "/app/settings", k: "settings", i: "set", p: ["settings.manage", "audit.view", "tasks.manage"] },
];

export const HOME = { dashboard: "/app/dashboard", pos: "/app/pos", waiter: "/app/waiter", kitchen: "/app/kitchen",
  floor: "/app/floor", inventory: "/app/inventory", finance: "/app/finance" };

// Owners: Overview on its own at the top, then Business, then the day-to-day sections.
const OWNER_ORDER = ["g_home", "g_business", "g_work", "g_manage", "g_admin"];
function navFor(roleKey) {
  if (roleKey !== "owner") return NAV;
  const sec = {};
  let cur;
  NAV.forEach((n) => { if (n.g) { cur = n.g; sec[cur] = []; } else sec[cur].push(n); });
  sec.g_home = sec.g_work.filter((n) => n.k === "dashboard");
  sec.g_work = sec.g_work.filter((n) => n.k !== "dashboard");
  return OWNER_ORDER.flatMap((g) => [{ g }, ...sec[g]]);
}

export function visibleNav(canAny, roleKey) {
  const items = navFor(roleKey).filter((n) => !n.hidden && (n.g || canAny(...n.p)));
  return items.filter((n, i) => !n.g || (items[i + 1] && !items[i + 1].g));
}

// Bottom bar on phones: the user's start page first, then the most-used workspace pages they can open.
const BAR_ORDER = ["waiter", "floor", "pos", "orders", "kitchen", "dashboard", "inventory", "finance", "menu", "sales", "customers"];
const OWNER_BAR = ["sales", "finance", "orders", "floor"];
function barItems(items, homeKey, roleKey) {
  const keys = items.filter((n) => !n.g).map((n) => n.k);
  const order = [homeKey, ...(roleKey === "owner" ? OWNER_BAR : []), ...BAR_ORDER].filter((k, i, a) => k && keys.includes(k) && a.indexOf(k) === i);
  return order.slice(0, 4).map((k) => items.find((n) => n.k === k));
}

const NAV_KEY = "rnx_nav"; // new key: sidebar collapsed + which groups are open
const readNav = () => { try { return JSON.parse(localStorage.getItem(NAV_KEY)) || {}; } catch { return {}; } };
const FOCUS_KEY = "rnx_kds_focus";

const ShellCtx = createContext({ focus: false, setFocus: () => {} });
export const useShell = () => useContext(ShellCtx);

const useMedia = (q) => {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [q]);
  return m;
};

export default function Layout() {
  const { me, canAny, logout } = useAuth();
  const { t, lang, setLang } = useLang();
  const saved = useMemo(readNav, []);
  const [collapsed, setCollapsed] = useState(saved.collapsed ?? (window.innerWidth > 760 && window.innerWidth <= 1100));
  const [openGroups, setOpenGroups] = useState(saved.open || {});
  const [mnav, setMnav] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [focusPref, setFocusPref] = useState(() => {
    const v = localStorage.getItem(FOCUS_KEY);
    return v === "1"; // full-screen kitchen is opt-in (Focus mode button); everyone starts with the sidebar
  });
  const mobile = useMedia("(max-width: 760px)");
  const now = useNow(30000);
  const nav = useNavigate();
  const location = useLocation();
  const menuButton = useRef(null);
  const sidebar = useRef(null);
  const startedAt = useRef(Date.now()); // this sign-in session, for reconnect catch-up (no old alerts replayed)

  const items = visibleNav(canAny, me.role.key);
  const toast = useToast();
  // Guest requests reach everyone who handles tasks (owner and manager too): toast + loud tone (≥3 s).
  const taskUser = canAny("tasks.use");
  const manager = canAny("tasks.manage", "settings.manage");
  const openTasks = useTaskAlerts({ enabled: taskUser, notify: true, userId: me.user.id, seeAll: manager,
    onNew: (fresh) => {
      fresh.forEach((x) => {
        const head = x.reassigned ? t("alert_reassigned") : x.repeat ? t("alert_again") : t("alert_new", { what: t(`tk_${x.type}`) });
        const who = x.assignee_name && String(x.assignee_id) !== String(me.user.id) ? ` → ${x.assignee_name}` : "";
        toast(`${head}${x.repeat || x.reassigned ? ` ${t(`tk_${x.type}`)}` : ""}${x.table ? ` · ${t("table_n", { t: x.table })}` : ""}`
          + `${who}${x.note ? ` — “${x.note}”` : ""}`, "warn");
      });
      if (soundOn()) playAlert("service");
    } });
  // New kitchen orders: the chef hears the bell on any page; others only while looking at the kitchen display.
  const prefs = useAlertPrefs();
  const kitchenEars = canAny("kitchen.use") && (me.role.home === "kitchen" || location.pathname === "/app/kitchen");
  useRealtime("order.new", (m) => {
    const o = m.order;
    if (alertedOrders.has(String(o.id))) return;
    alertedOrders.add(String(o.id));
    if (!kitchenEars || (prefs && prefs.kitchen === false)) return;
    const where = o.table ? t("table_n", { t: o.table }) : o.guest_label || t(`ch_${o.channel}`);
    toast(`${t("kds_new_order")} · ${where} · #${String(o.public_no).slice(-4)} · ${t("kds_items_n", { n: o.items })}`, "warn");
    if (soundOn()) playAlert("kitchen");
  });
  // Socket (re)connected after a drop/sleep: fetch the kitchen board once so tickets created while we were away still
  // ring. Tickets that predate this sign-in are skipped, and shared `alertedOrders` prevents a double ring.
  useRealtime("hello", () => {
    if (!kitchenEars) return;
    get("/kitchen").then((d) => {
      const fresh = (d.tickets || []).filter((tk) => tk.lane === "new"
        && !alertedOrders.has(String(tk.order_id))
        && (!tk.placed_at || Date.parse(tk.placed_at) > startedAt.current));
      fresh.forEach((tk) => alertedOrders.add(String(tk.order_id)));
      if (!fresh.length || (currentPrefs() && currentPrefs().kitchen === false)) return;
      const tk = fresh[0];
      const where = tk.table ? t("table_n", { t: tk.table }) : tk.guest_label || t(`ch_${tk.channel}`);
      toast(`${t("kds_new_order")} · ${where} · #${String(tk.public_no).slice(-4)} · ${t("kds_items_n", { n: tk.items?.length ?? 0 })}`
        + `${fresh.length > 1 ? ` +${fresh.length - 1}` : ""}`, "warn");
      if (soundOn()) playAlert("kitchen");
    }).catch(() => { /* offline: the kitchen poll still catches up */ });
  });
  // one real-time connection per signed-in staff member (alerts, kitchen tickets, manager switches)
  useEffect(() => { connect(getToken()); return () => disconnect(); }, [me.user.id]);
  useEffect(() => installUnlock(), []); // staff screens only: first tap/key press lets alert sounds play
  const alertUser = taskUser || canAny("kitchen.use");
  const frontline = alertUser && !manager; // waiter, chef: ask for the "enable sound" tap with a full-screen prompt
  const links = items.filter((n) => !n.g);
  const flat = links.length <= 6; // small roles: one simple list, no group headings
  const current = NAV.find((n) => n.to === location.pathname);
  const focus = focusPref && location.pathname === "/app/kitchen";
  const bar = barItems(items, me.role.home, me.role.key);
  const barHasCurrent = bar.some((n) => n.to === location.pathname);

  useEffect(() => { localStorage.setItem(NAV_KEY, JSON.stringify({ collapsed, open: openGroups })); }, [collapsed, openGroups]);
  useEffect(() => { setMnav(false); }, [location.pathname]);
  useEffect(() => {
    if (!mnav) return undefined;
    sidebar.current?.querySelector("a")?.focus();
    const keydown = (e) => {
      if (e.key === "Escape") { setMnav(false); menuButton.current?.focus(); }
      if (e.key === "Tab") {
        const nodes = [...(sidebar.current?.querySelectorAll("a, button, input") || [])].filter((el) => el.getClientRects().length && !el.disabled);
        const first = nodes?.[0], last = nodes?.[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [mnav]);
  useEffect(() => { if (!mobile) setMnav(false); }, [mobile]);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);

  const setFocus = (v) => { setFocusPref(v); localStorage.setItem(FOCUS_KEY, v ? "1" : "0"); };
  const initials = me.user.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const signOut = () => { logout(); nav("/login"); };

  // group sections: [{g, items:[...]}]
  const groups = [];
  items.forEach((n) => { if (n.g) groups.push({ g: n.g, items: [] }); else groups[groups.length - 1]?.items.push(n); });
  const fixedGroup = groups[0]?.g; // the first section is always open
  const isOpen = (grp) => grp.g === fixedGroup || (collapsed && !mobile) || grp.items.some((n) => n.to === location.pathname) || openGroups[grp.g] !== false;

  const link = (n) => (
    <NavLink key={n.to} to={n.to} aria-label={t(n.k)} title={collapsed && !mobile ? t(n.k) : undefined} className={({ isActive }) => (isActive ? "on" : "")}>
      <Icon k={n.i} /><span>{t(n.k)}</span>
    </NavLink>
  );

  return (
    <ShellCtx.Provider value={{ focus, setFocus, focusPref }}>
    <div className={`app ${collapsed && !mobile ? "collapsed" : ""} ${mnav ? "mnav" : ""} ${focus ? "focus" : ""} ${mobile && !focus ? "has-bar" : ""}`}>
      <a className="skip-link" href="#workspace-content">{t("skip_content")}</a>
      {mnav && <button className="nav-backdrop" aria-label={t("close_nav")} onClick={() => { setMnav(false); menuButton.current?.focus(); }} />}
      <aside ref={sidebar} id="primary-navigation" className="side" aria-label="Restaurant workspace" onClick={(e) => e.target.closest("a") && setMnav(false)}>
        <div className="brand"><div className="logo">R</div><div><b>RestoNex</b><small>{me.branch.name}</small></div></div>
        <button className="mobile-nav-close" onClick={() => { setMnav(false); menuButton.current?.focus(); }} aria-label={t("close_nav")}>×</button>
        <nav className="nav" aria-label={t("main_nav")}>
          {flat ? links.map(link) : groups.map((grp) => {
            const open = isOpen(grp);
            const collapsible = grp.g !== fixedGroup && (!collapsed || mobile);
            return (
              <div key={grp.g} className={`nav-grp ${open ? "open" : ""}`}>
                {collapsible
                  ? <button type="button" className="grp" aria-expanded={open} onClick={() => setOpenGroups({ ...openGroups, [grp.g]: !open })}>
                      <span>{t(grp.g)}</span><Icon k="chev" s={14} />
                    </button>
                  : grp.g === "g_home" ? null : <div className="grp">{t(grp.g)}</div>}
                {open && <div className="nav-items">{grp.items.map(link)}</div>}
              </div>
            );
          })}
        </nav>
        {!mobile && (
          <button type="button" className="side-toggle" aria-controls="primary-navigation" aria-expanded={!collapsed}
            aria-label={collapsed ? t("expand_nav") : t("collapse_nav")} title={collapsed ? t("expand_nav") : undefined} onClick={() => setCollapsed(!collapsed)}>
            <Icon k="panel" s={18} /><span>{t("collapse_nav")}</span><Icon k="chev" s={14} />
          </button>
        )}
        <div className="side-foot">
          <div className="avatar" aria-hidden="true">{initials}</div>
          <div className="who">
            <div className="who-n">{me.user.name}</div>
            <div className="small muted">{me.role.name}</div>
          </div>
          <button className="btn ghost sm" title={t("sign_out")} aria-label={t("sign_out")} onClick={signOut}><Icon k="out" s={16} /></button>
        </div>
      </aside>
      <div className="main" inert={mnav ? "" : undefined}>
        <header className="top">
          {mobile && (
            <button ref={menuButton} className="burger" aria-label={t("toggle_nav")} aria-controls="primary-navigation" aria-expanded={mnav} onClick={() => setMnav(!mnav)}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
            </button>
          )}
          <div className="workspace-title"><span>{current ? t(current.k) : me.tenant.name}</span><small>{me.tenant.name} · {me.branch.name}</small></div>
          <div className="sp" />
          {taskUser && (
            <NavLink to="/app/waiter" className={`task-bell ${openTasks ? "has" : ""}`} aria-label={t("open_tasks_n", { n: openTasks })} title={t("open_tasks_n", { n: openTasks })}>
              <Icon k="bell" s={18} />{openTasks > 0 && <span className="task-bell-n num">{openTasks > 99 ? "99+" : openTasks}</span>}
            </NavLink>
          )}
          {alertUser && <SoundMenu />}
          <span className={`pill connection ${online ? "ok" : "off"}`} role="status"><span className="dot" />{online ? t("online") : t("offline")}</span>
          <button className="lang-btn" onClick={() => setLang(lang === "en" ? "bn" : "en")} lang={lang === "en" ? "bn" : "en"}>{t("switch_lang")}</button>
          <span className="small muted num" id="clock" title="Asia/Dhaka (UTC+6)">
            {new Date(now).toLocaleString(lang === "bn" ? "bn-BD" : "en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" })}
          </span>
        </header>
        {!online && <div className="banner off" role="alert">{t("offline_banner")}</div>}
        {alertUser && !frontline && <SoundBanner />}
        <main className="content" id="workspace-content" tabIndex={-1}><div className="page"><Suspense fallback={<PageSkeleton />}><Outlet /></Suspense></div></main>
        {frontline && <SoundGate />}
        {mobile && !focus && (
          <nav className="bottom-bar" aria-label={t("main_nav")}>
            {bar.map((n) => (
              <NavLink key={n.to} to={n.to} className={({ isActive }) => (isActive ? "on" : "")}>
                <Icon k={n.i} s={20} /><span>{t(n.short || n.k)}</span>
              </NavLink>
            ))}
            {links.length > bar.length && (
              <button type="button" className={!barHasCurrent ? "on" : ""} aria-controls="primary-navigation" aria-expanded={mnav} onClick={() => setMnav(true)}>
                <Icon k="more" s={20} /><span>{t("nav_more")}</span>
              </button>
            )}
          </nav>
        )}
      </div>
    </div>
    </ShellCtx.Provider>
  );
}
