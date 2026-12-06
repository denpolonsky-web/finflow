import { useMemo } from 'react'
import {
  Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { CategoryIcon } from '../ui/CategoryIcon'
import { ChartTooltip } from '../ui/ChartTooltip'
import { Segmented } from '../ui/Segmented'
import { Card, Empty } from './Card'
import { AXIS_TICK, CURSOR_FILL, moneyPoints, shortMoney, type ViewCtx } from './types'
import { formatMoney, plural } from '../../utils/format'
import { buildReport, keyOf, type GroupBy, type Metric, type ReportRow } from '../../utils/report'
import { statsOnly } from '../../utils/analytics'
import { rootCategoryId } from '../../db/categories'

interface Props extends ViewCtx {
  groupBy: GroupBy
  metric: Metric
  /** заголовок карточки с общей суммой */
  totalLabel: string
  /** значок строки — есть только у категорий */
  icons?: boolean
  /** раскладка по дням недели: порядок задан, круговая диаграмма бессмысленна */
  forceBars?: boolean
}

/**
 * Любая раскладка «по чему-то»: категории, счета, источники дохода, дни недели.
 *
 * Разделы отличаются только разрезом и показателем, поэтому экран один.
 * Главное здесь — ОБЩАЯ СУММА сверху: раньше раздел «Категории» показывал
 * диаграмму и проценты, а от чего эти проценты — приходилось складывать в уме.
 *
 * Провалиться можно и в сектор диаграммы, и в строку списка: оба ведут в одни
 * и те же операции, разложенные по дням.
 */
export function BreakdownView(props: Props) {
  const { txs, prevTxs, maps, colors, modes, setMode, range, drill, groupBy, metric, totalLabel, icons, forceBars } = props

  const stats = useMemo(() => statsOnly(txs), [txs])
  const rows = useMemo(
    () => buildReport(stats, groupBy, metric, maps, statsOnly(prevTxs)),
    [stats, prevTxs, groupBy, metric, maps],
  )

  /**
   * Подкатегории внутри раздела: «Магнит» и «Пятёрочка» внутри «Продуктов».
   * Разрез «Категория» сворачивает операции к разделу (`keyOf`), и без этой
   * раскладки конкретика пропадала бы совсем — а она и есть то, ради чего
   * магазины заводятся отдельно.
   *
   * Доля считается ОТ РАЗДЕЛА, а не от всех расходов: «Магнит — 60%» должно
   * читаться как «60% продуктовых трат». Сумма долей меньше 100%, если часть
   * операций заведена прямо на раздел, — так и должно быть.
   */
  const kids = useMemo(() => {
    const m = new Map<string, ReportRow[]>()
    if (groupBy !== 'category') return m
    for (const r of rows) {
      const inside = stats.filter(t => t.categoryId !== r.key && rootCategoryId(t.categoryId) === r.key)
      if (!inside.length) continue
      const sub = buildReport(inside, 'subcategory', metric, maps)
        .map(s => ({ ...s, share: r.value !== 0 ? (Math.abs(s.value) / Math.abs(r.value)) * 100 : 0 }))
      if (sub.length) m.set(r.key, sub)
    }
    return m
  }, [rows, stats, groupBy, metric, maps])
  const total = rows.reduce((s, r) => s + r.value, 0)
  const count = rows.reduce((s, r) => s + r.count, 0)
  const mode = forceBars ? 'bars' : modes.breakdown

  /** Сектор и строка ведут в одно и то же — условие собирается из ключа разреза. */
  function open(key: string, label: string, value: number) {
    drill({
      title: label,
      subtitle: `${range.label} · ${formatMoney(value)}`,
      source: 'period',
      categoryId: groupBy === 'category' ? key : undefined,
      match: t => keyOf(t, groupBy) === key && (metric === 'income' ? t.type === 'income' : t.type === 'expense'),
    })
  }

  if (!rows.length) return <Empty />

  // в круговой больше восьми секторов читать невозможно — остальное в «Прочее»
  const TOP = 8
  const head = rows.slice(0, TOP)
  const rest = rows.slice(TOP)
  const restSum = rest.reduce((s, r) => s + r.value, 0)
  /** Строки кольца — в КОПЕЙКАХ: из них берут суммы легенда и drill. */
  const slices: ReportRow[] = restSum > 0
    ? [...head, {
      key: '__rest', label: `Ещё ${rest.length}`, color: '#44445E',
      value: restSum, count: 0, expenseCount: 0,
      share: (restSum / Math.max(1, total)) * 100, delta: null,
    }]
    : head
  // В recharts уходят РУБЛИ (см. `moneyPoints`), а суммы для подписей и drill
  // берутся из `slices`/`rows` по ключу — никогда из payload графика.
  const pie = moneyPoints(slices)
  const bars = moneyPoints(rows.slice(0, 14))

  return (
    <>
      {/* ── Общая сумма: главный параметр раздела ── */}
      <Card>
        <p className="text-text-secondary text-xs">{totalLabel} · {range.label}</p>
        <p className="text-3xl font-bold mt-1"
          style={{ color: metric === 'income' ? colors.income : colors.expense }}>
          {formatMoney(total)}
        </p>
        <p className="text-text-secondary text-xs mt-1">
          {rows.length} {plural(rows.length, 'строка', 'строки', 'строк')} ·{' '}
          {count} {plural(count, 'операция', 'операции', 'операций')}
        </p>
      </Card>

      {/* ── График ── */}
      <Card
        hint="Нажмите на сектор или строку — покажем, из каких операций это сложилось"
        right={forceBars ? undefined : (
          <Segmented label="Вид" value={modes.breakdown} onChange={v => setMode('breakdown', v)}
            options={[
              { id: 'donut', label: '◕', title: 'Кольцо' },
              { id: 'bars', label: '▤', title: 'Полосы' },
            ]} />
        )}>
        {mode === 'donut' ? (
          <div className="flex gap-4 items-center">
            {/* фиксированная ширина обёрткой: ResponsiveContainer внутри flex
                меряет родителя, а тот ужимался до нуля — кольцо не рисовалось */}
            <div className="w-[140px] h-[150px] flex-none">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={pie} dataKey="value" nameKey="label" innerRadius={42} outerRadius={66}
                  paddingAngle={2} startAngle={90} endAngle={-270} className="cursor-pointer"
                  onClick={(d: { payload?: { key?: string } }) => {
                    const row = slices.find(r => r.key === d?.payload?.key)
                    if (row && row.key !== '__rest') open(row.key, row.label, row.value)
                  }}>
                  {pie.map(p => <Cell key={p.key} fill={p.fill} stroke="transparent" />)}
                </Pie>
                <Tooltip content={<ChartTooltip title={it => String(it.payload?.label ?? '')} hint="Нажмите — операции" />} />
              </PieChart>
            </ResponsiveContainer>
            </div>
            <div className="flex flex-col gap-1.5 flex-1 min-w-0">
              {slices.map(r => (
                <button key={r.key} disabled={r.key === '__rest'}
                  onClick={() => open(r.key, r.label, r.value)}
                  className="flex items-center gap-2 text-left min-w-0 disabled:cursor-default">
                  <span className="w-2.5 h-2.5 rounded-full flex-none" style={{ background: r.color }} />
                  <span className="text-xs text-text-secondary flex-1 truncate">{r.label}</span>
                  <span className="text-xs text-text-primary font-semibold flex-none">{r.share.toFixed(0)}%</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={Math.max(140, bars.length * 26)}>
            <BarChart data={bars} layout="vertical" margin={{ left: 0, right: 12 }}>
              <XAxis type="number" tick={AXIS_TICK} axisLine={false} tickLine={false} tickFormatter={shortMoney} />
              <YAxis type="category" dataKey="label" width={96} tick={{ ...AXIS_TICK, fontSize: 11 }}
                axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: CURSOR_FILL }} content={<ChartTooltip hint="Нажмите — операции" />} />
              <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={18} className="cursor-pointer"
                onClick={(d: { payload?: { key?: string; label?: string } }) => {
                  const row = rows.find(r => r.key === d.payload?.key)
                  if (row) open(row.key, row.label, row.value)
                }}>
                {bars.map(b => <Cell key={b.key} fill={b.fill} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </Card>

      {/* ── Подробная разбивка ── */}
      <Card title="Подробно"
        hint={kids.size > 0
          ? 'Сумма, доля и изменение к прошлому периоду. Под разделом — из каких магазинов он сложился'
          : 'Сумма, доля, число операций и изменение к прошлому периоду'}>
        <div className="flex flex-col gap-3">
          {rows.map(r => (
            <div key={r.key}>
              <button onClick={() => open(r.key, r.label, r.value)} className="w-full text-left">
                <div className="flex items-center justify-between mb-1 gap-2">
                  <p className="text-text-primary text-sm flex items-center gap-1.5 min-w-0">
                    {icons && <CategoryIcon id={r.key} size={16} />}
                    <span className="truncate">{r.label}</span>
                    <span className="text-text-secondary text-xs flex-none">×{r.count}</span>
                  </p>
                  <div className="flex items-center gap-2 flex-none">
                    {r.delta != null && Math.abs(r.delta) >= 5 && (
                      <span className="text-[10px] font-semibold"
                        style={{ color: r.delta > 0 ? colors.expense : colors.income }}>
                        {r.delta > 0 ? '+' : ''}{r.delta.toFixed(0)}%
                      </span>
                    )}
                    <span className="text-text-primary text-xs font-semibold">{formatMoney(r.value, true)}</span>
                    <span className="text-text-secondary text-[11px] w-9 text-right">{r.share.toFixed(0)}%</span>
                  </div>
                </div>
                <div className="h-1.5 rounded-full bg-bg-card2 overflow-hidden">
                  <div className="h-full rounded-full transition-all"
                    style={{ width: `${Math.max(2, r.share)}%`, background: r.color }} />
                </div>
              </button>

              {/* подкатегории раздела — с отступом и своей долей внутри него */}
              {(kids.get(r.key) ?? []).map(k => (
                <button key={k.key} className="w-full text-left mt-1.5 pl-4 flex items-center gap-2"
                  onClick={() => drill({
                    title: k.label,
                    subtitle: `${r.label} · ${range.label} · ${formatMoney(k.value)}`,
                    source: 'period',
                    categoryId: k.key,
                    match: t => t.categoryId === k.key
                      && (metric === 'income' ? t.type === 'income' : t.type === 'expense'),
                  })}>
                  <span className="w-1.5 h-1.5 rounded-full flex-none" style={{ background: k.color }} />
                  <CategoryIcon id={k.key} size={14} />
                  <span className="text-text-secondary text-xs truncate flex-1">{k.label}</span>
                  <span className="text-text-secondary text-xs flex-none">×{k.count}</span>
                  <span className="text-text-primary text-xs font-medium flex-none">{formatMoney(k.value, true)}</span>
                  <span className="text-text-secondary text-[11px] w-9 text-right flex-none">{k.share.toFixed(0)}%</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </Card>
    </>
  )
}
