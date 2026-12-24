import { useEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'

interface Props {
  open: boolean
  title: string
  subtitle?: string
  onClose: () => void
  children: ReactNode
}

/** Шторка снизу: в ней открываются все формы и подробности приложения. */
export function Sheet({ open, title, subtitle, onClose, children }: Props) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    // страница под шторкой не должна прокручиваться вместе с ней
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/40" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-w-lg flex-col overflow-hidden rounded-t-3xl bg-bg-card"
        style={{ maxHeight: '92dvh' }}
      >
        <div
          className="min-h-0 overflow-y-auto overscroll-contain"
          style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 1rem)' }}
        >
          <header className="sticky top-0 z-10 bg-bg-card px-5 py-3">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border" />
            <div className="flex items-start justify-between">
              <div>
                {subtitle && <p className="text-xs text-text-muted">{subtitle}</p>}
                <h2 className="text-xl font-semibold text-text-primary">{title}</h2>
              </div>
              <button
                onClick={onClose}
                aria-label="Закрыть"
                className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-bg-card2 text-text-secondary"
              >
                <X size={18} />
              </button>
            </div>
          </header>
          <div className="px-5 pb-8">{children}</div>
        </div>
      </div>
    </>
  )
}
