/**
 * План накопления: успевает ли человек к сроку и когда накопит при нынешнем темпе.
 */

/** Сумма в копейках – всегда целое число. */
type Minor = number

export interface Goal {
  target: Minor
  /** сколько уже было накоплено, когда цель завели */
  startAmount?: Minor
  createdAt: string
  deadline?: string | null
}

export interface GoalPlan {
  percent: number
  remaining: Minor
  daysLeft: number | null
  /** сколько откладывать в месяц, чтобы успеть к сроку */
  requiredMonthly: Minor | null
  /** сколько выходит на деле; `null` – данных пока мало */
  actualMonthly: Minor | null
  /** когда цель закроется при нынешнем темпе */
  projectedDate: Date | null
  status: 'done' | 'on-track' | 'behind' | 'no-progress' | 'no-deadline' | 'too-early'
}

const DAY = 86_400_000
const DAYS_IN_MONTH = 30.44

/** За первую неделю темп не показываем: прогноз по одной точке – гадание. */
const MIN_RATE_DAYS = 7

export function goalPlan(goal: Goal, current: Minor, now = Date.now()): GoalPlan {
  const remaining = Math.max(0, goal.target - current)
  const percent = goal.target > 0 ? Math.min(100, Math.round(current / goal.target * 100)) : 0

  const deadline = goal.deadline ? new Date(goal.deadline).getTime() : NaN
  const daysLeft = Number.isNaN(deadline) ? null : Math.ceil((deadline - now) / DAY)

  // темп – только из того, что отложено после создания цели, без стартовой суммы
  const ageDays = (now - new Date(goal.createdAt).getTime()) / DAY
  const actualMonthly = goal.startAmount != null && ageDays >= MIN_RATE_DAYS
    ? Math.round(Math.max(0, current - goal.startAmount) / ageDays * DAYS_IN_MONTH)
    : null

  const requiredMonthly = daysLeft != null && daysLeft > 0
    ? Math.ceil(remaining / (daysLeft / DAYS_IN_MONTH))
    : null

  const projectedDate = remaining > 0 && actualMonthly
    ? new Date(now + remaining / actualMonthly * DAYS_IN_MONTH * DAY)
    : null

  return {
    percent, remaining, daysLeft, requiredMonthly, actualMonthly, projectedDate,
    status: goalStatus(remaining, actualMonthly, requiredMonthly),
  }
}

function goalStatus(remaining: Minor, actual: Minor | null, required: Minor | null): GoalPlan['status'] {
  if (remaining === 0) return 'done'
  if (actual === null) return 'too-early'
  if (actual === 0) return 'no-progress'
  if (required === null) return 'no-deadline'
  return actual >= required ? 'on-track' : 'behind'
}
