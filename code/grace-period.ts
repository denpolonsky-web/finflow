/**
 * Льготный период кредитки по схеме «120 дней на покупки».
 *
 * Срок привязан к месяцу покупки: у трат каждого месяца свой день возврата.
 * Поэтому одновременно живут несколько корзин с разными сроками, а платежи
 * гасят их по очереди, начиная с самой старой.
 */

/** Сумма в копейках – всегда целое число. */
type Minor = number

interface CreditCard {
  id: string
  openingBalance: Minor
  openingDate: string
  /** длина льготного периода, дней */
  graceDaysFixed?: number | null
}

/** Движение по счёту: минус – трата, плюс – платёж. */
interface Posting {
  accountId: string
  amount: Minor
  date: string
}

export interface GraceBucket {
  /** первое число месяца, в котором сделаны траты */
  from: string
  /** до какого дня их нужно вернуть */
  deadline: string
  spent: Minor
  left: Minor
  /** дней до срока; отрицательное – просрочено */
  daysLeft: number
}

const DAY = 86_400_000

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

/**
 * Разница в календарных днях. `round`, а не `floor`: при переводе часов
 * в сутках бывает 23 или 25 часов.
 */
const calendarDaysBetween = (from: Date, to: Date): number =>
  Math.round((dayStart(to) - dayStart(from)) / DAY)

/** Номер месяца на сквозной шкале: по нему корзины сортируются от старых к новым. */
const monthIndex = (d: Date) => d.getFullYear() * 12 + d.getMonth()

export function graceBuckets(card: CreditCard, postings: Posting[], now = new Date()): GraceBucket[] {
  const graceDays = card.graceDaysFixed ?? 120
  const spentByMonth = new Map<number, Minor>()
  let payments = 0

  // долг, с которым карту завели, относится к месяцу её открытия
  if (card.openingBalance < 0) {
    const opened = new Date(card.openingDate)
    spentByMonth.set(monthIndex(Number.isNaN(opened.getTime()) ? now : opened), -card.openingBalance)
  }

  for (const p of postings) {
    if (p.accountId !== card.id) continue
    const date = new Date(p.date)
    if (Number.isNaN(date.getTime()) || date > now) continue
    if (p.amount < 0) {
      const month = monthIndex(date)
      spentByMonth.set(month, (spentByMonth.get(month) ?? 0) - p.amount)
    } else {
      payments += p.amount
    }
  }

  const buckets: GraceBucket[] = []
  for (const [index, spent] of [...spentByMonth].sort(([a], [b]) => a - b)) {
    const covered = Math.min(payments, spent)
    payments -= covered
    const left = spent - covered
    if (left <= 0) continue

    const year = Math.floor(index / 12)
    const month = index % 12
    // срок считается по календарю: сложение миллисекунд сдвинуло бы его при переводе часов
    const deadline = new Date(year, month, 1 + graceDays, 23, 59, 59, 999)
    buckets.push({
      from: new Date(year, month, 1).toISOString(),
      deadline: deadline.toISOString(),
      spent,
      left,
      daysLeft: calendarDaysBetween(now, deadline),
    })
  }
  return buckets
}
