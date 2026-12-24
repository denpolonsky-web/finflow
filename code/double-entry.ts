/**
 * Учёт на проводках.
 *
 * Операция не меняет баланс напрямую: она превращается в одну или две проводки,
 * а остаток счёта всегда вычисляется из них. Поэтому правка, удаление
 * и перевод не могут рассинхронизировать деньги.
 */

/** Сумма в копейках – всегда целое число. */
type Minor = number

export interface Operation {
  id: string
  type: 'income' | 'expense' | 'transfer'
  /** всегда положительная: знак живёт в проводках */
  amount: Minor
  accountId: string
  /** счёт зачисления – только у перевода */
  toAccountId?: string | null
  date: string
}

/** Движение по счёту: плюс – приход, минус – расход. */
export interface Posting {
  operationId: string
  accountId: string
  amount: Minor
  date: string
}

export interface Account {
  id: string
  openingBalance: Minor
}

export class LedgerError extends Error {}

function validate(op: Operation): void {
  if (!Number.isInteger(op.amount) || op.amount <= 0) throw new LedgerError('Сумма должна быть больше нуля')
  if (!op.accountId) throw new LedgerError('Не выбран счёт')
  if (op.type !== 'transfer') return
  if (!op.toAccountId) throw new LedgerError('Не выбран счёт зачисления')
  if (op.toAccountId === op.accountId) throw new LedgerError('Счета перевода совпадают')
}

/** Перевод всегда даёт две проводки с нулевой суммой: деньги не могут исчезнуть по дороге. */
export function toPostings(op: Operation): Posting[] {
  validate(op)
  const leg = (accountId: string, amount: Minor): Posting =>
    ({ operationId: op.id, accountId, amount, date: op.date })

  switch (op.type) {
    case 'income': return [leg(op.accountId, op.amount)]
    case 'expense': return [leg(op.accountId, -op.amount)]
    case 'transfer': return [leg(op.accountId, -op.amount), leg(op.toAccountId!, op.amount)]
  }
}

/** Остаток = начальный остаток + сумма проводок. */
export function balances(accounts: Account[], postings: Posting[]): Map<string, Minor> {
  const result = new Map(accounts.map(a => [a.id, a.openingBalance]))
  for (const p of postings) result.set(p.accountId, (result.get(p.accountId) ?? 0) + p.amount)
  return result
}
