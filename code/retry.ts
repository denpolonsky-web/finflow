/**
 * Повтор зависшего запроса.
 *
 * Внешний сервис иногда не отвечает на отдельный запрос, хотя следующий проходит
 * сразу. Две короткие попытки надёжнее одной долгой, а ждать человеку столько же.
 */

export class RequestError extends Error {
  /** сервис молчит или связь оборвалась: повтор может помочь */
  readonly stalled: boolean

  constructor(message: string, stalled = false) {
    super(message)
    this.stalled = stalled
  }
}

/** Сколько ждать каждую попытку, мс. */
const ATTEMPTS_MS = [4000, 5000]

/** Повторяются только зависшие запросы: на отказ второй ответ будет таким же. */
export async function withRetry<T>(
  run: (timeoutMs: number) => Promise<T>,
  attempts = ATTEMPTS_MS,
): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await run(attempts[i])
    } catch (error) {
      const last = i >= attempts.length - 1
      if (last || !(error instanceof RequestError && error.stalled)) throw error
    }
  }
}
