import { categoryColor, categoryName, expandCategoryIds, rootCategoryId } from '../db/categories'
import { toMajor } from './money'
import { formatTime, isoDateOnly } from './format'
import type { Account, Minor, Profile, Transaction, TransactionType } from '../types'

/**
 * Движок «конструктора отчётов»: чистые функции, никакого React и никакой БД.
 * Экран только собирает конфиг и рисует то, что вернули отсюда.
 */

export type Metric = 'expense' | 'income' | 'net' | 'count' | 'avg'
export type GroupBy = 'category' | 'subcategory' | 'account' | 'profile' | 'type' | 'day' | 'week' | 'month' | 'weekday'
export type ChartKind = 'bar' | 'line' | 'area' | 'pie' | 'table'

export const METRICS: { id: Metric; label: string }[] = [
  { id: 'expense', label: 'Расходы' },
  { id: 'income', label: 'Доходы' },
  { id: 'net', label: 'Чистый поток' },
  { id: 'count', label: 'Количество' },
  { id: 'avg', label: 'Средний чек' },
]

export const GROUPS: { id: GroupBy; label: string }[] = [
  { id: 'category', label: 'Категория' },
  // разрез без свёртки к разделу: нужен, когда интересны именно магазины
  { id: 'subcategory', label: 'Подкатегория' },
  { id: 'account', label: 'Счёт' },
  { id: 'profile', label: 'Профиль' },
  { id: 'type', label: 'Тип' },
  { id: 'day', label: 'По дням' },
  { id: 'week', label: 'По неделям' },
  { id: 'month', label: 'По месяцам' },
  { id: 'weekday', label: 'День недели' },
]

export const CHARTS: { id: ChartKind; label: string }[] = [
  { id: 'bar', label: 'Столбцы' },
  { id: 'line', label: 'Линия' },
  { id: 'area', label: 'Область' },
  { id: 'pie', label: 'Круговая' },
  { id: 'table', label: 'Таблица' },
]

/**
 * Как разрез читается во фразе «Расходы …». Отдельно от `label`, потому что
 * в заголовке нужен другой падеж: «Расходы категория» вместо «Расходы
 * по категориям» выглядит как ошибка.
 */
export const GROUP_PHRASE: Record<GroupBy, string> = {
  category: 'по категориям',
  subcategory: 'по подкатегориям',
  account: 'по счетам',
  profile: 'по профилям',
  type: 'по типу операции',
  day: 'по дням',
  week: 'по неделям',
  month: 'по месяцам',
  weekday: 'по дням недели',
}

/** Разрезы, у которых есть естественный порядок по времени — их не сортируем по величине. */
const TIME_GROUPS: GroupBy[] = ['day', 'week', 'month', 'weekday']

export interface ReportFilters {
  /** пусто — все типы */
  types: TransactionType[]
  accountIds: string[]
  /** только эти категории; пусто — любые */
  categoryIds: string[]
  /** а эти — убрать. Сильнее, чем `categoryIds`: что исключено, то исключено */
  excludeCategoryIds: string[]
  profileIds: string[]
  search: string
  /** включать переводы и корректировки (по умолчанию они вне статистики) */
  includeExcluded: boolean
  minAmount: Minor | null
  maxAmount: Minor | null
}

export const EMPTY_FILTERS: ReportFilters = {
  types: [], accountIds: [], categoryIds: [], excludeCategoryIds: [], profileIds: [],
  search: '', includeExcluded: false, minAmount: null, maxAmount: null,
}

/**
 * Читает условия из сохранённого пресета, достраивая недостающие поля.
 * Пресеты лежат в localStorage и могли быть записаны прошлой версией —
 * без этого новое поле приходило бы как `undefined` и роняло `.includes`.
 */
export function normalizeFilters(raw: Partial<ReportFilters> | null | undefined): ReportFilters {
  return { ...EMPTY_FILTERS, ...(raw ?? {}) }
}

export function applyFilters(txs: Transaction[], f: ReportFilters): Transaction[] {
  const q = f.search.trim().toLowerCase()
  const include = expandCategoryIds(f.categoryIds)
  const exclude = expandCategoryIds(f.excludeCategoryIds)
  return txs.filter(t => {
    if (!f.includeExcluded && t.excludeFromStats) return false
    if (f.types.length && !f.types.includes(t.type)) return false
    if (f.accountIds.length
      && !f.accountIds.includes(t.accountId)
      && !(t.toAccountId && f.accountIds.includes(t.toAccountId))) return false
    // Раздел в условии означает и все его подкатегории: выбрав «Товары»,
    // человек ждёт в выборке Озон и ВБ, а операции хранят подкатегорию.
    // Списки разворачиваются один раз на вызов, а не на каждую операцию.
    if (include.length && !include.includes(t.categoryId)) return false
    // исключение проверяется ПОСЛЕ включения: если категория названа в обоих
    // списках, побеждает исключение — так понятнее, чем молча игнорировать
    if (exclude.length && exclude.includes(t.categoryId)) return false
    if (f.profileIds.length && !f.profileIds.includes(t.profileId ?? '')) return false
    if (f.minAmount != null && t.amount < f.minAmount) return false
    if (f.maxAmount != null && t.amount > f.maxAmount) return false
    if (q) {
      const hay = `${t.title} ${t.comment ?? ''} ${categoryName(t.categoryId)}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
}

/** Сколько условий задано. Ноль — выборка не сужена. */
export function countActiveFilters(f: ReportFilters): number {
  return f.types.length + f.accountIds.length + f.categoryIds.length
    + f.excludeCategoryIds.length + f.profileIds.length
    + (f.search.trim() ? 1 : 0)
    + (f.includeExcluded ? 1 : 0)
    + (f.minAmount != null ? 1 : 0)
    + (f.maxAmount != null ? 1 : 0)
}

export const hasActiveFilters = (f: ReportFilters): boolean => countActiveFilters(f) > 0

/**
 * Человекочитаемое описание условий — чтобы на экране было видно, почему
 * цифры не сходятся с общими. Без него сужённая выборка выглядит как ошибка.
 */
export function describeFilters(f: ReportFilters, maps: LookupMaps): string[] {
  const out: string[] = []
  const typeName = (t: TransactionType) => t === 'expense' ? 'расходы' : t === 'income' ? 'доходы' : 'переводы'

  if (f.types.length) out.push(`только ${f.types.map(typeName).join(', ')}`)
  if (f.categoryIds.length) out.push(`категории: ${f.categoryIds.map(categoryName).join(', ')}`)
  if (f.excludeCategoryIds.length) out.push(`без категорий: ${f.excludeCategoryIds.map(categoryName).join(', ')}`)
  if (f.accountIds.length) {
    const names = f.accountIds.map(id => maps.accounts.find(a => a.id === id)?.name ?? 'счёт')
    out.push(`счета: ${names.join(', ')}`)
  }
  if (f.profileIds.length) {
    const names = f.profileIds.map(id => maps.profiles.find(p => p.id === id)?.name ?? 'профиль')
    out.push(`профили: ${names.join(', ')}`)
  }
  if (f.minAmount != null) out.push(`от ${toMajor(f.minAmount)} ₽`)
  if (f.maxAmount != null) out.push(`до ${toMajor(f.maxAmount)} ₽`)
  if (f.search.trim()) out.push(`поиск «${f.search.trim()}»`)
  if (f.includeExcluded) out.push('с переводами и корректировками')
  return out
}

// ─────────────────────────────────────────────────────────────────────────────
// Ключи группировки
// ─────────────────────────────────────────────────────────────────────────────

const WEEKDAYS = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота']
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

function isoWeekKey(d: Date): string {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const day = t.getUTCDay() || 7
  t.setUTCDate(t.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1))
  const week = Math.ceil(((t.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7)
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

export interface LookupMaps {
  accounts: Account[]
  profiles: Profile[]
}

/**
 * Ключ строки отчёта. День и месяц берутся ЛОКАЛЬНЫЕ (`isoDateOnly`), как
 * в ленте операций и в разрезе «Дни»: на срезе ISO-строки ночная операция
 * уезжала на сутки назад, а заведённая 1-го числа после полуночи попадала
 * в отчёт за прошлый месяц. Неделя и день недели и так считались по местному
 * времени — иначе разрезы противоречили бы друг другу.
 */
export function keyOf(t: Transaction, by: GroupBy): string {
  const d = new Date(t.date)
  switch (by) {
    // «Категория» — это РАЗДЕЛ: трата в «Пятёрочке» считается «Продуктами».
    // Конкретный магазин доступен отдельным разрезом «Подкатегория».
    case 'category': return rootCategoryId(t.categoryId)
    case 'subcategory': return t.categoryId
    case 'account': return t.accountId
    case 'profile': return t.profileId ?? ''
    case 'type': return t.type
    case 'day': return isoDateOnly(t.date)
    case 'week': return isoWeekKey(d)
    case 'month': return isoDateOnly(t.date).slice(0, 7)
    case 'weekday': return String(d.getDay())
  }
}

function labelOf(key: string, by: GroupBy, maps: LookupMaps): string {
  switch (by) {
    case 'category':
    case 'subcategory': return categoryName(key)
    case 'account': return maps.accounts.find(a => a.id === key)?.name ?? 'Удалённый счёт'
    case 'profile': return key ? (maps.profiles.find(p => p.id === key)?.name ?? 'Удалённый профиль') : 'Без профиля'
    case 'type': return key === 'expense' ? 'Расход' : key === 'income' ? 'Доход' : 'Перевод'
    case 'day': { const [, m, dd] = key.split('-'); return `${dd}.${m}` }
    case 'week': return key.replace('-W', ' нед. ')
    case 'month': { const [y, m] = key.split('-'); return `${MONTHS[Number(m) - 1]} ${y.slice(2)}` }
    case 'weekday': return WEEKDAYS[Number(key)]
  }
}

function colorOf(key: string, by: GroupBy, maps: LookupMaps, i: number): string {
  if (by === 'category' || by === 'subcategory') return categoryColor(key)
  if (by === 'account') return maps.accounts.find(a => a.id === key)?.color ?? '#6C63FF'
  if (by === 'profile') return maps.profiles.find(p => p.id === key)?.color ?? '#6C63FF'
  const palette = ['#6C63FF', '#00C896', '#FF8C42', '#E91E63', '#03A9F4', '#9C27B0', '#8BC34A']
  return palette[i % palette.length]
}

// ─────────────────────────────────────────────────────────────────────────────
// Агрегация
// ─────────────────────────────────────────────────────────────────────────────

interface Bucket { expense: number; income: number; count: number; expenseCount: number; incomeCount: number }

export interface ReportRow {
  key: string
  label: string
  color: string
  /** значение метрики: копейки для денежных метрик, штуки для 'count' */
  value: number
  count: number
  /** сколько из них расходных — вес для корректного общего среднего чека */
  expenseCount: number
  share: number
  /** изменение к сравниваемому периоду, % — null, если сравнения нет или база пустая */
  delta: number | null
}

/**
 * Сколько операций стоит за строкой ИМЕННО ЭТОГО показателя. Раньше всегда
 * возвращалось `b.count` — все операции разреза, — и в разделе «Доходы»
 * рядом с зарплатой стояло число, куда затесались расходы той же категории:
 * сумма по доходам, а счётчик по всему подряд.
 */
function metricCount(b: Bucket, metric: Metric): number {
  if (metric === 'expense' || metric === 'avg') return b.expenseCount
  if (metric === 'income') return b.incomeCount
  return b.count
}

function metricValue(b: Bucket, metric: Metric): number {
  switch (metric) {
    case 'expense': return b.expense
    case 'income': return b.income
    case 'net': return b.income - b.expense
    case 'count': return b.count
    case 'avg': return b.expenseCount > 0 ? Math.round(b.expense / b.expenseCount) : 0
  }
}

function bucketize(txs: Transaction[], by: GroupBy): Map<string, Bucket> {
  const m = new Map<string, Bucket>()
  for (const t of txs) {
    const k = keyOf(t, by)
    const b = m.get(k) ?? { expense: 0, income: 0, count: 0, expenseCount: 0, incomeCount: 0 }
    b.count++
    if (t.type === 'expense') { b.expense += t.amount; b.expenseCount++ }
    if (t.type === 'income') { b.income += t.amount; b.incomeCount++ }
    m.set(k, b)
  }
  return m
}

export function buildReport(
  txs: Transaction[],
  by: GroupBy,
  metric: Metric,
  maps: LookupMaps,
  compareTxs: Transaction[] = [],
): ReportRow[] {
  const now = bucketize(txs, by)
  const before = bucketize(compareTxs, by)

  let rows: ReportRow[] = [...now.entries()].map(([key, b], i) => {
    const value = metricValue(b, metric)
    const prevBucket = before.get(key)
    const prev = prevBucket ? metricValue(prevBucket, metric) : 0
    return {
      key,
      label: labelOf(key, by, maps),
      color: colorOf(key, by, maps, i),
      value,
      count: metricCount(b, metric),
      expenseCount: b.expenseCount,
      share: 0,
      // именно `> 0`, а не «истинность длины»: `compareTxs.length && …` давало
      // не `null`, а `0`, и в выгрузке появлялась графа «изменение 0,0%»
      // там, где сравнивать было не с чем
      delta: compareTxs.length > 0 && prev !== 0 ? ((value - prev) / Math.abs(prev)) * 100 : null,
    }
  })

  // Пустые строки выкидываем: при метрике «Расходы» категория дохода давала
  // строку с нулём, которая засоряла список и рисовала пустой сектор в круговой.
  // Для «Чистого потока» и «Количества» ноль осмыслен — там оставляем.
  if (metric !== 'net' && metric !== 'count') rows = rows.filter(r => r.value !== 0)

  const totalAbs = rows.reduce((s, r) => s + Math.abs(r.value), 0)
  for (const r of rows) r.share = totalAbs > 0 ? (Math.abs(r.value) / totalAbs) * 100 : 0

  if (TIME_GROUPS.includes(by)) {
    rows.sort((a, b2) => (by === 'weekday'
      ? ((Number(a.key) + 6) % 7) - ((Number(b2.key) + 6) % 7)   // неделя с понедельника
      : a.key.localeCompare(b2.key)))
  } else {
    // тай-брейк по ключу: при равных значениях порядок иначе зависит от порядка
    // вставки в Map и «плавает» между перерисовками
    rows.sort((a, b2) => Math.abs(b2.value) - Math.abs(a.value) || a.key.localeCompare(b2.key))
  }
  return rows
}

export function reportTotal(rows: ReportRow[], metric: Metric): number {
  if (metric === 'avg') {
    // Средний чек считается по РАСХОДНЫМ операциям, поэтому и взвешивать его
    // надо на их число. Раньше весом служил r.count — все операции строки,
    // включая доходы, — и общий средний чек получался заниженным.
    const totals = rows.reduce(
      (acc, r) => {
        const n = r.expenseCount
        return { sum: acc.sum + r.value * n, n: acc.n + n }
      },
      { sum: 0, n: 0 },
    )
    return totals.n > 0 ? Math.round(totals.sum / totals.n) : 0
  }
  return rows.reduce((s, r) => s + r.value, 0)
}

export const isMoneyMetric = (m: Metric) => m !== 'count'

// ─────────────────────────────────────────────────────────────────────────────
// Выгрузка
// ─────────────────────────────────────────────────────────────────────────────

const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
const num = (v: string | number) => String(v).replace('.', ',')

/** Агрегированная таблица — то, что видно на экране. */
export function reportToCsv(rows: ReportRow[], by: GroupBy, metric: Metric, title: string): string {
  const head = [
    GROUPS.find(g => g.id === by)?.label ?? 'Разрез',
    METRICS.find(m => m.id === metric)?.label ?? 'Значение',
    'Доля, %', 'Операций', 'Изм. к пред. периоду, %',
  ]
  const body = rows.map(r => [
    r.label,
    isMoneyMetric(metric) ? num(toMajor(r.value).toFixed(2)) : String(r.value),
    num(r.share.toFixed(1)),
    String(r.count),
    r.delta == null ? '' : num(r.delta.toFixed(1)),
  ].map(esc).join(';'))
  return '\uFEFF' + [esc(title), '', head.map(esc).join(';'), ...body].join('\r\n')
}

/** Сырые операции выборки — для Excel и сводных таблиц. */
export function rawToCsv(txs: Transaction[], maps: LookupMaps, title: string): string {
  const accName = new Map(maps.accounts.map(a => [a.id, a.name]))
  const profName = new Map(maps.profiles.map(p => [p.id, p.name]))
  // «Раздел» отдельной колонкой: операция хранит подкатегорию («Озон»),
  // и без раздела свести выгрузку по «Товарам» в Excel невозможно
  const head = ['Дата', 'Время', 'Тип', 'Сумма', 'Раздел', 'Категория', 'Счёт', 'Счёт зачисления',
    'Профиль', 'Название', 'Комментарий', 'Вне статистики']
  const body = [...txs]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(t => [
      // дата и время — МЕСТНЫЕ: срез ISO-строки давал UTC, и операция,
      // заведённая в 00:34, уходила в выгрузку вчерашним днём и 21:34
      isoDateOnly(t.date),
      formatTime(t.date),
      t.type === 'expense' ? 'Расход' : t.type === 'income' ? 'Доход' : 'Перевод',
      num(toMajor(t.amount).toFixed(2)),
      categoryName(rootCategoryId(t.categoryId)),
      categoryName(t.categoryId),
      accName.get(t.accountId) ?? t.accountId,
      t.toAccountId ? (accName.get(t.toAccountId) ?? t.toAccountId) : '',
      t.profileId ? (profName.get(t.profileId) ?? t.profileId) : '',
      t.title,
      t.comment ?? '',
      t.excludeFromStats ? 'да' : 'нет',
    ].map(esc).join(';'))
  return '\uFEFF' + [esc(title), '', head.map(esc).join(';'), ...body].join('\r\n')
}
