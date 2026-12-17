import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { label } from "../lib/format";
import { useLang } from "../lib/i18n";

/* ---------- icons (from the prototype) ---------- */
const IC = {
  volume: '<path d="m11 4-6 5H2v6h3l6 5V4z"/><path d="M15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14"/>',
  dash: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/>',
  pos: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  orders: '<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 12h6M9 16h4"/>',
  floor: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  waiter: '<path d="M12 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  kds: '<path d="M4 4h16v12H4z"/><path d="M8 20h8M10 8h4M8 12h8"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  inv: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/>',
  fin: '<path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  rep: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  cust: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 6-10 7L2 6"/>',
  staff: '<path d="M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z"/><path d="m9 12 2 2 4-4"/>',
  set: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  cost: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8M8 10h2M14 10h2M8 14h2M14 14h2M8 18h8"/>',
  ai: '<rect x="9" y="2" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v4M8 21h8"/>',
  guest: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M10 18h4"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  panel: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  focus: '<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.6 12.4a1 1 0 0 0 1 .8h9.7a1 1 0 0 0 1-.8L21 7H6"/>',
  bill: '<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>',
};
export const Icon = ({ k, s = 18 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
    strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: IC[k] || "" }} />
);

/* ---------- toasts ---------- */
const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [list, setList] = useState([]);
  const push = useCallback((msg, kind = "ok") => {
    const id = Math.random();
    setList((l) => [...l.slice(-2), { id, msg, kind }]);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), kind === "err" ? 6000 : 3800);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts">
        {list.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <span className="ti">{t.kind === "err" ? "✕" : t.kind === "warn" ? "!" : "✓"}</span><span>{t.msg}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/* ---------- modal ---------- */
let modalSeq = 0;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
export function Modal({ title, onClose, children, footer, wide }) {
  const box = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [id] = useState(() => `mdl-${++modalSeq}`);
  useEffect(() => {
    const prev = document.activeElement;
    // first field (or the dialog itself) gets focus; Tab stays inside; focus returns to the opener on close
    const el = box.current;
    const first = el?.querySelector(".mb " + FOCUSABLE.split(", ").join(", .mb ")) || el;
    first?.focus({ preventScroll: true });
    const k = (e) => {
      if (!el || !el.isConnected) return;
      const stack = document.querySelectorAll(".ovl.on");
      if (stack[stack.length - 1] !== el.parentElement) return; // only the top-most dialog reacts
      if (e.key === "Escape") { e.stopPropagation(); close.current?.(); }
      if (e.key === "Tab") {
        const nodes = [...el.querySelectorAll(FOCUSABLE)].filter((n) => n.offsetParent !== null);
        if (!nodes.length) return;
        const a = nodes[0], b = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); }
        else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); }
      }
    };
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener("keydown", k); if (prev?.isConnected) prev.focus?.({ preventScroll: true }); };
  }, []);
  return (
    <div className="ovl on" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div ref={box} className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}>
        <div className="mh"><h2 id={id}>{title}</h2><button className="x" onClick={onClose} aria-label="Close">×</button></div>
        <div className="mb">{children}</div>
        {footer && <div className="mf">{footer}</div>}
      </div>
    </div>
  );
}

/* ---------- four-eyes manager PIN approval ---------- */
const ApprovalCtx = createContext(null);
export function ApprovalProvider({ children }) {
  const [req, setReq] = useState(null);
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const { t } = useLang();

  // run(fn): calls fn(null); if the server answers APPROVAL_REQUIRED, asks for a PIN and calls fn(pin).
  const run = useCallback(async (fn, reason) => {
    try {
      return await fn(null);
    } catch (e) {
      if (e.code !== "APPROVAL_REQUIRED") throw e;
      return new Promise((resolve, reject) => setReq({ fn, reason: reason || e.message, resolve, reject }));
    }
  }, []);

  const submit = async (p) => {
    setBusy(true);
    setErr("");
    try {
      const r = await req.fn(p);
      req.resolve(r);
      setReq(null);
      setPin("");
      toast(t("appr_ok"));
    } catch (e) {
      if (e.code === "APPROVAL_DENIED" || e.code === "APPROVAL_REQUIRED") {
        setErr(t("appr_bad"));
        setPin("");
      } else {
        req.reject(e);
        setReq(null);
        setPin("");
      }
    } finally {
      setBusy(false);
    }
  };
  const key = (k) => {
    if (busy) return;
    if (k === "C") return setPin("");
    if (k === "⌫") return setPin((p) => p.slice(0, -1));
    const np = (pin + k).slice(0, 6);
    setPin(np);
    if (np.length === 4) submit(np);
  };
  const cancel = () => {
    req.reject(Object.assign(new Error("Approval cancelled"), { code: "CANCELLED" }));
    setReq(null);
    setPin("");
    setErr("");
  };
  return (
    <ApprovalCtx.Provider value={run}>
      {children}
      {req && (
        <Modal title={t("appr_title")} onClose={cancel}>
          <p>{req.reason}</p>
          <p className="small muted">{t("appr_rule")}</p>
          <div className="dots">{[0, 1, 2, 3].map((i) => <i key={i} className={i < pin.length ? "f" : ""} />)}</div>
          <div className="pin">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, "C", 0, "⌫"].map((k) => <button key={k} type="button" aria-label={k === "⌫" ? "Delete digit" : k === "C" ? "Clear" : String(k)} onClick={() => key(String(k))}>{k}</button>)}
          </div>
          <div className="small" style={{ color: "var(--da)", textAlign: "center", marginTop: 8 }}>{err}{busy && <span className="spin" />}</div>
        </Modal>
      )}
    </ApprovalCtx.Provider>
  );
}
export const useApproval = () => useContext(ApprovalCtx);

/* ---------- small pieces ---------- */
const BADGE = {
  PLACED: "b-in", ACCEPTED: "b-in", PREPARING: "b-wa", READY: "b-ok", SERVED: "b-n", COLLECTED: "b-n", CANCELLED: "b-da",
  IN_PROGRESS: "b-wa", PARTIALLY_READY: "b-wa", FULFILLED: "b-ok", CLOSED: "b-n", OPEN: "b-n", ASSIGNED: "b-in",
  ACKNOWLEDGED: "b-p", COMPLETED: "b-ok", ESCALATED: "b-da", REASSIGNED: "b-wa", SENT: "b-ok", SIMULATED: "b-in",
  QUEUED: "b-wa", FAILED: "b-da", DRAFT: "b-n", APPROVED: "b-ok", SUBMITTED: "b-wa", REJECTED: "b-da",
  SEATED: "b-in", ACTIVE: "b-p", BILLING: "b-wa", SETTLED: "b-ok",
};
const STATUS_TEXT = { PLACED: "New", ACCEPTED: "Accepted", PREPARING: "Preparing", READY: "Ready", SERVED: "Served", COLLECTED: "Collected",
  CANCELLED: "Cancelled", IN_PROGRESS: "Preparing", PARTIALLY_READY: "Partly ready", FULFILLED: "Served", CLOSED: "Completed",
  ASSIGNED: "Assigned", ACKNOWLEDGED: "Acknowledged", COMPLETED: "Done", ESCALATED: "Escalated", REASSIGNED: "Reassigned",
  SIMULATED: "Simulated", QUEUED: "Queued", SUBMITTED: "Awaiting approval" };
export function Status({ s }) {
  const { lang, t } = useLang();
  const txt = lang === "bn" && t(`st_${s}`) !== `st_${s}` ? t(`st_${s}`) : STATUS_TEXT[s] || label(s);
  return <span className={`badge ${BADGE[s] || "b-n"}`}>{txt}</span>;
}
export const Badge = ({ kind = "n", children }) => <span className={`badge b-${kind}`}>{children}</span>;

export function Kpi({ l, v, d, cls = "", small }) {
  return (
    <div className="card kpi">
      <div className="l">{l}</div>
      <div className={`v num ${small ? "sm" : ""}`}>{v}</div>
      {d && <div className={`d ${cls}`}>{d}</div>}
    </div>
  );
}
export const Empty = ({ title, children }) => <div className="empty"><b>{title}</b>{children}</div>;
export const Loading = () => <div className="page-loading"><span className="spin" /></div>;
export const PageHead = ({ title, sub, children }) => (
  <div className="ph"><div><h1>{title}</h1>{sub && <div className="sub">{sub}</div>}</div><div className="sp" />{children && <div className="actions">{children}</div>}</div>
);

/** Dish photo with consistent cropping; asks the API for a right-sized copy. */
export function Thumb({ src, w = 320, className = "", style, alt = "" }) {
  const url = src && src.startsWith("/api/public/images/") ? `${src}?w=${w}` : src;
  return (
    <div className={`thumb ${className}`} style={style}>
      {url ? <img src={url} alt={alt} loading="lazy" /> : (
        <div className="ph-icon"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 11h18M5 11a7 7 0 0 1 14 0M4 15h16l-1 3H5z" /></svg></div>
      )}
    </div>
  );
}
/** Tabs: [key, label, optional count]. Real buttons with arrow-key movement. */
export function Tabs({ tabs, value, onChange, label: aria }) {
  const keys = (e, i) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = tabs[(i + d + tabs.length) % tabs.length][0];
    onChange(n);
    e.currentTarget.parentElement.querySelector(`[data-k="${n}"]`)?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={aria}>{tabs.map(([k, l, n], i) => (
      <button key={k} type="button" role="tab" data-k={k} aria-selected={value === k} tabIndex={value === k ? 0 : -1}
        className={value === k ? "on" : ""} onClick={() => onChange(k)} onKeyDown={(e) => keys(e, i)}>
        {l}{n ? <span className="tab-n num">{n}</span> : null}
      </button>))}
    </div>
  );
}

/** Secondary content that stays out of the way until asked for. */
export const Disclosure = ({ title, children, open, className = "" }) => (
  <details className={`disc ${className}`} open={open}>
    <summary><Icon k="chev" s={16} /><span>{title}</span></summary>
    <div className="disc-b">{children}</div>
  </details>
);

export const Skeleton = ({ h = 16, w = "100%", r }) => <span className="skel" style={{ height: h, width: w, borderRadius: r }} aria-hidden="true" />;
export const PageSkeleton = () => (
  <div className="page-skel" aria-busy="true" aria-label="Loading">
    <Skeleton h={30} w="40%" /><Skeleton h={14} w="60%" />
    <div className="page-skel-row"><Skeleton h={92} /><Skeleton h={92} /><Skeleton h={92} /></div>
    <Skeleton h={260} />
  </div>
);

/* ---------- in-app confirm / prompt (replaces window.confirm / window.prompt) ---------- */
const DialogCtx = createContext(null);
export function DialogProvider({ children }) {
  const [d, setD] = useState(null);
  const [vals, setVals] = useState({});
  const [miss, setMiss] = useState(false);
  const { t } = useLang();
  const open = useCallback((opts) => new Promise((resolve) => {
    setVals(Object.fromEntries((opts.fields || []).map((f) => [f.k, f.value ?? ""])));
    setMiss(false);
    setD({ ...opts, resolve });
  }), []);
  const api = useRef({
    confirm: (o) => open({ ...o, kind: "confirm" }),
    form: (o) => open({ ...o, kind: "form" }),
    prompt: (o) => open({ ...o, kind: "form", fields: [{ k: "v", label: o.label, placeholder: o.placeholder, value: o.value, required: o.required !== false, multiline: o.multiline }] })
      .then((r) => (r ? r.v : null)),
  }).current;
  const done = (r) => { d.resolve(r); setD(null); };
  const ok = () => {
    if (d.kind === "confirm") return done(true);
    if ((d.fields || []).some((f) => f.required && !String(vals[f.k] || "").trim())) return setMiss(true);
    done(Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, String(v).trim()])));
  };
  return (
    <DialogCtx.Provider value={api}>
      {children}
      {d && (
        <Modal title={d.title} onClose={() => done(d.kind === "confirm" ? false : null)}
          footer={<><button type="button" className="btn ghost" onClick={() => done(d.kind === "confirm" ? false : null)}>{d.cancelLabel || t("cancel")}</button>
            <button type="button" className={`btn pri ${d.danger ? "dan" : ""}`} onClick={ok}>{d.okLabel || t("confirm")}</button></>}>
          {d.body && <p style={{ marginTop: 0 }}>{d.body}</p>}
          {d.kind === "form" && (
            <form onSubmit={(e) => { e.preventDefault(); ok(); }}>
              {d.fields.map((f) => (
                <label key={f.k} className="field">{f.label}
                  {f.multiline
                    ? <textarea value={vals[f.k]} placeholder={f.placeholder} maxLength={f.max || 300} onChange={(e) => setVals({ ...vals, [f.k]: e.target.value })} />
                    : <input value={vals[f.k]} placeholder={f.placeholder} maxLength={f.max || 120} onChange={(e) => setVals({ ...vals, [f.k]: e.target.value })} />}
                  {miss && f.required && !String(vals[f.k] || "").trim() && <span className="hint err-t">{t("required_field")}</span>}
                </label>))}
              <button type="submit" hidden />
            </form>
          )}
        </Modal>
      )}
    </DialogCtx.Provider>
  );
}
export const useDialog = () => useContext(DialogCtx);
export const Switch = ({ on, onChange, title }) => (
  <button type="button" className={`sw ${on ? "on" : ""}`} onClick={() => onChange(!on)} aria-pressed={on} title={title} />
);

/* ---------- data hook with optional polling ---------- */
export function useData(fetcher, deps = [], { poll = 0 } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const fref = useRef(fetcher);
  fref.current = fetcher;
  const load = useCallback(async (quiet) => {
    if (!quiet) setLoading(true);
    try {
      setData(await fref.current());
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
    if (!poll) return undefined;
    const iv = setInterval(() => document.visibilityState === "visible" && load(true), poll);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { data, error, loading, reload: () => load(true), setData };
}

export function useNow(ms = 1000) {
  const [n, setN] = useState(Date.now());
  useEffect(() => {
    const iv = setInterval(() => setN(Date.now()), ms);
    return () => clearInterval(iv);
  }, [ms]);
  return n;
}

export const ErrorBox = ({ error, onRetry }) => (error ? <div className="errbox" role="alert"><span className="sp">{error.message}</span>{onRetry && <button type="button" className="btn sm" onClick={onRetry}>Try again</button>}</div> : null);

/* money input in taka (stores paisa) */
export function TakaInput({ value, onChange, ...rest }) {
  const [txt, setTxt] = useState(value != null ? String(value / 100) : "");
  useEffect(() => {
    if (value != null && Math.round(parseFloat(txt || "0") * 100) !== value) setTxt(String(value / 100));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input {...rest} inputMode="decimal" value={txt}
      onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, ""); setTxt(v); onChange(Math.round((parseFloat(v) || 0) * 100)); }} />
  );
}
