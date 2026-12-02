import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useTheme } from '@/contexts/ThemeContext'

// Paleta categórica validada (slots 1 e 2), com passos próprios para o tema escuro
const SERIES = {
  light: ['#2a78d6', '#eb6834'],
  dark: ['#3987e5', '#d95926'],
}

function useChartTheme() {
  const { theme } = useTheme()
  const dark = theme === 'dark'
  return {
    series: dark ? SERIES.dark : SERIES.light,
    grid: dark ? '#1e293b' : '#e2e8f0',
    axis: dark ? '#94a3b8' : '#64748b',
    tooltip: {
      contentStyle: {
        background: dark ? '#0f172a' : '#ffffff',
        border: `1px solid ${dark ? '#334155' : '#e2e8f0'}`,
        borderRadius: 8,
        fontSize: 12,
        color: dark ? '#f1f5f9' : '#0f172a',
      },
      cursor: { fill: dark ? 'rgba(148,163,184,0.08)' : 'rgba(100,116,139,0.08)' },
    },
  }
}

interface SeriesDef {
  key: string
  label: string
}

/** Colunas verticais agrupadas (ex.: abertas x concluídas por mês). */
export function ColumnChart({ data, xKey, series, height = 260 }: { data: Record<string, unknown>[]; xKey: string; series: SeriesDef[]; height?: number }) {
  const t = useChartTheme()
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }} barGap={2}>
        <CartesianGrid stroke={t.grid} vertical={false} />
        <XAxis dataKey={xKey} tick={{ fill: t.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
        <YAxis allowDecimals={false} tick={{ fill: t.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
        <Tooltip {...t.tooltip} />
        {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: t.axis }} />}
        {series.map((s, i) => (
          <Bar key={s.key} dataKey={s.key} name={s.label} fill={t.series[i]} radius={[4, 4, 0, 0]} maxBarSize={28} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Barras horizontais para rankings (setores, tipos, funcionários). */
export function RankChart({ data, labelKey, series, stacked }: { data: Record<string, unknown>[]; labelKey: string; series: SeriesDef[]; stacked?: boolean }) {
  const t = useChartTheme()
  const height = Math.max(120, data.length * 34 + (series.length > 1 ? 40 : 16))
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }} barGap={2}>
        <CartesianGrid stroke={t.grid} horizontal={false} />
        <XAxis type="number" allowDecimals={false} tick={{ fill: t.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
        <YAxis type="category" dataKey={labelKey} width={120} tick={{ fill: t.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
        <Tooltip {...t.tooltip} />
        {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: t.axis }} />}
        {series.map((s, i) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            name={s.label}
            fill={t.series[i]}
            stackId={stacked ? 'a' : undefined}
            radius={stacked ? (i === series.length - 1 ? [0, 4, 4, 0] : 0) : [0, 4, 4, 0]}
            maxBarSize={18}
            stroke={stacked ? (t.grid === '#1e293b' ? '#0f172a' : '#ffffff') : undefined}
            strokeWidth={stacked ? 2 : 0}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}
