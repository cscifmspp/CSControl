import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

type Props = { data: { name: string; value: number }[]; color: string; label: string; tall?: boolean }

export default function UsageBarChart({ data, color, label, tall = false }: Props) {
  return (
    <div className={`chart-wrap${tall ? ' chart-tall' : ''}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid stroke="#E8EEEC" vertical={false} />
          <XAxis
            dataKey="name"
            tickLine={false}
            axisLine={{ stroke: '#DCE3E0' }}
            tick={{ fill: '#718096', fontSize: 11, fontFamily: 'IBM Plex Sans, sans-serif' }}
          />
          <YAxis
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
            tick={{ fill: '#718096', fontSize: 11, fontFamily: 'IBM Plex Mono, monospace' }}
          />
          <Tooltip
            cursor={{ fill: '#F4F7F6' }}
            contentStyle={{
              border: '1px solid #DCE3E0',
              borderRadius: 4,
              background: '#FFFFFF',
              fontSize: 12,
              boxShadow: 'none',
            }}
          />
          <Bar dataKey="value" name={label} fill={color} radius={[2, 2, 0, 0]} maxBarSize={36} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
