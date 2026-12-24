/**
 * График платежей по кредиту: аннуитетный и дифференцированный.
 *
 * Все суммы – в целых копейках, поэтому каждая строка сходится точно:
 * платёж = проценты + тело долга, а последний платёж закрывает остаток до нуля.
 */

/** Сумма в копейках – всегда целое число. */
type Minor = number

export interface LoanTerms {
  principal: Minor
  /** годовая ставка, % */
  rate: number
  months: number
  /** дата выдачи */
  from: Date
  /** день месяца, в который списывается платёж */
  paymentDay: number
  paymentType: 'annuity' | 'differentiated'
}

export interface PaymentRow {
  n: number
  date: string
  payment: Minor
  interest: Minor
  principalPart: Minor
  balanceAfter: Minor
}

/** Конец дня `day`; 31-е число в коротком месяце становится его последним днём. */
function endOfDayInMonth(year: number, month: number, day: number): Date {
  const lastDay = new Date(year, month + 1, 0).getDate()
  return new Date(year, month, Math.min(Math.max(1, day), lastDay), 23, 59, 59, 999)
}

/** Аннуитетный платёж: P · i / (1 − (1 + i)^−n). Без процентов – просто равные доли. */
export function annuityPayment(principal: Minor, rate: number, months: number): Minor {
  if (months <= 0 || principal <= 0) return 0
  const i = rate / 100 / 12
  if (i <= 0) return Math.round(principal / months)
  return Math.round(principal * i / (1 - Math.pow(1 + i, -months)))
}

/** Первый платёж – в следующем месяце после выдачи, как это делают банки. */
export function loanSchedule(terms: LoanTerms): PaymentRow[] {
  const { principal, rate, months, from, paymentDay, paymentType } = terms
  if (principal <= 0 || months <= 0) return []

  const i = rate / 100 / 12
  const annuity = annuityPayment(principal, rate, months)
  const flatBody = Math.round(principal / months)

  const rows: PaymentRow[] = []
  let balance = principal

  for (let n = 1; n <= months; n++) {
    const interest = Math.round(balance * i)
    let principalPart = Math.max(0, paymentType === 'differentiated' ? flatBody : annuity - interest)
    // последний платёж забирает остаток целиком: округление не оставляет хвоста
    if (n === months || principalPart > balance) principalPart = balance

    balance -= principalPart
    rows.push({
      n,
      date: endOfDayInMonth(from.getFullYear(), from.getMonth() + n, paymentDay).toISOString(),
      payment: principalPart + interest,
      interest,
      principalPart,
      balanceAfter: balance,
    })
    if (balance <= 0) break
  }
  return rows
}
