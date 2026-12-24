/**
 * Досрочное погашение кредита: что выгоднее – сократить срок или платёж.
 */
import { loanSchedule, type LoanTerms } from './loan-schedule.ts'

/** Сумма в копейках – всегда целое число. */
type Minor = number

export interface RepaymentEffect {
  /** остаток долга после взноса */
  balance: Minor
  /** платёж после пересчёта */
  payment: Minor
  monthsLeft: number
  monthsSaved: number
  /** сколько процентов не придётся платить */
  interestSaved: Minor
}

/** Предохранитель: сто лет платежей – заведомо больше любого кредита. */
const MAX_MONTHS = 1200

/**
 * `term` – платёж прежний, срок короче. `payment` – срок прежний, платёж меньше.
 * `null` – считать нечего: взнос закрывает кредит целиком или кредит уже выплачен.
 */
export function earlyRepayment(
  terms: LoanTerms,
  extra: Minor,
  mode: 'term' | 'payment',
  now = new Date(),
): RepaymentEffect | null {
  const rows = loanSchedule(terms)
  const paid = rows.filter(r => new Date(r.date) <= now)
  const left = rows.slice(paid.length)
  const debt = paid.at(-1)?.balanceAfter ?? terms.principal
  if (extra <= 0 || left.length === 0 || extra >= debt) return null

  const balance = debt - extra
  const interestBefore = left.reduce((sum, r) => sum + r.interest, 0)

  if (mode === 'payment') {
    const next = loanSchedule({ ...terms, principal: balance, months: left.length, from: now })
    const interest = next.reduce((sum, r) => sum + r.interest, 0)
    return {
      balance,
      payment: next[0]?.payment ?? 0,
      monthsLeft: next.length,
      monthsSaved: 0,
      interestSaved: Math.max(0, interestBefore - interest),
    }
  }

  const monthlyRate = terms.rate / 100 / 12
  const firstInterest = Math.round(balance * monthlyRate)
  // у дифференцированного кредита постоянна не сумма платежа, а доля тела долга
  const flatBody = terms.paymentType === 'differentiated' ? Math.round(terms.principal / terms.months) : null
  const payment = flatBody === null ? left[0].payment : firstInterest + Math.min(balance, flatBody)
  // платёж обязан перекрывать проценты, иначе долг не уменьшится никогда
  if (payment <= firstInterest) return null

  let rest = balance
  let months = 0
  let interest = 0
  while (rest > 0 && months < MAX_MONTHS) {
    const part = Math.round(rest * monthlyRate)
    interest += part
    rest -= Math.min(rest, flatBody ?? payment - part)
    months++
  }

  return {
    balance,
    payment,
    monthsLeft: months,
    monthsSaved: Math.max(0, left.length - months),
    interestSaved: Math.max(0, interestBefore - interest),
  }
}
