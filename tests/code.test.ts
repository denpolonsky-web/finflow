/** Запуск: node --test tests/code.test.ts (Node 22.18 или новее). */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { balances, LedgerError, toPostings, type Operation } from '../code/double-entry.ts'
import { earlyRepayment } from '../code/early-repayment.ts'
import { goalPlan } from '../code/goal-plan.ts'
import { graceBuckets } from '../code/grace-period.ts'
import { cutAtDayEnd, groupByDay, type FeedItem } from '../code/history-feed.ts'
import { loanSchedule, type LoanTerms } from '../code/loan-schedule.ts'
import { groupDigits, sanitizeMoney, toMinor } from '../code/money-input.ts'
import { RequestError, withRetry } from '../code/retry.ts'
import { decide, planChunks, type QueueItem } from '../code/sync-queue.ts'

const loan: LoanTerms = {
  principal: 1_000_000_00, rate: 18, months: 36,
  from: new Date(2026, 0, 15), paymentDay: 15, paymentType: 'annuity',
}

test('перевод не меняет общую сумму денег', () => {
  const accounts = [{ id: 'card', openingBalance: 10_000_00 }, { id: 'cash', openingBalance: 500_00 }]
  const transfer: Operation = {
    id: '1', type: 'transfer', amount: 3_000_00, accountId: 'card', toAccountId: 'cash', date: '2026-01-10',
  }
  const result = balances(accounts, toPostings(transfer))
  assert.equal(result.get('card'), 7_000_00)
  assert.equal(result.get('cash'), 3_500_00)
  assert.throws(() => toPostings({ ...transfer, toAccountId: 'card' }), LedgerError)
})

test('график платежей закрывает долг до копейки', () => {
  for (const paymentType of ['annuity', 'differentiated'] as const) {
    const rows = loanSchedule({ ...loan, paymentType })
    assert.equal(rows.at(-1)?.balanceAfter, 0)
    assert.equal(rows.reduce((sum, r) => sum + r.principalPart, 0), loan.principal)
  }
})

test('сокращение срока экономит больше, чем сокращение платежа', () => {
  const now = new Date(2026, 6, 1)
  const term = earlyRepayment(loan, 200_000_00, 'term', now)!
  const payment = earlyRepayment(loan, 200_000_00, 'payment', now)!
  assert.ok(term.monthsSaved > 0)
  assert.equal(payment.monthsSaved, 0)
  assert.ok(term.interestSaved > payment.interestSaved)
  assert.equal(earlyRepayment(loan, loan.principal, 'term', now), null)
})

test('платёж по кредитке гасит сначала самые старые траты', () => {
  const card = { id: 'credit', openingBalance: 0, openingDate: '2026-01-01T12:00:00' }
  const buckets = graceBuckets(card, [
    { accountId: 'credit', amount: -5_000_00, date: '2026-01-10T12:00:00' },
    { accountId: 'credit', amount: -2_000_00, date: '2026-02-10T12:00:00' },
    { accountId: 'credit', amount: 5_500_00, date: '2026-02-20T12:00:00' },
  ], new Date(2026, 1, 25))
  assert.deepEqual(buckets.map(b => b.left), [1_500_00])
})

test('стартовая сумма не завышает темп накопления', () => {
  const now = Date.UTC(2026, 5, 1)
  const plan = goalPlan({
    target: 300_000_00, startAmount: 100_000_00,
    createdAt: '2026-03-01T00:00:00Z', deadline: '2026-12-01T00:00:00Z',
  }, 100_000_00, now)
  assert.equal(plan.actualMonthly, 0)
  assert.equal(plan.status, 'no-progress')
})

test('страница ленты не обрывает день посередине', () => {
  const at = (day: number, amount: number): FeedItem =>
    ({ type: 'expense', amount, date: new Date(2026, 0, day, 12).toISOString() })
  const items = [at(3, 100), at(2, 200), at(2, 300), at(1, 400)]
  const end = cutAtDayEnd(items, 2)
  assert.equal(end, 3)
  assert.deepEqual(groupByDay(items.slice(0, end)).map(g => g.total), [-100, -500])
})

test('сумма не теряет копейку при вводе', () => {
  assert.equal(toMinor('1,005'), 101)
  assert.equal(toMinor(groupDigits('1234567,8')), 1_234_567_80)
  assert.equal(sanitizeMoney('12a.3,456'), '12,34')
})

test('записи с разными полями не смешиваются в одной пачке', () => {
  const item = (id: string, payload: QueueItem['payload']): QueueItem =>
    ({ id, entity: 'account', entityId: id, operation: 'upsert', payload })
  const chunks = planChunks([item('1', { name: 'A' }), item('2', { name: 'B', limit: 5 }), item('3', { name: 'C' })])
  assert.deepEqual(chunks.map(c => c.items.map(i => i.id)), [['1', '3'], ['2']])
})

test('сбой сети не считается отказом сервера', () => {
  assert.equal(decide(null), 'retry')
  assert.equal(decide({ ok: false, message: 'Failed to fetch', network: true }), 'retry')
  assert.equal(decide({ ok: false, message: 'Некорректная запись', network: false }), 'rejected')
})

test('повторяется только зависший запрос', async () => {
  let calls = 0
  const answer = await withRetry(async () => {
    if (++calls === 1) throw new RequestError('нет ответа', true)
    return 'ок'
  })
  assert.deepEqual([answer, calls], ['ок', 2])

  calls = 0
  await assert.rejects(withRetry(async () => { calls++; throw new RequestError('отказ') }))
  assert.equal(calls, 1)
})
