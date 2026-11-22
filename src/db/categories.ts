import { v4 as uuid } from 'uuid'
import { db } from './index'
import { enqueue } from './queue'
import type { Category, CategoryRow } from '../types'

/**
 * `essential: true` — обязательная трата. Делит расходы на то, что нельзя
 * отключить, и дискреционное; на этом строится половина аналитики.
 * TRANSFER_CATEGORY_ID — служебная категория для переводов между своими счетами:
 * без неё «Перевод» падал с TypeError, потому что подходящих категорий не было вовсе.
 */
export const TRANSFER_CATEGORY_ID = 'transfer'
export const ADJUST_EXPENSE_ID = 'adjust_exp'
export const ADJUST_INCOME_ID = 'adjust_inc'

/**
 * Встроенный справочник. Порядок здесь — курированный порядок выбора при вводе
 * операции (`sortOrder` в `mergeCategories`), поэтому ПОДКАТЕГОРИЯ ВСЕГДА ИДЁТ
 * СРАЗУ ЗА СВОИМ РОДИТЕЛЕМ, в нужной человеку очерёдности: у продуктовых сетей
 * это Магнит → Пятёрочка → Чижик → Ярче.
 *
 * Магазины и сервисы — это НЕ отдельные разделы расходов, а подкатегории
 * (`parentId`): конкретика внутри «Продуктов», «Кафе», «Транспорта», «Товаров».
 * Операция хранит конкретную подкатегорию, аналитика сворачивает её к корню.
 */
export const DEFAULT_CATEGORIES: Category[] = [
  // расходы
  { id: 'groceries',     name: 'Продукты',     icon: '🛒', color: '#4CAF50', type: 'expense', essential: true },
  // Продуктовые сети — подкатегории «Продуктов». Логотип вместо эмодзи:
  // иконка здесь — путь к картинке в `public/shops/`, см. `isImageIcon` ниже.
  { id: 'magnit',        name: 'Магнит',       icon: '/shops/magnit.png',      color: '#E30613', type: 'expense', parentId: 'groceries' },
  { id: 'pyaterochka',   name: 'Пятёрочка',    icon: '/shops/pyaterochka.png', color: '#E42313', type: 'expense', parentId: 'groceries' },
  { id: 'chizhik',       name: 'Чижик',        icon: '/shops/chizhik.png',     color: '#FFD400', type: 'expense', parentId: 'groceries' },
  { id: 'yarche',        name: 'Ярче!',        icon: '/shops/yarche.png',      color: '#5CB615', type: 'expense', parentId: 'groceries' },
  { id: 'food',          name: 'Кафе и еда',   icon: '🍔', color: '#FF8C42', type: 'expense' },
  // Сети фастфуда — подкатегории «Кафе и еды»: по ним идёт заметная доля трат
  // на еду, и в общей сумме по кафе они не различались.
  { id: 'vkusno',        name: 'Вкусно — и точка', icon: '/shops/vkusno.png',     color: '#F27A1A', type: 'expense', parentId: 'food' },
  { id: 'rostics',       name: 'Rostic’s',     icon: '/shops/rostics.png',    color: '#E0373A', type: 'expense', parentId: 'food' },
  { id: 'burger_king',   name: 'Бургер Кинг',  icon: '/shops/burgerking.png', color: '#D62300', type: 'expense', parentId: 'food' },
  { id: 'delivery',      name: 'Доставка еды', icon: '🛵', color: '#FFA000', type: 'expense', parentId: 'food' },
  { id: 'transport',     name: 'Транспорт',    icon: '🚇', color: '#2196F3', type: 'expense', essential: true },
  { id: 'transit',       name: 'Метро и автобус', icon: '🚌', color: '#1E88E5', type: 'expense', parentId: 'transport' },
  // Такси — подкатегория транспорта, но НЕ обязательная трата: признак задан
  // явно, иначе он унаследовался бы от «Транспорта» и раздул «обязательные».
  { id: 'yandex_go',     name: 'Яндекс Go',    icon: '/shops/yandexgo.png',   color: '#FFDD2D', type: 'expense', parentId: 'transport', essential: false },
  // Автомобиль — отдельный раздел, а не часть «Транспорта»: это принципиально
  // другие деньги (бак, ТО, штрафы), и смешивать их с проездом бессмысленно.
  // Раздел НЕ обязательный: у машины слишком разная роль у разных людей,
  // а нужный признак ставится галочкой в карточке категории.
  { id: 'car',           name: 'Автомобиль',   icon: '🚗', color: '#546E7A', type: 'expense' },
  { id: 'fuel',          name: 'Заправка',     icon: '⛽', color: '#EF6C00', type: 'expense', parentId: 'car' },
  { id: 'parking',       name: 'Парковка',     icon: '🅿️', color: '#3949AB', type: 'expense', parentId: 'car' },
  { id: 'car_service',   name: 'Сервис и ТО',  icon: '🔧', color: '#6D4C41', type: 'expense', parentId: 'car' },
  { id: 'fines',         name: 'Штрафы',       icon: '🚨', color: '#C62828', type: 'expense', parentId: 'car' },
  { id: 'housing',       name: 'ЖКХ и аренда', icon: '🏠', color: '#795548', type: 'expense', essential: true },
  { id: 'rent',          name: 'Аренда жилья', icon: '🔑', color: '#8D6E63', type: 'expense', parentId: 'housing' },
  { id: 'utilities',     name: 'Коммуналка',   icon: '🧾', color: '#A1887F', type: 'expense', parentId: 'housing' },
  { id: 'electricity',   name: 'Электричество', icon: '💡', color: '#FBC02D', type: 'expense', parentId: 'housing' },
  { id: 'telecom',       name: 'Связь',        icon: '📱', color: '#00BCD4', type: 'expense', essential: true },
  { id: 'mobile',        name: 'Мобильная связь', icon: '📶', color: '#00ACC1', type: 'expense', parentId: 'telecom' },
  { id: 'internet',      name: 'Интернет',     icon: '🌐', color: '#0097A7', type: 'expense', parentId: 'telecom' },
  { id: 'health',        name: 'Здоровье',     icon: '💊', color: '#E91E63', type: 'expense', essential: true },
  { id: 'pharmacy',      name: 'Аптека',       icon: '💊', color: '#D81B60', type: 'expense', parentId: 'health' },
  { id: 'doctor',        name: 'Врачи и анализы', icon: '🩺', color: '#AD1457', type: 'expense', parentId: 'health' },
  { id: 'beauty',        name: 'Красота и уход', icon: '💅', color: '#EC407A', type: 'expense' },
  { id: 'entertainment', name: 'Развлечения',  icon: '🎮', color: '#9C27B0', type: 'expense' },
  { id: 'clothes',       name: 'Одежда',       icon: '👔', color: '#FF5722', type: 'expense' },
  { id: 'shopping',      name: 'Товары',       icon: '📦', color: '#FF9800', type: 'expense' },
  // Маркетплейсы и магазины техники — подкатегории «Товаров».
  { id: 'ozon',          name: 'Озон',         icon: '/shops/ozon.png',  color: '#005BFF', type: 'expense', parentId: 'shopping' },
  { id: 'wb',            name: 'Wildberries',  icon: '/shops/wb.png',    color: '#CB11AB', type: 'expense', parentId: 'shopping' },
  { id: 'dns',           name: 'DNS',          icon: '/shops/dns.png',   color: '#F68B1F', type: 'expense', parentId: 'shopping' },
  { id: 'avito',         name: 'Авито',        icon: '/shops/avito.png', color: '#00AAFF', type: 'expense', parentId: 'shopping' },
  { id: 'home',          name: 'Дом и ремонт', icon: '🛠️', color: '#8D6E63', type: 'expense' },
  { id: 'sport',         name: 'Спорт',        icon: '💪', color: '#8BC34A', type: 'expense' },
  { id: 'travel',        name: 'Путешествия',  icon: '✈️', color: '#03A9F4', type: 'expense' },
  // Билеты и отели — внутри «Путешествий», а не «Транспорта»: перелёт раз в год
  // и метро каждый день — разные по смыслу траты, и в одном разделе
  // перелёт просто съедал бы всю картину проезда.
  { id: 'flights',       name: 'Авиабилеты',   icon: '🛫', color: '#0288D1', type: 'expense', parentId: 'travel' },
  { id: 'trains',        name: 'Ж/д билеты',   icon: '🚆', color: '#0277BD', type: 'expense', parentId: 'travel' },
  { id: 'hotels',        name: 'Отели',        icon: '🏨', color: '#039BE5', type: 'expense', parentId: 'travel' },
  { id: 'education',     name: 'Образование',  icon: '🎓', color: '#673AB7', type: 'expense' },
  { id: 'kids',          name: 'Дети',         icon: '🧸', color: '#FF7043', type: 'expense' },
  { id: 'pets',          name: 'Животные',     icon: '🐾', color: '#A1887F', type: 'expense' },
  { id: 'gifts_exp',     name: 'Подарки',      icon: '🎁', color: '#F06292', type: 'expense' },
  { id: 'taxes',         name: 'Налоги и госуслуги', icon: '🏛️', color: '#455A64', type: 'expense', essential: true },
  { id: 'subscriptions', name: 'Подписки',     icon: '🔁', color: '#5C6BC0', type: 'expense', essential: true },
  { id: 'other_exp',     name: 'Другое',       icon: '💸', color: '#607D8B', type: 'expense' },
  { id: ADJUST_EXPENSE_ID, name: 'Корректировка', icon: '⚖️', color: '#455A64', type: 'expense' },
  // доходы
  { id: 'salary',        name: 'Зарплата',     icon: '💰', color: '#00C896', type: 'income' },
  { id: 'freelance',     name: 'Фриланс',      icon: '💻', color: '#00BFA5', type: 'income' },
  { id: 'interest',      name: 'Проценты',     icon: '🏦', color: '#26C6DA', type: 'income' },
  { id: 'cashback',      name: 'Кэшбэк',       icon: '💳', color: '#4DB6AC', type: 'income' },
  { id: 'sale',          name: 'Продажа',      icon: '🏷️', color: '#009688', type: 'income' },
  { id: 'gift',          name: 'Подарок',      icon: '🎁', color: '#F06292', type: 'income' },
  { id: 'other_inc',     name: 'Другое',       icon: '📈', color: '#26A69A', type: 'income' },
  { id: ADJUST_INCOME_ID, name: 'Корректировка', icon: '⚖️', color: '#455A64', type: 'income' },
  // служебная
  { id: TRANSFER_CATEGORY_ID, name: 'Перевод', icon: '🔄', color: '#6C63FF', type: 'both' },
]

/** Служебные категории: не редактируются, не скрываются, в выборе не показываются. */
export const SERVICE_CATEGORY_IDS = new Set([TRANSFER_CATEGORY_ID, ADJUST_EXPENSE_ID, ADJUST_INCOME_ID])

export const isBuiltIn = (id: string) => DEFAULT_CATEGORIES.some(c => c.id === id)

/**
 * Встроенные + пользовательские. Чистая функция, покрыта тестами.
 *
 * Строка из базы с id встроенной категории — это ПЕРЕОПРЕДЕЛЕНИЕ: пользователь
 * переименовал, перекрасил или скрыл её. Сама встроенная при этом никуда
 * не девается, поэтому старые операции не теряют подпись.
 *
 * Служебные категории защищены от изменений здесь, а не в интерфейсе: иначе
 * переименованный «Перевод» разъехался бы с логикой, которая ищет его по id.
 */
export function mergeCategories(rows: CategoryRow[]): Category[] {
  const overrides = new Map(rows.filter(r => !r.deletedAt).map(r => [r.id, r]))

  /**
   * Встроенные нумеруются по индексу в DEFAULT_CATEGORIES, свои идут ПОСЛЕ них.
   * Без явной нумерации у встроенных sortOrder был undefined (→ 0), и выбор
   * при вводе операции схлопывался в алфавит: «Другое» всплывало наверх,
   * «Продукты» падали в середину списка. Курированный порядок сохраняем.
   */
  const builtIns: Category[] = DEFAULT_CATEGORIES.map((base, i) => {
    const o = overrides.get(base.id)
    if (!o || SERVICE_CATEGORY_IDS.has(base.id)) return { ...base, sortOrder: i }
    return {
      ...base,
      name: o.name || base.name,
      icon: o.icon || base.icon,
      color: o.color || base.color,
      // `undefined` — поле не трогали, берём встроенное; `null` — пользователь
      // осознанно вынес категорию на верхний уровень, и это надо сохранить
      parentId: o.parentId !== undefined ? o.parentId : base.parentId,
      essential: o.essential ?? base.essential,
      isArchived: o.isArchived,
      sortOrder: i,
    }
  })

  const offset = DEFAULT_CATEGORIES.length
  const custom: Category[] = rows
    .filter(r => !r.deletedAt && r.isCustom === 1 && !isBuiltIn(r.id))
    .map(r => ({
      id: r.id, name: r.name, icon: r.icon, color: r.color, type: r.type,
      parentId: r.parentId ?? null,
      essential: r.essential, isArchived: r.isArchived, isCustom: 1 as const,
      sortOrder: offset + (r.sortOrder ?? 0),
    }))

  return sortNested(normalizeParents([...builtIns, ...custom]))
}

/**
 * Вложенность ровно одного уровня. Ссылка на себя, на несуществующую категорию
 * и на категорию, у которой самой есть родитель, снимается — иначе разрезы
 * зациклились бы на свёртке к корню, а родитель-подкатегория прятал бы свои
 * операции на два уровня вглубь, где их уже никто не ищет.
 *
 * Родитель и ребёнок обязаны быть одного типа: «Зарплата» внутри «Продуктов»
 * сложилась бы с расходами и перевернула бы итоги.
 */
function normalizeParents(list: Category[]): Category[] {
  const byId = new Map(list.map(c => [c.id, c]))
  return list.map(c => {
    if (!c.parentId) return c.parentId === undefined ? c : { ...c, parentId: null }
    const p = byId.get(c.parentId)
    const ok = Boolean(p) && c.parentId !== c.id && !p!.parentId
      && p!.type === c.type && !SERVICE_CATEGORY_IDS.has(c.id) && !SERVICE_CATEGORY_IDS.has(p!.id)
    return ok ? c : { ...c, parentId: null }
  })
}

/**
 * Подкатегория встаёт сразу за своим родителем, сохраняя свой порядок внутри.
 * Без этого своя подкатегория «Магнита» уезжала бы в конец списка — туда, где
 * идут все пользовательские, — и в выборе оказывалась бы оторванной от раздела.
 */
function sortNested(list: Category[]): Category[] {
  const children = new Map<string, Category[]>()
  for (const c of list) {
    if (!c.parentId) continue
    children.set(c.parentId, [...(children.get(c.parentId) ?? []), c])
  }
  const out: Category[] = []
  for (const c of list) {
    if (c.parentId) continue
    out.push(c)
    for (const kid of children.get(c.id) ?? []) out.push(kid)
  }
  // пересобираем sortOrder по итоговому порядку: он же порядок выбора
  return out.map((c, i) => ({ ...c, sortOrder: i }))
}

/**
 * Реестр, из которого читают синхронные хелперы.
 *
 * Зачем он: `categoryName` и `getCategory` зовутся из чистых утилит
 * (`analytics.ts`, `report.ts`) и из десятка экранов. Сделать их асинхронными
 * значило бы переписать всё приложение, поэтому список держим в памяти
 * и обновляем из базы в одном месте — `CategoriesProvider`.
 *
 * Стартовое значение — встроенные категории: до загрузки из базы подписи
 * уже корректны, и приложение работает даже если таблица пуста.
 */
let registry = new Map(DEFAULT_CATEGORIES.map(c => [c.id, c]))
let registryList: Category[] = DEFAULT_CATEGORIES

export function setCategoryRegistry(list: Category[]): void {
  registryList = list
  registry = new Map(list.map(c => [c.id, c]))
}

/** Текущий справочник целиком, включая скрытые. */
export const allCategories = (): Category[] => registryList

export function getCategory(id: string): Category | undefined {
  return registry.get(id)
}

export function categoryIcon(id: string): string {
  return registry.get(id)?.icon ?? '💳'
}

/**
 * Иконка категории — это либо эмодзи, либо картинка: путь в `public/` у
 * встроенных брендов и `data:`-строка у логотипа, который пользователь
 * загрузил сам. Эмодзи не может начаться ни со слэша, ни с `data:`,
 * так что ложных срабатываний нет.
 *
 * Рисует это `CategoryIcon`, текстом такую иконку выводить нельзя — иначе
 * в списке появится сырой путь (или килобайт base64) вместо логотипа.
 */
export function isImageIcon(icon: string): boolean {
  return icon.startsWith('/') || icon.startsWith('data:image/')
}

export function categoryName(id: string): string {
  return registry.get(id)?.name ?? 'Без категории'
}

export function categoryColor(id: string): string {
  return registry.get(id)?.color ?? '#607D8B'
}

// ─────────────────────────────────────────────────────────────────────────────
// Вложенность: подкатегории и свёртка к разделу
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Раздел, в который попадает трата: сам id, если это категория верхнего уровня,
 * и id родителя, если это подкатегория. На этом держится ВСЯ аналитика:
 * операция хранит «Пятёрочку», а в разрезах, бюджетах и аномалиях она считается
 * «Продуктами». Неизвестный id возвращается как есть — операции из прошлых
 * версий не должны схлопываться в «Без категории».
 *
 * Уровень ровно один (`normalizeParents`), поэтому обхода вверх по цепочке нет
 * и зациклиться здесь нечему.
 */
export function rootCategoryId(id: string): string {
  return registry.get(id)?.parentId || id
}

/** Это подкатегория, а не раздел верхнего уровня. */
export const isSubcategory = (id: string): boolean => Boolean(registry.get(id)?.parentId)

/** Подкатегории раздела, в порядке справочника. Скрытые тоже здесь. */
export function categoryChildren(parentId: string): Category[] {
  return registryList.filter(c => c.parentId === parentId)
}

/** Только разделы верхнего уровня — то, по чему строятся разрезы и бюджеты. */
export function topLevelCategories(type?: 'expense' | 'income'): Category[] {
  return registryList.filter(c => !c.parentId
    && !SERVICE_CATEGORY_IDS.has(c.id)
    && (!type || c.type === type || c.type === 'both'))
}

/**
 * Операция с категорией `txCategoryId` относится к `id` — самой категории
 * или любой её подкатегории. Этим считаются бюджеты и собираются условия
 * выборки: лимит на «Продукты» обязан ловить траты в «Магните».
 */
export function inCategory(txCategoryId: string, id: string): boolean {
  return txCategoryId === id || rootCategoryId(txCategoryId) === id
}

/**
 * Разворачивает список категорий, добавляя к каждому разделу его подкатегории.
 * Нужен фильтрам: выбрав «Товары», человек ждёт в выборке и Озон, и ВБ,
 * а операции хранят именно подкатегорию.
 */
export function expandCategoryIds(ids: string[]): string[] {
  if (!ids.length) return ids
  const set = new Set(ids)
  for (const c of registryList) {
    if (c.parentId && set.has(c.parentId)) set.add(c.id)
  }
  return [...set]
}

/**
 * Обязательная ли трата. У подкатегории признак может быть не задан — тогда
 * он берётся у раздела: магазин продуктов обязателен ровно настолько же,
 * насколько сами продукты. Явный `false` у подкатегории сильнее (такси внутри
 * транспорта), поэтому здесь `??`, а не `||`.
 */
export function isEssential(id: string): boolean {
  const c = registry.get(id)
  if (!c) return false
  if (c.essential !== undefined) return c.essential
  return (c.parentId ? registry.get(c.parentId)?.essential : undefined) ?? false
}

/** Категории, доступные пользователю при выборе: без служебных и без скрытых. */
export function selectableCategories(type: 'expense' | 'income'): Category[] {
  return registryList
    .filter(c => (c.type === type || c.type === 'both')
      && !SERVICE_CATEGORY_IDS.has(c.id)
      && !c.isArchived)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name))
}

// ─────────────────────────────────────────────────────────────────────────────
// Правка справочника
// ─────────────────────────────────────────────────────────────────────────────

export interface CategoryInput {
  name: string
  icon: string
  color: string
  type: 'expense' | 'income'
  /** раздел, внутри которого живёт категория; null или пусто — верхний уровень */
  parentId?: string | null
  essential?: boolean
}

/**
 * Проверка родителя перед записью. Повторяет правила `normalizeParents`,
 * но на входе: негодная ссылка не должна доехать до базы и до других устройств.
 * Родителем может быть только живой раздел верхнего уровня того же типа.
 */
function normalizeParent(parentId: string | null | undefined, selfId: string, type: string): string | null {
  if (!parentId || parentId === selfId) return null
  const p = registry.get(parentId)
  if (!p || p.parentId || p.type !== type) return null
  if (SERVICE_CATEGORY_IDS.has(parentId) || SERVICE_CATEGORY_IDS.has(selfId)) return null
  // у категории, которая сама уже кому-то родитель, родителя быть не может:
  // иначе получилось бы два уровня
  if (registryList.some(c => c.parentId === selfId)) return null
  return parentId
}

async function saveRow(row: CategoryRow): Promise<void> {
  await db.categories.put(row)
  await enqueue('category', row.id, 'upsert', row)
}

export async function createCategory(i: CategoryInput): Promise<CategoryRow> {
  const now = new Date().toISOString()
  const row: CategoryRow = {
    // префикс, чтобы свой id никогда не столкнулся со встроенным
    id: `c_${uuid()}`,
    name: i.name.trim() || 'Без названия',
    icon: i.icon || '🏷️',
    color: i.color || '#607D8B',
    type: i.type,
    parentId: normalizeParent(i.parentId, '', i.type),
    essential: i.essential ?? false,
    isArchived: 0,
    isCustom: 1,
    sortOrder: await db.categories.count(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  }
  await saveRow(row)
  return row
}

/**
 * Правка категории. Для встроенной создаётся строка-переопределение с тем же id:
 * сама встроенная остаётся в коде, поэтому исторические операции не теряют подпись.
 */
export async function updateCategory(id: string, patch: Partial<CategoryInput> & { isArchived?: 0 | 1 }): Promise<void> {
  if (SERVICE_CATEGORY_IDS.has(id)) return        // служебные не трогаем
  const now = new Date().toISOString()
  const existing = await db.categories.get(id)
  const base = existing ?? registry.get(id)
  if (!base) return

  const type = (patch.type ?? base.type) as CategoryRow['type']
  await saveRow({
    id,
    name: patch.name?.trim() || base.name,
    icon: patch.icon || base.icon,
    color: patch.color || base.color,
    type,
    // `undefined` в патче — раздел не трогали; `null` — вынесли наверх.
    // Пишем всегда явным значением: `undefined` исчезнет при сериализации
    // в JSON, и на сервере останется прежний родитель (та же ловушка, что S2).
    parentId: normalizeParent(
      patch.parentId !== undefined ? patch.parentId : (existing?.parentId ?? base.parentId),
      id, type,
    ),
    essential: patch.essential ?? base.essential ?? false,
    isArchived: patch.isArchived ?? (existing?.isArchived ?? 0),
    isCustom: existing?.isCustom ?? (isBuiltIn(id) ? 0 : 1),
    sortOrder: existing?.sortOrder ?? (registry.get(id)?.sortOrder ?? 0),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    deletedAt: null,
  })
}

export const hideCategory = (id: string) => updateCategory(id, { isArchived: 1 })
export const showCategory = (id: string) => updateCategory(id, { isArchived: 0 })

/**
 * Насовсем удалить можно только свою категорию и только если на ней нет операций:
 * иначе они осиротеют и в разрезах превратятся в «Без категории».
 */
export async function deleteCategory(id: string): Promise<'deleted' | 'hidden' | 'blocked'> {
  if (SERVICE_CATEGORY_IDS.has(id) || isBuiltIn(id)) {
    await hideCategory(id)
    return 'hidden'                               // встроенную только прячем
  }
  const used = await db.transactions.where('categoryId').equals(id).count()
  if (used > 0) {
    await hideCategory(id)
    return 'hidden'
  }
  await db.categories.delete(id)
  await enqueue('category', id, 'delete', null)
  return 'deleted'
}
