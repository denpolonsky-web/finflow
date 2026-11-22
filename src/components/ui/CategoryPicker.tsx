import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { CategoryIcon } from './CategoryIcon'
import type { Category } from '../../types'

interface Props {
  /** уже отфильтрованный и отсортированный список: `selectableCategories(type)` */
  categories: Category[]
  value: string
  onChange: (id: string) => void
}

/**
 * Выбор категории кучками: один экран — один раздел со своими подкатегориями,
 * между разделами листаем вбок.
 *
 * Почему не плоский список: с двумя десятками разделов и магазинами внутри
 * них общая простыня чипов превращалась в кашу — глазами не видно, где
 * кончаются «Продукты» и начинаются «Товары». Кучка показывает ровно один
 * раздел целиком, и выбор сводится к «найти раздел → уточнить магазин».
 *
 * Листать можно тремя способами, и это намеренно: свайпом (телефон),
 * стрелками (мышь) и нажатием на раздел в верхней полоске (прыжок к далёкому
 * разделу без двадцати свайпов).
 */
export function CategoryPicker({ categories, value, onChange }: Props) {
  /**
   * Кучка = раздел + его подкатегории. «Сирота» — подкатегория, чей раздел
   * скрыт из выбора: она получает собственную кучку, иначе выбрать её было бы
   * нельзя вовсе, хотя сама она не скрыта.
   */
  const groups = useMemo(() => {
    const tops = categories.filter(c => !c.parentId)
    const topIds = new Set(tops.map(t => t.id))
    return [
      ...tops.map(top => ({ top, kids: categories.filter(k => k.parentId === top.id) })),
      ...categories
        .filter(c => c.parentId && !topIds.has(c.parentId))
        .map(top => ({ top, kids: [] as Category[] })),
    ]
  }, [categories])

  const scroller = useRef<HTMLDivElement>(null)
  const tabs = useRef<(HTMLButtonElement | null)[]>([])
  const [active, setActive] = useState(
    () => Math.max(0, groups.findIndex(g => g.top.id === value || g.kids.some(k => k.id === value))),
  )
  /**
   * Последняя категория, под которую мы уже подкрутили скролл. Нужна, чтобы
   * эффект ниже срабатывал ТОЛЬКО на смену выбора и не зависел от `active`:
   * иначе свайп без выбора тут же отматывало бы назад к выбранной кучке.
   */
  const synced = useRef<string | null>(null)

  function goTo(i: number, smooth = true) {
    const el = scroller.current
    if (!el || i < 0 || i >= groups.length) return
    el.scrollTo({ left: i * el.clientWidth, behavior: smooth ? 'smooth' : 'auto' })
    setActive(i)
  }

  // Открываемся на той кучке, где лежит выбранная категория: при правке
  // операции с «Магнитом» это «Продукты», а не первый попавшийся раздел.
  // На первом кадре — без анимации, дальше (смена типа операции) — с ней.
  useEffect(() => {
    if (synced.current === value) return
    const first = synced.current === null
    synced.current = value
    const i = groups.findIndex(g => g.top.id === value || g.kids.some(k => k.id === value))
    if (i < 0) return
    // `active` здесь не трогаем: источник правды — сам скролл, он поднимет
    // номер кучки через `onScroll`, и полоска со страницами не разъедутся.

    // Ширина нужна, чтобы отмотать на нужную страницу, а на первом кадре шит
    // ещё может не иметь размера. Тогда ждём кадр: без этого полоска разделов
    // показывала бы «Товары», а под ней лежали бы «Продукты».
    const jump = () => {
      const el = scroller.current
      if (!el) return
      if (el.clientWidth === 0) { requestAnimationFrame(jump); return }
      el.scrollTo({ left: i * el.clientWidth, behavior: first ? 'auto' : 'smooth' })
    }
    jump()
  }, [value, groups])

  // Полоска разделов едет за открытой кучкой — иначе активный раздел
  // уезжает за край и кажется, что ничего не выбрано.
  useEffect(() => {
    tabs.current[active]?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' })
  }, [active])

  if (!groups.length) return null

  // Смена типа операции (расход ↔ доход) меняет набор кучек, а `active`
  // остаётся прежним и может оказаться за краем нового списка — зажимаем.
  const idx = Math.min(active, groups.length - 1)
  const g = groups[idx]

  return (
    <div className="flex flex-col gap-2">
      {/* ── полоска разделов ── */}
      <div className="flex gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
        {groups.map((group, i) => (
          <button key={group.top.id} ref={el => { tabs.current[i] = el }} onClick={() => goTo(i)}
            className={`flex-none flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-all ${
              i === idx ? 'bg-accent text-white' : 'bg-bg-card2 text-text-secondary'}`}>
            <CategoryIcon id={group.top.id} size={14} /> {group.top.name}
          </button>
        ))}
      </div>

      {/* ── сами кучки: свайп со снапом по ширине ── */}
      <div ref={scroller}
        onScroll={e => {
          const el = e.currentTarget
          const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth))
          if (i !== active && i >= 0 && i < groups.length) setActive(i)
        }}
        className="flex overflow-x-auto snap-x snap-mandatory scrollbar-none rounded-2xl">
        {groups.map(group => (
          <div key={group.top.id} className="w-full flex-none snap-center bg-bg-card2/40 rounded-2xl p-3">
            {/* сам раздел — трата «вообще по разделу», без уточнения */}
            <button onClick={() => onChange(group.top.id)}
              className={`w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                value === group.top.id ? 'bg-accent text-white' : 'bg-bg-card2 text-text-primary'}`}>
              <CategoryIcon id={group.top.id} size={18} />
              <span className="truncate">{group.top.name}</span>
              {group.kids.length > 0 && (
                <span className={`ml-auto text-[10px] font-medium flex-none ${
                  value === group.top.id ? 'text-white/70' : 'text-text-muted'}`}>
                  без уточнения
                </span>
              )}
            </button>

            {group.kids.length > 0 ? (
              <div className="grid grid-cols-2 gap-1.5 mt-1.5">
                {group.kids.map(k => (
                  <button key={k.id} onClick={() => onChange(k.id)}
                    className={`flex items-center gap-1.5 pl-1.5 pr-2 py-1.5 rounded-lg text-[11px] font-medium border-l-2 min-w-0 transition-all ${
                      value === k.id ? 'bg-accent text-white' : 'bg-bg-card2/70 text-text-secondary'}`}
                    style={{ borderLeftColor: k.color }}>
                    <CategoryIcon id={k.id} size={15} />
                    <span className="truncate">{k.name}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-text-muted text-[10px] mt-2 px-1">
                Внутри раздела пока нет уточнений. Свои — в Настройках → Категории.
              </p>
            )}
          </div>
        ))}
      </div>

      {/* ── стрелки и счётчик: мышью вбок не свайпнёшь ── */}
      <div className="flex items-center justify-between">
        <button onClick={() => goTo(idx - 1)} disabled={idx === 0} aria-label="Предыдущий раздел"
          className="w-7 h-7 rounded-lg bg-bg-card2 flex items-center justify-center text-text-secondary disabled:opacity-25">
          <ChevronLeft size={15} />
        </button>
        <p className="text-text-muted text-[10px] truncate px-2">
          {g.top.name} · {idx + 1} из {groups.length}
        </p>
        <button onClick={() => goTo(idx + 1)} disabled={idx === groups.length - 1} aria-label="Следующий раздел"
          className="w-7 h-7 rounded-lg bg-bg-card2 flex items-center justify-center text-text-secondary disabled:opacity-25">
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  )
}
