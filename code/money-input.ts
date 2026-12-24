/**
 * Ввод денег: строка на экране ↔ целые копейки.
 */

/** Сумма в копейках – всегда целое число. */
type Minor = number

/** Неразрывный пробел: сумма не переносится на другую строку. */
const NBSP = '\u00A0'

/**
 * «1 234,56» → 123456.
 *
 * Простое `Math.round(1.005 * 100)` даёт 100 вместо 101: число 1.005 хранится
 * чуть меньше себя. Поэтому хвост двоичной дроби срезается до округления.
 */
export function toMinor(input: string): Minor {
  const value = Number(input.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(value) ? Math.round(Number((value * 100).toFixed(10))) : 0
}

/** Оставляет цифры и одну запятую, не больше двух знаков после неё. */
export function sanitizeMoney(raw: string): string {
  const [int, ...rest] = raw.replace(/[^\d.,]/g, '').replace(/\./g, ',').split(',')
  const digits = int.slice(0, 12)
  return rest.length === 0 ? digits : `${digits},${rest.join('').slice(0, 2)}`
}

/** «1234567,8» → «1 234 567,8». */
export function groupDigits(value: string): string {
  if (!value) return ''
  const [int, fraction] = value.split(',')
  const grouped = (int || '0').replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)
  return fraction === undefined ? grouped : `${grouped},${fraction}`
}
