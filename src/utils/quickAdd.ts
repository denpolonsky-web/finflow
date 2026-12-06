import { sanitizeMoneyInput } from './money'
import type { TransactionType } from '../types'

/**
 * Быстрый ввод по ссылке: `/?add=1&amount=500&title=Пятёрочка`.
 *
 * Зачем: на iOS нет ни ярлыков манифеста (`shortcuts` понимает только Android),
 * ни способа дотянуться до приложения мимо браузера. Зато есть «Команды»
 * (Shortcuts.app): команда спрашивает сумму и открывает такую ссылку, а дальше
 * приложение показывает форму с уже заполненными полями. Инструкция для
 * пользователя — в `SHORTCUTS.md`.
 *
 * ВАЖНО: ссылка только ОТКРЫВАЕТ форму, но ничего не сохраняет. Ссылку может
 * прислать кто угодно, а операция меняет баланс — запись всегда остаётся
 * подтверждением от человека. По той же причине здесь нет ни счёта, ни даты:
 * чем меньше полей проставлено за пользователя, тем меньше он подпишет не глядя.
 */
export interface QuickAdd {
  type: TransactionType
  /** Строка для поля суммы, как её ждёт `MoneyInput`. '0' — сумму не передали. */
  amountStr: string
  /** id категории; проверяется по справочнику уже в форме */
  categoryId?: string
  title?: string
}

/**
 * Что принимаем в `add`. `1` — расход: это самый частый случай, и короткая
 * ссылка `/?add=1` удобнее всего набирается руками в «Командах».
 */
const TYPES: Record<string, TransactionType> = {
  '1': 'expense',
  expense: 'expense',
  расход: 'expense',
  income: 'income',
  доход: 'income',
  transfer: 'transfer',
  перевод: 'transfer',
}

/** Длиннее в поле названия всё равно не видно, а в базу тащить незачем. */
const MAX_TITLE = 60

/** id категорий у нас строятся из латиницы и подчёркиваний (`groceries`, `other_exp`). */
const CATEGORY_ID = /^[a-z0-9_]{1,40}$/i

/**
 * Разбирает строку запроса. `null` — обычный запуск, формы быть не должно:
 * без этого любое открытие приложения заканчивалось бы открытым шитом.
 */
export function parseQuickAdd(search: string): QuickAdd | null {
  let params: URLSearchParams
  try {
    params = new URLSearchParams(search)
  } catch {
    return null
  }

  const raw = params.get('add')
  if (raw == null) return null
  const type = TYPES[raw.trim().toLowerCase()]
  if (!type) return null

  // через sanitizeMoneyInput, а не Number: нужна та же строка, что набирают
  // на экранном блоке цифр, вместе с её ограничениями (две цифры после запятой)
  const amountStr = sanitizeMoneyInput(params.get('amount') ?? '') || '0'

  const categoryRaw = params.get('category')?.trim()
  const categoryId = categoryRaw && CATEGORY_ID.test(categoryRaw) ? categoryRaw : undefined

  const titleRaw = params.get('title')?.trim()
  const title = titleRaw ? titleRaw.slice(0, MAX_TITLE) : undefined

  return { type, amountStr, categoryId, title }
}
