/**
 * Лента операций по дням с бесконечной прокруткой.
 */

/** Сумма в копейках – всегда целое число. */
type Minor = number

export interface FeedItem {
  type: 'income' | 'expense' | 'transfer'
  amount: Minor
  /** момент операции в UTC */
  date: string
  excludeFromStats?: boolean
}

export interface DayGroup<T extends FeedItem> {
  /** ГГГГ-ММ-ДД */
  date: string
  items: T[]
  /** доходы минус расходы; переводы между своими счетами итог не меняют */
  total: Minor
}

/** День по местному времени: ночная покупка не должна уехать во «вчера». */
function localDay(iso: string): string {
  const d = new Date(iso)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/**
 * Докручивает страницу до конца дня. Если оборвать её посередине,
 * рядом с датой окажется итог по половине операций.
 */
export function cutAtDayEnd(items: FeedItem[], limit: number): number {
  if (limit <= 0) return 0
  if (limit >= items.length) return items.length
  const day = localDay(items[limit - 1].date)
  let end = limit
  while (end < items.length && localDay(items[end].date) === day) end++
  return end
}

/** Порядок входа сохраняется: догруженная страница встаёт в конец, а не в середину. */
export function groupByDay<T extends FeedItem>(items: T[]): DayGroup<T>[] {
  const groups = new Map<string, DayGroup<T>>()
  for (const item of items) {
    const date = localDay(item.date)
    let group = groups.get(date)
    if (!group) groups.set(date, group = { date, items: [], total: 0 })
    group.items.push(item)
    if (item.excludeFromStats) continue
    if (item.type === 'expense') group.total -= item.amount
    if (item.type === 'income') group.total += item.amount
  }
  return [...groups.values()]
}
