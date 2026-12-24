/**
 * Отправка изменений в облако.
 *
 * Приложение работает без сети: каждое изменение сначала ложится в очередь
 * на устройстве, а когда связь появляется, очередь уходит пачками.
 */

export interface QueueItem {
  id: string
  entity: string
  entityId: string
  operation: 'upsert' | 'delete'
  payload: Record<string, unknown> | null
}

export interface Chunk {
  entity: string
  operation: QueueItem['operation']
  items: QueueItem[]
}

const UPSERT_BATCH = 200
const DELETE_BATCH = 100

/**
 * В пачку попадают записи одного вида, с одной операцией и одинаковым набором полей.
 * Последнее важно: при пакетной записи строки приводятся к общему набору колонок,
 * и поле, которого в записи не было, затёрло бы значение на сервере пустым.
 */
export function planChunks(queue: QueueItem[]): Chunk[] {
  const groups = new Map<string, Chunk>()
  for (const item of queue) {
    const shape = item.operation === 'delete' ? '' : Object.keys(item.payload ?? {}).sort().join(',')
    const key = `${item.entity}|${item.operation}|${shape}`
    const group = groups.get(key)
    if (group) group.items.push(item)
    else groups.set(key, { entity: item.entity, operation: item.operation, items: [item] })
  }

  const chunks: Chunk[] = []
  for (const { entity, operation, items } of groups.values()) {
    const size = operation === 'delete' ? DELETE_BATCH : UPSERT_BATCH
    for (let i = 0; i < items.length; i += size) {
      chunks.push({ entity, operation, items: items.slice(i, i + size) })
    }
  }
  return chunks
}

/** Ответ сервера; `null` – ответа не было: истекло время или оборвалась связь. */
export type Outcome = { ok: true } | { ok: false; message: string; network: boolean } | null

export type Decision =
  /** доехало – запись можно убрать из очереди */
  | 'sent'
  /** подвела связь – запись остаётся и ждёт следующей попытки */
  | 'retry'
  /** сервер отказал по содержанию – только это считается неудачной попыткой */
  | 'rejected'

/**
 * Сбой сети – не вина записи. Если считать его неудачной попыткой,
 * плохая связь исчерпает лимит, и исправное изменение потеряется.
 */
export function decide(outcome: Outcome): Decision {
  if (outcome === null) return 'retry'
  if (outcome.ok) return 'sent'
  return outcome.network ? 'retry' : 'rejected'
}
