import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine,
} from 'recharts';

const shortDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

// Running profit on a shared record: green above £0, red below, the same as the chart inside the app.
export default function ProfitChart({ timeline, formatValue }) {
  const data = timeline.map((p, i) => ({ ...p, i })); // numbered, so two bets on one date are two points
  const vals = data.map((p) => p.profit);
  // The line and the fill cover different heights, so each needs its own £0 point.
  const split = (top, low) => (top <= 0 ? 0 : low >= 0 ? 1 : top / (top - low));
  const line = split(Math.max(...vals), Math.min(...vals));
  const fill = split(Math.max(0, ...vals), Math.min(0, ...vals));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 8, right: 4, left: -12, bottom: 0 }}>
        <defs>
          <linearGradient id="shLine" x1="0" y1="0" x2="0" y2="1">
            <stop offset={line} stopColor="var(--win)" /><stop offset={line} stopColor="var(--loss)" />
          </linearGradient>
          <linearGradient id="shFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset={0} stopColor="var(--win)" stopOpacity={0.3} /><stop offset={fill} stopColor="var(--win)" stopOpacity={0.04} />
            <stop offset={fill} stopColor="var(--loss)" stopOpacity={0.04} /><stop offset={1} stopColor="var(--loss)" stopOpacity={0.3} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="var(--border)" strokeOpacity={0.55} vertical={false} />
        <XAxis dataKey="i" tickFormatter={(i) => shortDate(data[i]?.date)} stroke="var(--muted)" fontSize={11} tickLine={false} axisLine={false} minTickGap={40} />
        <YAxis stroke="var(--muted)" fontSize={11} tickLine={false} axisLine={false} width={46} />
        <Tooltip
          contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--text)', fontSize: 12 }}
          labelFormatter={(i) => shortDate(data[i]?.date)}
          formatter={(v) => [formatValue ? formatValue(v) : v, 'Profit']}
        />
        <ReferenceLine y={0} stroke="var(--text)" strokeOpacity={0.55} />
        <Area type="monotone" dataKey="profit" stroke="url(#shLine)" strokeWidth={2.25} fill="url(#shFill)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}
