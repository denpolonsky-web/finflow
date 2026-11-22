import { useRef, useState } from 'react'
import { Loader2, Trash2, EyeOff, Eye, ImagePlus, X } from 'lucide-react'
import {
  createCategory, updateCategory, deleteCategory, showCategory, isBuiltIn, isImageIcon,
  topLevelCategories, categoryChildren, isEssential,
} from '../../db/categories'
import { CategoryIcon } from '../ui/CategoryIcon'
import { useApp } from '../../store/AppContext'
import { Sheet, Field, inputCls, primaryBtn } from '../ui/Sheet'
import { fileToLogo } from '../../utils/logo'
import type { Category } from '../../types'

const ICONS = [
  '🏷️', '🛒', '🍔', '🚇', '🏠', '📱', '💊', '🎮', '👔', '📦', '💪', '✈️', '🎓', '🐾',
  '🔁', '💸', '💰', '💻', '🎁', '📈', '🚗', '⛽', '🧾', '🔧', '🎨', '📚', '☕', '🍺',
]

const COLORS = [
  '#4CAF50', '#FF8C42', '#2196F3', '#795548', '#00BCD4', '#E91E63', '#9C27B0',
  '#FF5722', '#FF9800', '#8BC34A', '#03A9F4', '#673AB7', '#607D8B', '#00C896',
]

interface Props {
  /** null — создание новой */
  category: Category | null
  onClose: () => void
}

/**
 * Монтируется только когда открыт (с `key`), поэтому начальное состояние
 * задаётся прямо в useState — как в ProfileSheet и TransactionSheet.
 */
export function CategorySheet({ category, onClose }: Props) {
  const { showToast } = useApp()
  const isEdit = Boolean(category)
  const builtIn = category ? isBuiltIn(category.id) : false

  const [name, setName] = useState(category?.name ?? '')
  const [icon, setIcon] = useState(category?.icon ?? '🏷️')
  const [color, setColor] = useState(category?.color ?? COLORS[0])
  const [type, setType] = useState<'expense' | 'income'>(
    category?.type === 'income' ? 'income' : 'expense',
  )
  // у подкатегории признак может быть унаследован от раздела — показываем
  // то, как он считается на самом деле, иначе галочка противоречила бы
  // «Структуре расходов»
  const [essential, setEssential] = useState(category ? isEssential(category.id) : false)
  const [parentId, setParentId] = useState<string | null>(category?.parentId ?? null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  /**
   * Логотип с диска. Картинка ужимается до квадрата 96 px и кладётся в тот же
   * `icon` `data:`-строкой — туда, где у встроенных брендов лежит путь
   * `/shops/*.png`. Поле ввода обнуляется, иначе повторный выбор того же файла
   * не вызовет `change` и будет выглядеть как «не сработало».
   */
  async function pickLogo(file: File | undefined) {
    if (!file) return
    try {
      setIcon(await fileToLogo(file))
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Не удалось загрузить логотип')
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  /**
   * Своих детей иметь нельзя и одновременно лежать внутри раздела: уровень
   * вложенности ровно один. У категории с подкатегориями выбор раздела просто
   * не показываем — так понятнее, чем молча отбрасывать его при сохранении.
   */
  const hasChildren = category ? categoryChildren(category.id).length > 0 : false
  const parents = topLevelCategories(type).filter(c => c.id !== category?.id)

  async function save() {
    if (busy || !name.trim()) return
    setBusy(true)
    try {
      if (category) {
        await updateCategory(category.id, { name, icon, color, type, essential, parentId })
        showToast('Категория обновлена')
      } else {
        await createCategory({ name, icon, color, type, essential, parentId })
        showToast('Категория добавлена')
      }
      onClose()
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!category || busy) return
    setBusy(true)
    try {
      const res = await deleteCategory(category.id)
      showToast(
        res === 'deleted' ? 'Категория удалена'
          : 'Категория скрыта — на ней есть операции или она встроенная',
      )
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open title={isEdit ? 'Категория' : 'Новая категория'}
      subtitle={builtIn ? 'Встроенная' : undefined} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <Field label="Название">
          <input value={name} onChange={e => setName(e.target.value)}
            placeholder="Например, Стройматериалы" className={inputCls} autoFocus={!isEdit} />
        </Field>

        <Field label="Тип">
          <div className="grid grid-cols-2 gap-2">
            {([['expense', 'Расход'], ['income', 'Доход']] as const).map(([id, label]) => (
              <button key={id} onClick={() => { setType(id); setParentId(null) }} disabled={builtIn}
                className={`py-2.5 rounded-xl text-xs font-semibold transition-all disabled:opacity-40 ${
                  type === id ? 'bg-accent text-white' : 'bg-bg-card2 text-text-secondary'}`}>
                {label}
              </button>
            ))}
          </div>
          {builtIn && (
            <p className="text-text-muted text-[11px] mt-1.5">
              У встроенной категории тип не меняется: на него опираются уже заведённые операции.
            </p>
          )}
        </Field>

        {/* Раздел: категория либо сама раздел, либо конкретика внутри одного
            из них («Пятёрочка» внутри «Продуктов»). Операция хранит
            подкатегорию, а разрезы, бюджеты и аномалии считают её по разделу. */}
        {!hasChildren && (
          <Field label="Раздел">
            <div className="flex flex-wrap gap-2">
              <button onClick={() => setParentId(null)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                  parentId === null ? 'bg-accent text-white' : 'bg-bg-card2 text-text-secondary'}`}>
                Сам раздел
              </button>
              {parents.map(p => (
                <button key={p.id} onClick={() => setParentId(p.id)}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium transition-all ${
                    parentId === p.id ? 'bg-accent text-white' : 'bg-bg-card2 text-text-secondary'}`}>
                  <CategoryIcon id={p.id} size={14} /> {p.name}
                </button>
              ))}
            </div>
            <p className="text-text-muted text-[11px] mt-1.5">
              Внутри раздела траты складываются с ним: «Магнит» уходит
              в «Продукты», «Озон» — в «Товары». В списке операций и в выгрузке
              остаётся сам магазин.
            </p>
          </Field>
        )}

        <Field label="Значок">
          {/* Логотип и эмодзи — одно и то же поле `icon`, поэтому выбор
              взаимоисключающий: эмодзи заменяет логотип и наоборот. Текущий
              логотип показываем отдельно — иначе в сетке эмодзи ничего
              не подсвечено и кажется, что значок не выбран. */}
          <div className="flex items-center gap-2 mb-2">
            {isImageIcon(icon)
              ? <img src={icon} alt="" className="w-12 h-12 rounded-xl object-cover flex-none" />
              : <span className="w-12 h-12 rounded-xl bg-bg-card2 flex items-center justify-center text-2xl flex-none">{icon}</span>}
            <div className="flex flex-col gap-1.5 min-w-0">
              <div className="flex gap-1.5">
                <button onClick={() => fileRef.current?.click()}
                  className="flex items-center gap-1.5 bg-bg-card2 rounded-lg px-2.5 py-1.5 text-[11px] text-text-secondary">
                  <ImagePlus size={13} /> {isImageIcon(icon) ? 'Другой логотип' : 'Загрузить логотип'}
                </button>
                {isImageIcon(icon) && (
                  <button onClick={() => setIcon(ICONS[0])}
                    className="flex items-center gap-1 bg-bg-card2 rounded-lg px-2.5 py-1.5 text-[11px] text-text-muted">
                    <X size={12} /> Убрать
                  </button>
                )}
              </div>
              <p className="text-text-muted text-[10px] leading-snug">
                Картинка обрежется по центру в квадрат 96 px и уедет вместе
                с категорией на другие устройства.
              </p>
            </div>
          </div>
          <input ref={fileRef} type="file" accept="image/*" className="hidden"
            onChange={e => { void pickLogo(e.target.files?.[0]) }} />
          <div className="flex flex-wrap gap-2">
            {ICONS.map(ic => (
              <button key={ic} onClick={() => setIcon(ic)}
                className={`w-10 h-10 rounded-xl text-lg flex items-center justify-center ${
                  icon === ic ? 'bg-accent' : 'bg-bg-card2'}`}>
                {ic}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Цвет">
          <div className="flex flex-wrap gap-2">
            {COLORS.map(c => (
              <button key={c} onClick={() => setColor(c)} aria-label={`Цвет ${c}`}
                className={`w-9 h-9 rounded-full ${color === c ? 'ring-2 ring-white' : ''}`}
                style={{ background: c }} />
            ))}
          </div>
        </Field>

        {type === 'expense' && (
          <label className="flex items-start gap-3 bg-bg-card2 rounded-xl p-3 cursor-pointer">
            <input type="checkbox" checked={essential}
              onChange={e => setEssential(e.target.checked)}
              className="mt-0.5 accent-[#6C63FF]" />
            <span className="text-text-secondary text-xs">
              Обязательная трата. На этом делении строится «Структура расходов»:
              что нельзя отключить против того, что можно.
            </span>
          </label>
        )}

        <button onClick={save} disabled={busy || !name.trim()}
          className={`${primaryBtn} flex items-center justify-center gap-2`}>
          {busy && <Loader2 size={16} className="animate-spin" />}
          {isEdit ? 'Сохранить' : 'Добавить'}
        </button>

        {isEdit && category && (
          category.isArchived ? (
            <button onClick={() => { void showCategory(category.id); onClose() }} disabled={busy}
              className="w-full h-11 rounded-xl bg-bg-card2 text-text-primary text-sm font-semibold flex items-center justify-center gap-2">
              <Eye size={15} /> Показать снова
            </button>
          ) : (
            <button onClick={remove} disabled={busy}
              className="w-full h-11 rounded-xl bg-accent-red/10 text-accent-red text-sm font-semibold flex items-center justify-center gap-2">
              {builtIn ? <><EyeOff size={15} /> Скрыть из выбора</> : <><Trash2 size={15} /> Удалить</>}
            </button>
          )
        )}

        <p className="text-text-muted text-[11px]">
          Встроенные категории скрываются, но не удаляются: на них ссылаются прошлые
          операции, и без них они остались бы без подписи.
        </p>
      </div>
    </Sheet>
  )
}
