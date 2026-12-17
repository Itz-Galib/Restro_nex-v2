import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { get } from "../lib/api";
import { dateShort, dayLabel, pct, tk0, todayDhaka } from "../lib/format";
import { Disclosure, ErrorBox, Kpi, PageHead, PageSkeleton, Thumb, useData, useToast } from "../components/ui";
import ZReport from "../components/ZReport";
import { useLang } from "../lib/i18n";
import { BarsChart, PaymentDonut, RankBars, TrendChart } from "../components/charts";

const PERIODS = [["7d", "period_7d"], ["30d", "period_30d"], ["90d", "period_90d"], ["month", "period_month"],
  ["last_month", "period_last_month"], ["custom", "period_custom"]];
const delta = (v, t) => (v === null || v === undefined ? t("no_earlier") : `${v >= 0 ? "↑" : "↓"} ${pct(v).replace("+", "")} ${t("vs_previous")}`);
const shiftDays = (iso, days) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

function bucket(daily, mode) {
  if (mode === "day") return daily.map((d) => ({ ...d, label: dayLabel(d.date) }));
  const out = new Map();
  daily.forEach((d) => {
    const dt = new Date(d.date + "T00:00:00");
    let key, label;
    if (mode === "week") { // weeks start on Saturday in Bangladesh
      const off = (dt.getDay() + 1) % 7;
      const s = new Date(dt); s.setDate(dt.getDate() - off);
      key = s.toISOString().slice(0, 10); label = `Wk ${s.getDate()}/${s.getMonth() + 1}`;
    } else { key = d.date.slice(0, 7); label = dt.toLocaleDateString("en-GB", { month: "short", year: "2-digit" }); }
    const r = out.get(key) || { label, net_paisa: 0, orders: 0, days: 0, cogs_paisa: 0, gross_profit_paisa: 0 };
    r.net_paisa += d.net_paisa; r.orders += d.orders; r.days += 1;
    r.cogs_paisa += d.cogs_paisa || 0; r.gross_profit_paisa += d.gross_profit_paisa || 0;
    out.set(key, r);
  });
  return [...out.values()];
}

export default function Sales() {
  const [params, setParams] = useSearchParams();
  const [z, setZ] = useState(null);
  const { t } = useLang();
  const toast = useToast();
  const period = params.get("period") || "30d";
  const start = params.get("start") || "";
  const end = params.get("end") || "";
  const custom = period === "custom";
  const today = todayDhaka();
  const defaultStart = shiftDays(today, -29);

  // A deep link or a stale bookmark that asks for a custom range must still get
  // concrete dates, otherwise the API would reject it and every date change
  // would start from an empty control. Reversed dates from an old link are
  // swapped so the two inputs and the report always agree.
  useEffect(() => {
    if (!custom) return;
    if (start && end && start <= end) return;
    const next = new URLSearchParams(params);
    next.set("period", "custom");
    const a = start || defaultStart, b = end || today;
    next.set("start", a <= b ? a : b);
    next.set("end", a <= b ? b : a);
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [custom, start, end]);

  const setPeriod = (p) => {
    const next = new URLSearchParams(params);
    next.set("period", p);
    if (p === "custom") {
      next.set("start", start || defaultStart);
      next.set("end", end || today);
    } else {
      next.delete("start"); next.delete("end");
    }
    setParams(next, { replace: true });
  };
  const setDate = (key, value) => {
    if (!value) return;
    const next = new URLSearchParams(params);
    next.set("period", "custom");
    next.set(key, value);
    const other = key === "start" ? next.get("end") : next.get("start");
    if (key === "start" && other && value > other) next.set("end", value);
    if (key === "end" && other && value < other) next.set("start", value);
    setParams(next, { replace: true });
  };

  const url = custom && start && end
    ? `/dashboard/sales?period=custom&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`
    : `/dashboard/sales?period=${encodeURIComponent(period)}`;
  const { data: d, error, loading } = useData(() => get(url), [period, start, end]);
  const gran = params.get("gran") || "day";
  const setGran = (g) => { const next = new URLSearchParams(params); if (g === "day") next.delete("gran"); else next.set("gran", g); setParams(next, { replace: true }); };
  const series = useMemo(() => (d ? bucket(d.daily, gran) : []), [d, gran]);
  const aov = useMemo(() => series.filter((s) => s.orders > 0).map((s) => ({ ...s, aov_paisa: Math.round(s.net_paisa / s.orders) })), [series]);

  return (
    <>
      <PageHead title={t("sales")} sub={t("sales_sub")}>
        <select className="inp" aria-label={t("period")} value={period} onChange={(e) => setPeriod(e.target.value)}>
          {PERIODS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
        </select>
        {custom && <>
          <label className="row" style={{ gap: 6 }}>
            <span className="small muted">{t("from")}</span>
            <input className="inp" type="date" aria-label={t("from")} value={start} max={end || today} onChange={(e) => setDate("start", e.target.value)} />
          </label>
          <label className="row" style={{ gap: 6 }}>
            <span className="small muted">{t("to")}</span>
            <input className="inp" type="date" aria-label={t("to")} value={end} min={start} max={today} onChange={(e) => setDate("end", e.target.value)} />
          </label>
        </>}
        <button className="btn" onClick={async () => { try { setZ(await get("/reports/z")); } catch (e) { toast(e.message, "err"); } }}>{t("z_report")}</button>
      </PageHead>
      {loading && !d ? <PageSkeleton /> : error ? <ErrorBox error={error} /> : <>
        <div className="small muted" style={{ marginTop: -12, marginBottom: 16 }}>{dateShort(d.period.start + "T06:00:00Z")} – {dateShort(d.period.end + "T06:00:00Z")} · {d.period.days} {t("days_word")}</div>
        <div className="kpi-row section" style={{ "--n": 5 }}>
          <Kpi l={t("net_revenue")} v={tk0(d.kpis.net_paisa)} d={delta(d.kpis.change.net, t)} cls={d.kpis.change.net >= 0 ? "up" : "down"} />
          <Kpi l={t("orders_word")} v={d.kpis.invoices.toLocaleString("en-IN")} d={delta(d.kpis.change.invoices, t)} cls={d.kpis.change.invoices >= 0 ? "up" : "down"} />
          <Kpi l={t("avg_order_value")} v={tk0(d.kpis.avg_ticket_paisa)} d={t("avg_order_sub")} />
          <Kpi l={t("gross_profit")} v={tk0(d.kpis.gross_profit_paisa)} d={t("food_cost_p", { p: d.kpis.food_cost_pct })} />
          <Kpi l={t("daily_average")} v={tk0(d.kpis.avg_daily_net_paisa)} d={d.kpis.best_day ? `${t("best_day")}: ${dayLabel(d.kpis.best_day.date)} · ${tk0(d.kpis.best_day.net_paisa)}` : ""} />
        </div>

        <div className="sales-charts section">
        <div className="card">
          <div className="hd"><h3>{t("revenue")}</h3><div className="sp" />
            <div className="seg">{[["day", "daily"], ["week", "weekly"], ["month", "monthly"]].map(([k, l]) => <button key={k} aria-pressed={gran === k} className={gran === k ? "on" : ""} onClick={() => setGran(k)}>{t(l)}</button>)}</div></div>
          <div className="bd">{gran === "day"
            ? <TrendChart data={series} name={t("net_revenue")} extra={(p) => `${p.orders} ${t("orders_lc")} · ${p.weekday}`} height={280} />
            : <BarsChart data={series} x="label" y="net_paisa" name={t("net_revenue")} height={280} highlight={false} extra={(p) => `${p.orders} ${t("orders_lc")} · ${p.days} ${t("days_word")}`} />}</div>
        </div>

        <div className="card">
          <div className="hd"><h3>{t("gross_profit")}</h3><div className="sp" /><span className="small muted">{t("gross_profit_sub")}</span></div>
          <div className="bd">{gran === "day"
            ? <TrendChart data={series} y="gross_profit_paisa" name={t("gross_profit")} color="var(--chart-secondary)" extra={(p) => `${t("food_cost")} ${tk0(p.cogs_paisa)}`} height={280} />
            : <BarsChart data={series} x="label" y="gross_profit_paisa" name={t("gross_profit")} color="var(--chart-secondary)" height={280} highlight={false} extra={(p) => `${t("food_cost")} ${tk0(p.cogs_paisa)}`} />}</div>
        </div>
        </div>

        <Disclosure title={t("more_charts")} className="section">
        <div className="grid g2 section">
          <div className="card"><div className="hd"><h3>{t("order_volume")}</h3><div className="sp" /><span className="small muted">{t("paid_bills_hint")}</span></div>
            <div className="bd"><BarsChart data={series} x="label" y="orders" name={t("orders_word")} fmt={(v) => v.toLocaleString("en-IN")} tickFmt={(v) => v} highlight={false} /></div></div>
          <div className="card"><div className="hd"><h3>{t("avg_order_value")}</h3><div className="sp" /><span className="small muted">{t("avg_order_sub")}</span></div>
            <div className="bd"><TrendChart data={aov} y="aov_paisa" name={t("per_order")} height={220} tickFmt={tk0} /></div></div>
        </div>

        <div className="grid g2 section">
          <div className="card"><div className="hd"><h3>{t("busiest_hours")}</h3><div className="sp" /><span className="small muted">{t("busiest_hint")}</span></div>
            <div className="bd"><BarsChart data={d.hourly.filter((h) => h.hour >= 10).map((h) => ({ ...h, label: h.hour > 12 ? `${h.hour - 12}pm` : `${h.hour}${h.hour === 12 ? "pm" : "am"}` }))} x="label" y="net_paisa" extra={(p) => `${p.orders} ${t("orders_lc")}`} /></div></div>
          <div className="card"><div className="hd"><h3>{t("avg_by_weekday")}</h3><div className="sp" /><span className="small muted">{t("week_starts_sat")}</span></div>
            <div className="bd"><BarsChart data={d.weekday} x="weekday" y="avg_net_paisa" name={t("avg_revenue")} /></div></div>
        </div>

        <div className="grid g3 section">
          <div className="card"><div className="hd"><h3>{t("categories_word")}</h3></div><div className="bd"><RankBars rows={d.categories} labelKey="category" valueKey="revenue_paisa" sub={(r) => `${r.qty} ${t("sold_word")}`} /></div></div>
          <div className="card"><div className="hd"><h3>{t("payment_methods")}</h3></div><div className="bd"><PaymentDonut data={d.payments} /></div></div>
          <div className="card"><div className="hd"><h3>{t("order_types")}</h3></div><div className="bd"><RankBars rows={d.channels} labelKey="channel" valueKey="net_paisa" sub={(r) => `${r.orders} ${t("orders_lc")}`} /></div></div>
        </div>
        </Disclosure>

        <div className="card section">
          <div className="hd"><h3>{t("top5_dishes")}</h3><div className="sp" /><span className="small muted">{t("top5_hint")}</span></div>
          <div className="table-wrap"><table className="t">
            <thead><tr><th style={{ width: 40 }}>#</th><th>{t("dish_word")}</th><th className="r">{t("sold_word")}</th><th className="r">{t("revenue")}</th><th className="r">{t("share_of_sales")}</th></tr></thead>
            <tbody>{d.top_items.map((it, i) => (
              <tr key={it.menu_item_id}><td className="muted num">{i + 1}</td>
                <td><div className="row" style={{ gap: 10 }}><Thumb src={it.image_url} w={160} className="r" style={{ width: 32, height: 32 }} /><span style={{ fontWeight: 500 }}>{it.name}</span></div></td>
                <td className="r num">{it.qty.toLocaleString("en-IN")}</td><td className="r num">{tk0(it.revenue_paisa)}</td>
                <td className="r num">{d.kpis.net_paisa ? ((100 * it.revenue_paisa) / d.kpis.net_paisa).toFixed(1) : 0}%</td></tr>))}
              {!d.top_items.length && <tr><td colSpan={5}><div className="empty">{t("no_sales_period")}</div></td></tr>}
            </tbody></table></div>
        </div>

        {d.bottom_items && (
          <div className="card section">
            <div className="hd"><h3>{t("least_sellers")}</h3><div className="sp" /><span className="small muted">{t("least_hint")}</span></div>
            <div className="table-wrap"><table className="t">
              <thead><tr><th style={{ width: 40 }}>#</th><th>{t("dish_word")}</th><th className="r">{t("sold_word")}</th><th className="r">{t("revenue")}</th></tr></thead>
              <tbody>{d.bottom_items.map((x, i) => (
                <tr key={x.menu_item_id}><td className="muted num">{i + 1}</td>
                  <td><div className="row" style={{ gap: 10 }}><Thumb src={x.image_url} w={160} className="r" style={{ width: 32, height: 32 }} /><span style={{ fontWeight: 500 }}>{x.name}</span>
                    {!x.is_available && <span className="badge b-da">{t("sold_out")}</span>}</div></td>
                  <td className={`r num ${x.qty === 0 ? "down" : ""}`}>{x.qty.toLocaleString("en-IN")}</td><td className="r num">{tk0(x.revenue_paisa)}</td></tr>))}
              </tbody></table></div>
          </div>
        )}
      </>}
      {z && <ZReport z={z} onClose={() => setZ(null)} />}
    </>
  );
}
