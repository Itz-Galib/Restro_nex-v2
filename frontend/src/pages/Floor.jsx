import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { get, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useLang } from "../lib/i18n";
import { dateTime, hhmm, since, tk, tk0 } from "../lib/format";
import { Badge, Disclosure, ErrorBox, Loading, Modal, PageHead, PageSkeleton, Status, useApproval, useData, useDialog, useNow, useToast } from "../components/ui";
import PayModal from "../components/PayModal";

const STATES = ["free", "seated", "dining", "billing", "cleaning"];
const KIND = { free: "n", seated: "in", dining: "p", billing: "wa", cleaning: "ok" };
const RES_KIND = { REQUESTED: "wa", CONFIRMED: "ok", SEATED: "n", CANCELLED: "da", NO_SHOW: "da" };
const dhakaDay = (iso) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });

export default function Floor() {
  const { t } = useLang();
  const { data, error, loading, reload } = useData(() => get("/floor"), [], { poll: 10000 });
  const res = useData(() => get("/floor/reservations?scope=upcoming"), [], { poll: 20000 });
  const [open, setOpen] = useState(null);
  const [qr, setQr] = useState(null);
  const now = useNow(30000);
  if (loading) return <PageSkeleton />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const counts = {};
  data.tables.forEach((x) => (counts[x.status] = (counts[x.status] || 0) + 1));
  const areas = [...data.areas, { id: null, name: "Other" }];
  const onKey = (e, x) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(x); } };

  return (
    <>
      <PageHead title={t("floor")} sub={t("floor_sub")}>
        <button type="button" className="btn" onClick={() => setQr("all")}>{t("print_qr")}</button>
      </PageHead>
      <Reservations res={res} tables={data.tables} onChange={() => { res.reload(); reload(); }} />
      <div className="legend-row" aria-label="Table status">
        {STATES.map((k) => <span key={k} className={`leg s-${k}`}><i />{t(`tbl_${k}`)} <b className="num">{counts[k] || 0}</b></span>)}
      </div>
      {areas.map((a) => {
        const ts = data.tables.filter((x) => (x.area_id || null) === a.id);
        if (!ts.length) return null;
        return (
          <section key={a.name} className="section" aria-label={a.name}>
            <h3 className="area-h">{a.name}</h3>
            <div className="floor">
              {ts.map((x) => {
                const soon = !x.session && soonFor(res.data, x.id);
                return (
                  <div key={x.id} className={`tbl s-${x.status}`} role="button" tabIndex={0} onClick={() => setOpen(x)} onKeyDown={(e) => onKey(e, x)}
                    aria-label={`${t("table_n", { t: x.code })}, ${t(`tbl_${x.status}`)}`}>
                    <div className="row"><span className="tn">{x.code}</span><span style={{ flex: 1 }} /><span className="small muted">{t("seats_n", { n: x.capacity })}</span></div>
                    <div><Badge kind={KIND[x.status]}>{t(`tbl_${x.status}`)}</Badge>{x.session?.opened_via === "QR" && <span className="tag" style={{ marginLeft: 6 }}>QR</span>}</div>
                    {soon && <div className="small" style={{ color: "var(--warn)", fontWeight: 500 }}>{t("reserved_at", { t: hhmm(soon.reserved_for), name: soon.guest_name })}</div>}
                    {x.session ? <>
                      <div className="small muted">{t("open")} {since(x.session.opened_at, now)} · {t("guests_n", { n: x.session.guests })}</div>
                      <div className="small"><b className="num">{tk0(x.session.bill_total_paisa)}</b>{x.session.pending_items ? ` · ${t("pending_items", { n: x.session.pending_items })}` : ""}{x.session.open_tasks ? ` · ${t("requests_n", { n: x.session.open_tasks })}` : ""}</div>
                    </> : <div className="small muted">{t("ready_guests")}</div>}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      {open && <TableModal t={open} tables={data.tables} onClose={() => setOpen(null)} reload={reload} showQr={() => setQr(open)} />}
      {qr && <QrModal tables={qr === "all" ? data.tables : [qr]} onClose={() => setQr(null)} />}
    </>
  );
}

const soonFor = (d, tableId) => {
  if (!d) return null;
  const now = Date.now();
  return d.reservations.find((r) => r.status === "CONFIRMED" && r.table?.id === tableId
    && new Date(r.reserved_for).getTime() - now < 2 * 3600e3 && new Date(r.reserved_for).getTime() - now > -30 * 60e3);
};

function Reservations({ res, tables, onChange }) {
  const { can } = useAuth();
  const { t } = useLang();
  const toast = useToast();
  const dlg = useDialog();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  const d = res.data;
  const manage = can("floor.manage");
  const act = async (r, status) => {
    setBusy(r.id);
    try { await post(`/floor/reservations/${r.id}/status`, { status }); toast(`${r.guest_name}: ${t(`res_${status}`).toLowerCase()}${status === "CONFIRMED" ? " — WhatsApp confirmation queued" : ""}`); onChange(); }
    catch (e) { toast(e.message, "err"); } finally { setBusy(null); }
  };
  const cancel = async (r) => { if (await dlg.confirm({ title: t("cancel_res"), body: t("cancel_res_q", { name: r.guest_name }), okLabel: t("cancel_res"), cancelLabel: t("back"), danger: true })) act(r, "CANCELLED"); };
  const actions = (r) => manage && <>
    {r.status === "REQUESTED" && <button type="button" className="btn sm pri" disabled={busy === r.id} onClick={() => act(r, "CONFIRMED")}>{t("confirm_res")}</button>}
    {r.status === "CONFIRMED" && <button type="button" className="btn sm pri" disabled={busy === r.id} onClick={() => act(r, "SEATED")}>{t("seat_now")}</button>}
    {r.status === "CONFIRMED" && <button type="button" className="btn sm ghost" disabled={busy === r.id} onClick={() => act(r, "NO_SHOW")}>{t("no_show")}</button>}
    {<button type="button" className="btn sm ghost danger-t" disabled={busy === r.id} onClick={() => cancel(r)}>{t("cancel")}</button>}
  </>;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
  const list = d?.reservations || [];
  const strip = list.filter((r) => ["REQUESTED", "CONFIRMED"].includes(r.status) && (dhakaDay(r.reserved_for) === today || r.status === "REQUESTED"));

  return (
    <section className="card section res-card" aria-labelledby="res-h">
      <div className="hd"><h3 id="res-h">{t("reservations")}</h3>{d?.pending > 0 && <Badge kind="wa">{t("to_confirm", { n: d.pending })}</Badge>}<div className="sp" />
        {manage && <button type="button" className="btn sm" onClick={() => setOpen(true)}>{t("new_res")}</button>}</div>
      {!d ? <div className="bd"><Loading /></div> : !list.length ? (
        <div className="empty"><b>{t("no_res")}</b>{t("no_res_sub")}</div>
      ) : (
        <>
          {strip.length > 0 && (
            <ul className="res-strip">
              {strip.map((r) => (
                <li key={r.id} className={`res-chip st-${r.status}`}>
                  <div className="rc-top"><b className="num">{hhmm(r.reserved_for)}</b><Badge kind={RES_KIND[r.status]}>{t(`res_${r.status}`)}</Badge></div>
                  <div className="rc-name">{r.guest_name} · {t("guests_n", { n: r.guests })}</div>
                  <div className="small muted">{r.table ? r.table.code : "—"}{dhakaDay(r.reserved_for) !== today ? ` · ${dateTime(r.reserved_for)}` : ""}</div>
                  <div className="rc-act">{actions(r)}</div>
                </li>
              ))}
            </ul>
          )}
          <Disclosure title={`${t("res_upcoming")} · ${list.length}`}>
            <div className="table-wrap"><table className="t"><thead><tr><th>When</th><th>Guest</th><th>Phone</th><th className="r">Party</th><th>{t("table")}</th><th>{t("col_status")}</th><th>Ref</th><th /></tr></thead><tbody>
              {list.map((r) => (
                <tr key={r.id}>
                  <td className="num strong" style={{ whiteSpace: "nowrap" }}>{dateTime(r.reserved_for)}</td>
                  <td>{r.guest_name}<div className="small muted">{r.source === "QR" ? "From table QR" : "Added by staff"}{r.note ? ` · ${r.note}` : ""}</div></td>
                  <td className="num"><a href={`tel:${r.phone}`}>{r.phone}</a></td>
                  <td className="r num">{r.guests}</td>
                  <td>{r.table ? `${r.table.code} · ${t("seats_n", { n: r.table.capacity })}` : "—"}</td>
                  <td><Badge kind={RES_KIND[r.status]}>{t(`res_${r.status}`)}</Badge></td>
                  <td className="num muted">{r.code}</td>
                  <td className="r" style={{ whiteSpace: "nowrap" }}>{actions(r)}</td>
                </tr>))}
            </tbody></table></div>
          </Disclosure>
        </>
      )}
      {open && <NewReservation tables={tables} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); onChange(); }} />}
    </section>
  );
}

function NewReservation({ tables, onClose, onSaved }) {
  const toast = useToast();
  const { t } = useLang();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
  const [f, setF] = useState(() => {
    // next bookable half-hour at least 30 minutes ahead (11:00–22:30), otherwise tomorrow at 13:00
    const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Dhaka" }));
    let m = Math.ceil((now.getHours() * 60 + now.getMinutes() + 30) / 30) * 30;
    let day = today;
    if (m > 22 * 60 + 30) { const x = new Date(now); x.setDate(now.getDate() + 1); day = x.toLocaleDateString("en-CA"); m = 13 * 60; }
    m = Math.max(m, 11 * 60);
    return { day, at: `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`, guests: 2, table_id: "", name: "", phone: "", note: "" };
  });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    try { await post("/floor/reservations", { ...f, guests: Number(f.guests), table_id: f.table_id || null, note: f.note || null }); toast("Reservation confirmed"); onSaved(); }
    catch (e) { toast(e.message, "err"); } finally { setBusy(false); }
  };
  return (
    <Modal title={t("new_res")} onClose={onClose} footer={<><button type="button" className="btn ghost" onClick={onClose}>{t("cancel")}</button><button type="button" className="btn pri" disabled={busy} onClick={save}>{busy ? t("saving") : t("save")}</button></>}>
      <div className="form-grid">
        <label className="field">Date<input type="date" value={f.day} min={today} onChange={set("day")} /></label>
        <label className="field">Time<input type="time" value={f.at} step={1800} onChange={set("at")} /><div className="hint">11:00 AM – 10:30 PM</div></label>
        <label className="field">Guests<input type="number" min={1} max={40} value={f.guests} onChange={set("guests")} /></label>
        <label className="field">{t("table")}<select value={f.table_id} onChange={set("table_id")}><option value="">Best available</option>{tables.filter((x) => x.capacity >= Number(f.guests)).map((x) => <option key={x.id} value={x.id}>{x.code} · {t("seats_n", { n: x.capacity })}</option>)}</select></label>
        <label className="field">Guest name<input value={f.name} onChange={set("name")} /></label>
        <label className="field">Mobile<input value={f.phone} onChange={set("phone")} placeholder="01XXXXXXXXX" inputMode="tel" /></label>
      </div>
      <label className="field">{t("note")}<input value={f.note} maxLength={200} onChange={set("note")} placeholder="e.g. birthday, high chair" /></label>
    </Modal>
  );
}

function TableModal({ t: tb, tables, onClose, reload, showQr }) {
  const { can } = useAuth();
  const { t } = useLang();
  const nav = useNavigate();
  const toast = useToast();
  const approve = useApproval();
  const dlg = useDialog();
  const [guests, setGuests] = useState(2);
  const [pay, setPay] = useState(false);
  const [move, setMove] = useState(false);
  const detail = useData(() => (tb.session ? get(`/floor/sessions/${tb.session.id}`) : Promise.resolve(null)), [tb.id]);
  const act = async (fn, msg) => {
    try { await fn(); toast(msg); reload(); onClose(); } catch (e) { if (e.code !== "CANCELLED") toast(e.message, "err"); }
  };

  if (pay) return <PayModal target={{ table_session_id: tb.session.id }} title={`Bill · ${tb.code}`} onClose={() => { setPay(false); onClose(); }} onDone={reload} />;
  if (!tb.session) {
    return (
      <Modal title={t("table_n", { t: tb.code })} onClose={onClose} footer={<>
        <button type="button" className="btn ghost" onClick={showQr}>{t("show_qr")}</button><span style={{ flex: 1 }} />
        {can("pos.use") && <button type="button" className="btn" onClick={() => nav(`/app/pos?table=${tb.id}`)}>{t("take_order")}</button>}
        {can("floor.manage") && <button type="button" className="btn pri" onClick={() => act(() => post(`/floor/tables/${tb.id}/open`, { guests }), `${tb.code} seated`)}>{t("seat_guests")}</button>}
      </>}>
        <p>{t("seats_n", { n: tb.capacity })}. Opening the table lets guests at it order from the QR code.</p>
        <label className="field">Guests<input type="number" min={1} max={50} value={guests} onChange={(e) => setGuests(+e.target.value)} /></label>
      </Modal>
    );
  }
  const d = detail.data;
  const s = tb.session;
  const unpaid = s.bill_total_paisa > 0 && !s.all_paid;
  const closeTable = () => act(async () => {
    let reason = null;
    if (unpaid) {
      reason = await dlg.prompt({ title: t("close_table"), label: t("close_unpaid_q", { t: tb.code, amt: tk(s.bill_total_paisa) }), okLabel: t("close_table"), multiline: true });
      if (!reason) throw Object.assign(new Error("cancelled"), { code: "CANCELLED" });
    }
    await approve((pin) => post(`/floor/sessions/${s.id}/close`, { reason, approver_pin: pin }), `Closing ${tb.code} unpaid needs manager approval.`);
  }, unpaid ? `${tb.code} closed (unpaid, recorded in audit)` : `${tb.code} is free`);

  return (
    <Modal wide title={`${t("table_n", { t: tb.code })} · ${t(`tbl_${tb.status}`)}`} onClose={onClose} footer={tb.status === "cleaning" ? (
      <button type="button" className="btn pri" onClick={closeTable}>{t("mark_clean")}</button>
    ) : <>
      {can("floor.manage") && <button type="button" className="btn dan" onClick={closeTable}>{t("close_table")}</button>}
      {can("floor.manage") && <button type="button" className="btn" onClick={() => setMove(true)}>{t("move")}</button>}
      <span style={{ flex: 1 }} />
      {can("pos.use") && <button type="button" className="btn" onClick={() => nav(`/app/pos?table=${tb.id}`)}>{t("add_order")}</button>}
      {can("billing.collect") && <button type="button" className="btn pri" disabled={!unpaid} onClick={() => setPay(true)}>{t("bill_pay")} · {tk(s.bill_total_paisa)}</button>}
    </>}>
      <div className="row w" style={{ marginBottom: 12 }}>
        <Badge kind="p">{t("open")} {since(s.opened_at)}</Badge><Badge kind="n">{t("guests_n", { n: s.guests })}</Badge>
        {d && <Badge kind="n">{d.qr_devices} phone(s) on QR</Badge>}
      </div>
      {!d ? <Loading /> : d.orders.length ? d.orders.map((o) => (
        <div key={o.id} className="card" style={{ padding: "10px 12px", marginBottom: 8 }}>
          <div className="row w"><b className="num">{o.public_no}</b><Badge kind="n">{t(`ch_${o.channel}`)}</Badge><span style={{ flex: 1 }} />{o.is_paid && <Badge kind="ok">{t("paid")}</Badge>}<Status s={o.status} /></div>
          {o.items.map((i) => <div key={i.id} className="row small" style={{ marginTop: 6 }}><span style={{ flex: 1 }}>{i.qty}× {i.name}{i.detail && <span className="muted"> · {i.detail}</span>}</span><span className="num muted" style={{ marginRight: 8 }}>{tk(i.line_total_paisa)}</span><Status s={i.status} /></div>)}
        </div>)) : <div className="empty small">No orders yet.</div>}
      {move && (
        <Modal title={`${t("move")} ${tb.code}`} onClose={() => setMove(false)}>
          <p className="small muted">Orders, the bill and guest phones move together.</p>
          <div className="chips">{tables.filter((x) => x.status === "free").map((x) => (
            <button key={x.id} type="button" className="chip" onClick={() => act(() => post(`/floor/sessions/${s.id}/move`, { to_table_id: x.id }), `Moved to ${x.code}`)}>{x.code}</button>))}</div>
        </Modal>
      )}
    </Modal>
  );
}

export function QrModal({ tables, onClose }) {
  const { me } = useAuth();
  const { t } = useLang();
  return (
    <Modal wide title="Table QR codes" onClose={onClose} footer={<><button type="button" className="btn" onClick={onClose}>{t("close")}</button><button type="button" className="btn pri" onClick={() => window.print()}>{t("print")}</button></>}>
      <p className="small muted no-print">Stick one on each table. Guests scan to see the menu, order, call a waiter and join your rewards card. If a code is photographed and misused, replace it in Settings → Tables.</p>
      <div className="grid g3 qr-grid">
        {tables.map((x) => (
          <div key={x.id} className="qr-card">
            <div style={{ fontWeight: 700, fontSize: 18 }}>{me.tenant.name}</div>
            <div className="small muted" style={{ marginBottom: 8 }}>Scan to order · স্ক্যান করে অর্ডার দিন</div>
            <QRCodeSVG value={x.qr_url} size={150} level="M" fgColor="#172238" marginSize={4} />
            <div style={{ fontSize: 22, fontWeight: 700, marginTop: 6 }}>Table {x.code}</div>
            <div className="small muted" style={{ wordBreak: "break-all" }}>{x.qr_url}</div>
          </div>))}
      </div>
    </Modal>
  );
}
