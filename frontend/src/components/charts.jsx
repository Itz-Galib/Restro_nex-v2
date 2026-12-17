import { useId } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { METHOD_LABEL, tk0, tkShort } from "../lib/format";
import { useLang } from "../lib/i18n";
import { Icon } from "./ui";

// One accent hue for single-series charts; neutrals for everything else. One y-axis per chart.
const C = { line: "var(--chart-primary)", grid: "#e9eef5", axis: "#627087" };
const axis = { stroke: C.axis, fontSize: 11, tickLine: false, axisLine: false };
const valueDomain = [(min) => Math.min(0, min), (max) => Math.max(1, max)];

function ChartFrame({ data, x, y, name, fmt, color, children }) {
  const { t } = useLang();
  if (!data.length) return <div className="chart-empty"><Icon k="rep" s={28} /><b>{t("chart_empty")}</b><span>{t("chart_empty_hint")}</span></div>;
  return <div className="chart-frame" style={{ "--series": color }}>
    <div className="chart-meta"><span className="chart-series"><i aria-hidden="true" />{name}</span><span>{data[0][x]}{data.length > 1 ? ` – ${data[data.length - 1][x]}` : ""}</span></div>
    {children}
    <details className="chart-data"><summary>{t("chart_view_data")}</summary><div className="table-wrap"><table className="t">
      <caption>{name}</caption><thead><tr><th>{t("chart_period")}</th><th className="r">{name}</th></tr></thead>
      <tbody>{data.map((row, i) => <tr key={i}><td>{row[x]}</td><td className="r num">{Number.isFinite(row[y]) ? fmt(row[y]) : "—"}</td></tr>)}</tbody>
    </table></div></details>
  </div>;
}

function Tip({ active, payload, label, fmt = tk0, extra, name }) {
  if (!active || !payload?.length) return null;
  const p = payload[0];
  return (
    <div className="rtip">
      <div className="tl">{label}</div>
      <div className="tv">{fmt(p.value)} <span className="muted" style={{ fontWeight: 400 }}>{name || p.name}</span></div>
      {extra && <div className="muted">{extra(p.payload)}</div>}
    </div>
  );
}

export function TrendChart({ data, x = "label", y = "net_paisa", name = "Net sales", height = 260, extra, fmt = tk0, tickFmt = tkShort, color = C.line }) {
  const gradient = `chart-${useId().replace(/:/g, "")}`;
  return (
    <ChartFrame data={data} x={x} y={y} name={name} fmt={fmt} color={color}>
    <div className="chart-wrap" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <AreaChart accessibilityLayer data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
          <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={.18} /><stop offset="100%" stopColor={color} stopOpacity={.01} /></linearGradient></defs>
          <CartesianGrid stroke={C.grid} vertical={false} strokeDasharray="3 4" />
          <XAxis dataKey={x} {...axis} minTickGap={28} tickMargin={10} />
          <YAxis {...axis} domain={valueDomain} tickFormatter={tickFmt} width={62} tickCount={5} />
          {data.some((d) => d[y] < 0) && <ReferenceLine y={0} stroke="#98a7bc" />}
          <Tooltip content={<Tip extra={extra} fmt={fmt} name={name} />} cursor={{ stroke: "#a8b8d1", strokeDasharray: "3 3" }} />
          <Area type="linear" dataKey={y} name={name} stroke={color} strokeWidth={2.5} fill={`url(#${gradient})`} isAnimationActive={false}
            dot={data.length === 1 ? { r: 4, fill: color } : false} activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2, fill: color }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
    </ChartFrame>
  );
}

export function BarsChart({ data, x, y, name = "Net sales", height = 220, fmt = tk0, highlight = true, extra, tickFmt, color = C.line }) {
  const max = Math.max(...data.map((d) => d[y] || 0));
  return (
    <ChartFrame data={data} x={x} y={y} name={name} fmt={fmt} color={color}>
    <div className="chart-wrap" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <BarChart accessibilityLayer data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }} barCategoryGap="25%">
          <CartesianGrid stroke={C.grid} vertical={false} strokeDasharray="3 4" />
          <XAxis dataKey={x} {...axis} interval="preserveStartEnd" minTickGap={24} tickMargin={10} />
          <YAxis {...axis} domain={valueDomain} tickFormatter={tickFmt || (fmt === tk0 ? tkShort : undefined)} width={62} tickCount={5} allowDecimals={false} />
          {data.some((d) => d[y] < 0) && <ReferenceLine y={0} stroke="#98a7bc" />}
          <Tooltip content={<Tip fmt={fmt} extra={extra} name={name} />} cursor={{ fill: "#f1f5fb" }} />
          <Bar dataKey={y} name={name} radius={[4, 4, 0, 0]} maxBarSize={34} isAnimationActive={false}>
            {data.map((d, i) => <Cell key={i} fill={color} fillOpacity={!highlight || d[y] === max ? 1 : .75} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
    </ChartFrame>
  );
}

/** Horizontal share bars: label, bar, value and % on every row (no colour-only encoding). */
export function ShareBars({ rows, labelKey, valueKey, sub, fmt = tk0 }) {
  const { t } = useLang();
  const total = rows.reduce((a, r) => a + r[valueKey], 0) || 1;
  const max = Math.max(...rows.map((r) => r[valueKey]), 1);
  if (!rows.length) return <div className="empty">{t("chart_empty")}</div>;
  return (
    <ul className="share-bars">
      {rows.map((r) => (
        <li key={r[labelKey]}>
          <div className="share-top">
            <span className="share-label">{r[labelKey]}</span>
            <span className="num share-value">{fmt(r[valueKey])}</span>
            <span className="num share-pct">{Math.round((100 * r[valueKey]) / total)}%</span>
          </div>
          {sub && <span className="share-sub">{sub(r)}</span>}
          <div className="bar" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, (100 * r[valueKey]) / max))}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

export function PaymentDonut({ data }) {
  return <ShareBars rows={data.map((d) => ({ ...d, name: METHOD_LABEL[d.method] || d.method }))} labelKey="name" valueKey="amount_paisa" sub={(r) => `${r.count} bills`} />;
}

export function RankBars({ rows, valueKey, labelKey, sub }) {
  return <ShareBars rows={rows} valueKey={valueKey} labelKey={labelKey} sub={sub} />;
}
