/* Guest QR experience shell. Session, cart, ordering and request logic are carried over unchanged
   from the original single-file GuestMenu (same endpoints, headers, storage keys, idempotency rules).
   Screens live in sibling files; this file owns state and routing (/m/:qr/{cart,orders,seating,seating/reserve,rewards}). */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { api, newKey } from "../../lib/api";
import { useLang } from "../../lib/i18n";
import { tk } from "../../lib/format";
import { hasOptions, initialSel, toLine } from "../../components/ItemOptions";
import { makeCopy } from "./copy";
import { THEME_COLOR, glassMode, loadGuestFonts } from "./theme";
import { DIET, EMPTY_FILTER, applyFilter, classify, isFiltered, withDiscounts } from "./filters";
import { Ico } from "./icons";
import { GuestToastProvider, Sheet, Skeleton, Tick, useGuestToast } from "./kit";
import MenuScreen, { FilterBody } from "./MenuScreen";
import { ItemBody, ItemFoot, spiceGroup } from "./ItemSheet";
import CartScreen from "./CartScreen";
import OrdersScreen from "./OrdersScreen";
import ServiceBody from "./ServiceSheet";
import { Reserve, Seating } from "./SeatingScreen";
import { CardScreen, JoinPanel, JoinScreen } from "./RewardsScreen";
import { dishName } from "./parts";
import "./guest.css";

const ACTIVE = ["PLACED", "IN_PROGRESS", "PARTIALLY_READY"];

export default function GuestMenu() {
  return <GuestToastProvider><Guest /></GuestToastProvider>;
}

function Guest() {
  const { qr } = useParams();
  const loc = useLocation();
  const navigate = useNavigate();
  const { lang, setLang } = useLang();
  const c = useMemo(() => makeCopy(lang), [lang]);
  const toast = useGuestToast();

  const base = `/m/${qr}`;
  const rest = loc.pathname.slice(base.length).replace(/^\/|\/$/g, "");
  const screen = rest === "" ? "menu" : rest === "seating/reserve" ? "reserve" : ["cart", "orders", "seating", "rewards"].includes(rest) ? rest : "menu";
  const go = useCallback((s, opts) => navigate(s === "menu" ? base : `${base}/${s === "reserve" ? "seating/reserve" : s}`, opts), [navigate, base]);

  const [info, setInfo] = useState(null);
  const [fatal, setFatal] = useState(null);
  const [guest, setGuest] = useState(localStorage.getItem(`rnx_guest_${qr}`));
  const [closed, setClosed] = useState(null);
  const [sess, setSess] = useState(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState(EMPTY_FILTER);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [cart, setCart] = useState(() => JSON.parse(localStorage.getItem(`rnx_cart_${qr}`) || "[]"));
  const [sheet, setSheet] = useState(null); // { m, st, edit?: index }
  const sheetRef = useRef(null); // read inside closeSheet so its identity stays stable while typing
  sheetRef.current = sheet;
  const [attempted, setAttempted] = useState(false);
  const [placed, setPlaced] = useState(null);
  const [orderNote, setOrderNote] = useState("");
  const [idem, setIdem] = useState(newKey());
  const [busy, setBusy] = useState(false);
  const [join, setJoin] = useState(false);
  const [service, setService] = useState(null); // null | "menu" | "bill"
  const [requested, setRequested] = useState({});
  const [seating, setSeating] = useState(null);
  const [prefTable, setPrefTable] = useState(null);
  const pushedItem = useRef(false);
  const seenOrders = useRef(null); // order ids already known for this table
  const ownOrder = useRef(null); // the order this phone just placed (it navigates on its own)

  const custKey = info ? `rnx_cust_${info.restaurant.name}` : null;
  const custToken = custKey ? localStorage.getItem(custKey) : null;
  const H = useCallback((extra = {}) => ({ ...(guest && { "X-Guest-Token": guest }), ...(custToken && { "X-Customer-Token": custToken }), ...extra }), [guest, custToken]);
  const call = useCallback((path, opts = {}) => api(`/public${path}`, { auth: false, ...opts, headers: { ...H(), ...(opts.headers || {}) } }), [H]);

  useEffect(() => { loadGuestFonts(); }, []);
  useEffect(() => { localStorage.setItem(`rnx_cart_${qr}`, JSON.stringify(cart)); }, [cart, qr]);
  useEffect(() => { window.scrollTo(0, 0); }, [screen]);

  useEffect(() => { api(`/public/qr/${qr}`, { auth: false }).then((d) => setInfo(withDiscounts(d))).catch((e) => setFatal(e.message)); }, [qr]);
  const startSession = useCallback(async () => {
    if (!info) return;
    try {
      const ck = localStorage.getItem(`rnx_cust_${info.restaurant.name}`);
      const r = await api(`/public/qr/${qr}/session`, { method: "POST", auth: false, body: { restore_token: localStorage.getItem(`rnx_guest_${qr}`) },
        headers: ck ? { "X-Customer-Token": ck } : {} });
      localStorage.setItem(`rnx_guest_${qr}`, r.guest_token);
      setGuest(r.guest_token); setClosed(null);
    } catch (e) { setClosed(e.message); }
  }, [info, qr]);
  useEffect(() => { startSession(); }, [startSession]);

  const loadSession = useCallback(async () => {
    if (!guest) return;
    try { setSess(await call("/session")); }
    catch (e) { if (e.status === 401) { localStorage.removeItem(`rnx_guest_${qr}`); setGuest(null); startSession(); } }
  }, [guest, call, qr, startSession]);
  const loadSeating = useCallback(() => api(`/public/qr/${qr}/seating`, { auth: false }).then(setSeating).catch(() => {}), [qr]);
  // While the guest is waiting on a waiter (last 15 min), refresh faster so a waiter-placed order shows up quickly.
  const waiting = Object.values(requested).some((ts) => Date.now() - ts < 15 * 60000);
  useEffect(() => {
    loadSession(); loadSeating();
    const iv = setInterval(() => { if (document.visibilityState === "visible") { loadSession(); loadSeating(); } }, waiting ? 4000 : 10000);
    return () => clearInterval(iv);
  }, [loadSession, loadSeating, waiting]);

  // Re-link a saved rewards card to this table session (unchanged). The join invitation is no longer
  // a timed popup: it is offered after the first order is sent (see the "sent" sheet).
  useEffect(() => {
    if (!guest || !info || !sess) return;
    if (custToken && !sess.customer) call("/me/link", { method: "POST", body: {} }).then(loadSession).catch(() => localStorage.removeItem(custKey));
  }, [guest, info, sess?.customer, custToken]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- browser chrome follows the solid guest surface ---- */
  const glass = useMemo(() => glassMode(loc.search), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]') || Object.assign(document.head.appendChild(document.createElement("meta")), { name: "theme-color" });
    const prev = meta.content;
    meta.content = THEME_COLOR;
    document.documentElement.style.background = THEME_COLOR;
    document.body.style.background = THEME_COLOR;
    return () => { meta.content = prev; document.documentElement.style.background = ""; document.body.style.background = ""; };
  }, []);
  useEffect(() => { if (info) document.title = info.restaurant.name; }, [info]);

  /* ---- item sheet <-> ?item= (so the back button closes it) ---- */
  const itemsById = useMemo(() => Object.fromEntries((info?.menu.items || []).map((m) => [m.id, m])), [info]);
  const itemParam = new URLSearchParams(loc.search).get("item");
  useEffect(() => {
    if (!info) return;
    if (itemParam && !sheet && itemsById[itemParam]) setSheet({ m: itemsById[itemParam], st: initialSel(itemsById[itemParam]) });
    if (!itemParam && sheet && sheet.edit === undefined) setSheet(null);
  }, [itemParam, info]); // eslint-disable-line react-hooks/exhaustive-deps
  const withSearch = (mut) => { const sp = new URLSearchParams(loc.search); mut(sp); const s = sp.toString(); return `${loc.pathname}${s ? `?${s}` : ""}`; };
  const openItem = (m) => {
    setAttempted(false);
    setSheet({ m, st: initialSel(m) });
    pushedItem.current = true;
    navigate(withSearch((sp) => sp.set("item", m.id)));
  };
  const closeSheet = useCallback(() => {
    if (sheetRef.current?.edit !== undefined) { setSheet(null); return; }
    if (pushedItem.current) { pushedItem.current = false; navigate(-1); }
    else { setSheet(null); navigate(withSearch((sp) => sp.delete("item")), { replace: true }); }
  }, [navigate, loc.search, loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- derived ---- */
  const cartN = cart.reduce((a, l) => a + l.qty, 0);
  const sub = cart.reduce((a, l) => a + l.unit * l.qty, 0);
  const sc = info ? Math.round(sub * info.policy.service_charge_bp / 10000) : 0;
  const vat = info ? Math.round((sub + sc) * info.policy.vat_rate_bp / 10000) : 0;
  const canOrder = !closed && !!guest && sess && sess.table_state !== "CLOSED";
  const total = Math.round((sub + sc + vat) / 100) * 100;
  const plainLine = (m) => cart.find((l) => l.menu_item_id === m.id && !l.option_ids.length && !l.note);
  const cartPlainQty = (m) => plainLine(m)?.qty || 0;
  const cartQty = (m) => cart.filter((l) => l.menu_item_id === m.id).reduce((a, l) => a + l.qty, 0);
  const itemsByName = useMemo(() => Object.fromEntries((info?.menu.items || []).map((m) => [m.name_en, m])), [info]);
  const prepByName = useMemo(() => Object.fromEntries((info?.menu.items || []).map((m) => [m.name_en, m.prep_minutes || 0])), [info]);

  const quickAdd = (m) => {
    if (!m.is_available || !canOrder) return;
    if (hasOptions(m)) return openItem(m);
    const ex = plainLine(m);
    setCart(ex ? cart.map((l) => (l === ex ? { ...l, qty: l.qty + 1 } : l)) : [...cart, toLine(m, initialSel(m))]);
    if (!ex) toast(c("added", { name: dishName(m, lang) }));
  };
  const quickDec = (m) => {
    const ex = plainLine(m);
    if (!ex) return;
    setCart(ex.qty <= 1 ? cart.filter((l) => l !== ex) : cart.map((l) => (l === ex ? { ...l, qty: l.qty - 1 } : l)));
  };
  const place = async () => {
    setBusy(true);
    try {
      const r = await call("/orders", { method: "POST", headers: { "Idempotency-Key": idem }, body: {
        note: orderNote || null, lines: cart.map(({ menu_item_id, variant_id, option_ids, qty, note }) => ({ menu_item_id, variant_id, option_ids, qty, note })) } });
      ownOrder.current = r.order.id;
      setPlaced(r.order); setCart([]); setOrderNote(""); setIdem(newKey()); go("orders", { replace: true }); loadSession(); loadSeating();
    } catch (e) {
      toast(e.message, "err");
      if (e.code === "ITEM_SOLD_OUT") api(`/public/qr/${qr}`, { auth: false }).then((d) => setInfo(withDiscounts(d)));
    } finally { setBusy(false); }
  };
  // Add-to-order actions for the open dish: inline under the spice level when it has one, else in the sheet footer
  const sheetAdd = sheet && canOrder && sheet.m.is_available ? {
    editing: sheet.edit !== undefined,
    onAttempt: () => { setAttempted(true); document.querySelector(".gx-opt.is-missing, .gx-sheet .gx-opt")?.scrollIntoView({ block: "center", behavior: "smooth" }); },
    onAdd: () => {
      const line = toLine(sheet.m, sheet.st);
      if (sheet.edit !== undefined) setCart(cart.map((l, j) => (j === sheet.edit ? { ...line, key: l.key } : l)));
      else { setCart([...cart, line]); toast(c("added", { name: dishName(sheet.m, lang) })); }
      closeSheet();
    },
  } : null;
  const MSG = { CALL_WAITER: "waiterOnWay", TAKE_ORDER: "orderTakerOnWay", WATER: "waterOnWay", CLEAN_TABLE: "cleanOnWay", BILL_REQUEST: "billOnWay" };
  const request = async (type, note = null) => {
    const msg = c(MSG[type]);
    try {
      const r = await call("/requests", { method: "POST", body: { type, ...(note && { note }) } });
      setRequested((s) => ({ ...s, [type]: Date.now() }));
      toast(r.repeat_count > 1 ? c("reminded", { msg, n: r.repeat_count }) : msg);
      loadSession();
    } catch (e) { toast(e.message, "err"); throw e; }
  };
  const onJoined = (r) => {
    localStorage.setItem(custKey, r.customer_token); setJoin(false);
    setSess((s) => ({ ...(s || {}), customer: r.card }));
    toast(r.created ? c("cardIssued", { card: r.card.card_number, n: r.card.balance }) : c("welcomeBack", { n: r.card.balance }));
    loadSession();
  };

  // A waiter placed an order for this table from the POS → take the guest to Track order.
  useEffect(() => {
    const list = sess?.orders;
    if (!list) return;
    const ids = list.map((o) => String(o.id));
    if (seenOrders.current === null) { seenOrders.current = new Set(ids); return; }
    const fresh = list.filter((o) => !seenOrders.current.has(String(o.id)) && String(o.id) !== String(ownOrder.current));
    ids.forEach((id) => seenOrders.current.add(id));
    if (!fresh.length) return;
    setRequested((r) => { const { TAKE_ORDER, CALL_WAITER, ...rest } = r; return rest; }); // request answered
    setService(null);
    toast(c("waiterSentOrder", { no: fresh[fresh.length - 1].public_no.slice(-4) }));
    go("orders");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sess]);

  const root = { className: "gx2", "data-glass": glass, lang };
  if (fatal) return (
    <div {...root}>
      <main className="gx2-app"><div className="gx-empty tall"><p className="gx-empty-h">{fatal}</p><p>{c("fatalHelp")}</p></div></main>
    </div>
  );
  if (!info) return (
    <div {...root} aria-busy="true">
      <main className="gx2-app gx-skeleton" aria-label={c("loading")}>
        <Skeleton w="34%" h={12} /><Skeleton w="78%" h={34} style={{ marginTop: 12 }} /><Skeleton w="100%" h={48} style={{ marginTop: 22 }} />
        <div className="gx-grid" style={{ marginTop: 26 }}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} w="100%" h={236} />)}</div>
      </main>
    </div>
  );

  const myCard = sess?.customer;
  const orders = sess?.orders || [];
  const activeOrders = orders.filter((o) => ACTIVE.includes(o.status));
  const live = activeOrders.length ? {
    count: activeOrders.reduce((a, o) => a + o.items.filter((i) => i.status !== "CANCELLED").reduce((b, i) => b + i.qty, 0), 0),
    status: c(`ost_${activeOrders[activeOrders.length - 1].status}`),
  } : null;
  const placedEta = placed ? Math.max(0, ...(placed.items || []).map((i) => prepByName[i.name] ?? 0)) : 0;
  const showCartBar = cartN > 0 && !sheet && screen !== "cart" && screen !== "reserve";
  const navOn = (k) => (k === "seating" && screen === "reserve") || screen === k || (k === "orders" && screen === "cart");
  const branchName = (info.restaurant.branch || "").split("·").pop().trim();
  const cls = classify(info.menu);
  const filteredCount = applyFilter(info.menu.items, filter, cls).length;
  const NAV = [["menu", "menu"], ["orders", "orders"], ["seating", "seating"], ["rewards", "rewards"]];

  return (
    <div {...root}>
      <header className="gx-hdr">
        <div className="gx-hdr-in">
          <div className="gx-brand">
            <span className="gx-brand-name">{info.restaurant.name}</span>
            {branchName && <span className="gx-brand-tag">{branchName}</span>}
          </div>
          <div className="gx-hdr-act">
            {canOrder && <button type="button" className="gx-iconbtn" onClick={() => setService("menu")} aria-label={c("service")}><Ico k="bell" s={20} /></button>}
            <button type="button" className="gx-tablechip" onClick={() => go("seating")}><Ico k="seating" s={16} w={1.8} /><span>{c("tableN", { t: info.table.code })}</span></button>
          </div>
        </div>
      </header>
      <main className={`gx2-app ${showCartBar || screen === "cart" ? "has-bar" : ""}`} data-screen={screen}>
        {screen === "menu" && (
          <MenuScreen info={info} lang={lang} c={c} canOrder={canOrder} closedMsg={closed} live={live} onTrack={() => go("orders")}
            cartQty={cartQty} cartPlainQty={cartPlainQty} onOpen={openItem} onQuick={quickAdd} onDec={quickDec} q={q} setQ={setQ}
            filter={filter} setFilter={setFilter} onFilters={() => setFiltersOpen(true)} onLang={() => setLang(lang === "bn" ? "en" : "bn")} />
        )}
        {screen === "cart" && (
          <CartScreen cart={cart} setCart={setCart} lang={lang} c={c} sub={sub} sc={sc} vat={vat} total={total} info={info} itemsById={itemsById}
            orderNote={orderNote} setOrderNote={setOrderNote} myCard={myCard} onJoin={() => setJoin(true)} onBack={() => go("menu")}
            onEdit={(i) => { const l = cart[i]; const m = itemsById[l.menu_item_id]; if (m) { setAttempted(false); setSheet({ m, st: { ...(l._st || initialSel(m)), qty: l.qty }, edit: i }); } }} />
        )}
        {screen === "orders" && (
          <OrdersScreen orders={orders} bill={sess?.bill} lang={lang} c={c} info={info} canOrder={canOrder} prepByName={prepByName} itemsByName={itemsByName}
            onAssist={() => setService("menu")} onMenu={() => go("menu")} onService={(type) => (type === "BILL_REQUEST" ? setService("bill") : request(type).catch(() => {}))} />
        )}
        {screen === "seating" && <Seating data={seating} c={c} table={info.table} onPick={(tb) => { setPrefTable(tb.id); go("reserve"); }} onReserve={() => { setPrefTable(null); go("reserve"); }} />}
        {screen === "reserve" && <Reserve qr={qr} c={c} lang={lang} custToken={custToken} prefTable={prefTable} onBack={() => go("seating")} onDone={loadSeating} />}
        {screen === "rewards" && (myCard
          ? <CardScreen call={call} c={c} onBack={() => go("menu")} onLogout={() => { localStorage.removeItem(custKey); go("menu"); loadSession(); }} />
          : <JoinScreen call={call} c={c} restaurant={info.restaurant.name} disabled={!guest} onJoined={onJoined} />)}
      </main>

      {screen === "cart" && cart.length > 0 && (
        <div className="gx-bar-wrap">
          <button type="button" className="gx-cartbar is-send" data-testid="place-order" disabled={busy || !canOrder} onClick={place}>
            <span className="gx-cartbar-l">{busy ? c("sending") : c("placeOrder")}</span><span className="gx-cartbar-r">{tk(total)}</span>
          </button>
        </div>
      )}
      <div className="gx-bar-wrap" data-shown={showCartBar ? "" : undefined} aria-hidden={!showCartBar}>
        <button type="button" className="gx-cartbar" data-testid="cartbar" tabIndex={showCartBar ? 0 : -1} onClick={() => go("cart")}>
          <span className="gx-cartbar-n"><Tick v={cartN} /></span>
          <span className="gx-cartbar-l">{c("viewOrder")}</span>
          <span className="gx-cartbar-r"><Tick v={sub} format={tk} /></span>
          <Ico k="arrow" s={19} w={1.8} />
        </button>
      </div>

      {canOrder && (screen === "menu" || screen === "orders") && !sheet && !service && (
        <button type="button" className={`gx-fab ${showCartBar ? "is-lifted" : ""} ${waiting ? "is-waiting" : ""}`} data-testid="call-waiter"
          onClick={() => setService("menu")} aria-label={c("fabLabel")}>
          <Ico k="waiter" s={22} w={1.8} /><span>{c("fabLabel")}</span>
        </button>
      )}

      <nav className="gx-nav" aria-label="Guest">
        {NAV.map(([k, ic]) => (
          <button key={k} type="button" data-testid={`nav-${k}`} aria-current={navOn(k) ? "page" : undefined} onClick={() => go(k)}>
            <Ico k={ic} s={22} /><span>{c(`nav_${k}`)}</span>
            {k === "orders" && live && <i className="gx-nav-dot" aria-hidden="true" />}
          </button>
        ))}
      </nav>

      <Sheet open={!!sheet} onClose={closeSheet} label={sheet ? dishName(sheet.m, lang) : ""} closeLabel={c("close")} tall
        footer={sheetAdd && !spiceGroup(sheet.m) ? (
          <ItemFoot m={sheet.m} st={sheet.st} setSt={(st) => setSheet({ ...sheet, st })} c={c} {...sheetAdd} />
        ) : null}>
        {sheet && <ItemBody m={sheet.m} st={sheet.st} setSt={(st) => setSheet({ ...sheet, st })} lang={lang} c={c} canOrder={canOrder}
          closedMsg={closed} attempted={attempted} add={sheetAdd && spiceGroup(sheet.m) ? sheetAdd : null} />}
      </Sheet>

      <Sheet open={filtersOpen} onClose={() => setFiltersOpen(false)} label={c("filters")} closeLabel={c("close")}
        footer={<>
          <button type="button" className="gx-btn quiet" disabled={!isFiltered(filter)} onClick={() => setFilter(EMPTY_FILTER)}>{c("clearAll")}</button>
          <button type="button" className="gx-btn primary grow" data-testid="filters-apply" onClick={() => setFiltersOpen(false)}>
            {filteredCount === 0 ? c("showNone") : filteredCount === 1 ? c("showOne") : c("showN", { n: filteredCount })}</button>
        </>}>
        {filtersOpen && <FilterBody c={c} filter={filter} setFilter={setFilter} hasSets={info.menu.items.some(cls.isSet)}
          hasDeals={info.menu.items.some(cls.isDeal)} dietTags={DIET.filter((t) => info.menu.items.some((m) => m.tags.includes(t)))} />}
      </Sheet>

      <Sheet open={!!service} onClose={() => setService(null)} label={c("serviceTitle")} closeLabel={c("close")}>
        {service && <ServiceBody c={c} table={info.table.code} requested={requested} onRequest={request} confirmBill={service === "bill"} onDone={() => setService(null)} />}
      </Sheet>

      <Sheet open={!!placed} onClose={() => setPlaced(null)} label={c("sent")} closeLabel={c("close")}>
        {placed && (
          <div className="gx-sent">
            <span className="gx-done-mark"><Ico k="check" s={28} w={2} /></span>
            <h2 className="gx-sent-h">{c("sent")}</h2>
            <p className="gx-sent-sub">{c("sentSub", { no: placed.public_no.slice(-4), table: info.table.code })}</p>
            {placedEta > 0 && <p className="gx-sent-eta">{c("readyIn", { n: placedEta })}</p>}
            <button type="button" className="gx-btn primary" data-autofocus onClick={() => setPlaced(null)}>{c("trackOrder")}</button>
            {!myCard && <button type="button" className="gx-btn quiet" onClick={() => { setPlaced(null); sessionStorage.setItem(`rnx_join_seen_${qr}`, "1"); go("rewards"); }}>{c("earnPoints")}</button>}
          </div>
        )}
      </Sheet>

      <Sheet open={join && !myCard} onClose={() => setJoin(false)} label={c("joinTitle")} closeLabel={c("close")}>
        {join && !myCard && <JoinPanel call={call} c={c} compact onSkip={() => setJoin(false)} disabled={!guest} onJoined={onJoined} />}
      </Sheet>
    </div>
  );
}
