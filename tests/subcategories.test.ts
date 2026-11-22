import 'fake-indexeddb/auto'
import {
  DEFAULT_CATEGORIES, mergeCategories, setCategoryRegistry,
  rootCategoryId, isSubcategory, categoryChildren, topLevelCategories,
  inCategory, expandCategoryIds, isEssential, selectableCategories,
  createCategory, updateCategory,
} from '../src/db/categories'
import { db } from '../src/db'
import { byCategory, byDayBlocks, budgetRows, totals, anomalies } from '../src/utils/analytics'
import { applyFilters, buildReport, keyOf, EMPTY_FILTERS } from '../src/utils/report'
import { toMinor } from '../src/utils/money'
import type { Budget, CategoryRow, Range, Transaction } from '../src/types'

/**
 * Вложенность категорий: магазин — это конкретика внутри раздела, а не
 * отдельная статья расходов. Здесь проверяется и сам справочник, и то, что
 * ВСЯ аналитика сворачивает трату к разделу: иначе «Пятёрочка» торчала бы
 * в разрезах наравне с «Продуктами» и дробила картину.
 */

const checks: [string, boolean, string][] = []
const eq = (name: string, got: unknown, want: unknown) =>
  checks.push([name, JSON.stringify(got) === JSON.stringify(want), `получено ${JSON.stringify(got)}, ожидалось ${JSON.stringify(want)}`])

setCategoryRegistry(mergeCategories([]))

// ── Справочник ──────────────────────────────────────────────────────────────

eq('магазин продуктов лежит в «Продуктах»', rootCategoryId('pyaterochka'), 'groceries')
eq('Магнит — в «Продуктах»', rootCategoryId('magnit'), 'groceries')
eq('Чижик — в «Продуктах»', rootCategoryId('chizhik'), 'groceries')
eq('Ярче — в «Продуктах»', rootCategoryId('yarche'), 'groceries')
eq('Авито — в «Товарах»', rootCategoryId('avito'), 'shopping')
eq('ВБ — в «Товарах»', rootCategoryId('wb'), 'shopping')
eq('Озон — в «Товарах»', rootCategoryId('ozon'), 'shopping')
eq('DNS — в «Товарах»', rootCategoryId('dns'), 'shopping')
eq('Вкусно — и точка — в «Кафе»', rootCategoryId('vkusno'), 'food')
eq('Яндекс Go — в «Транспорте»', rootCategoryId('yandex_go'), 'transport')
eq('раздел сам себе корень', rootCategoryId('groceries'), 'groceries')
eq('неизвестный id возвращается как есть', rootCategoryId('нет-такой'), 'нет-такой')
eq('магазин — подкатегория', isSubcategory('magnit'), true)
eq('раздел — не подкатегория', isSubcategory('groceries'), false)

eq('очерёдность продуктовых сетей', categoryChildren('groceries').map(c => c.id),
  ['magnit', 'pyaterochka', 'chizhik', 'yarche'])
eq('подкатегория идёт сразу за разделом',
  selectableCategories('expense').map(c => c.id).slice(0, 5),
  ['groceries', 'magnit', 'pyaterochka', 'chizhik', 'yarche'])
eq('магазинов нет среди разделов', topLevelCategories('expense').some(c => c.id === 'wb'), false)
eq('«Товары» — раздел', topLevelCategories('expense').some(c => c.id === 'shopping'), true)

eq('операция магазина относится к разделу', inCategory('magnit', 'groceries'), true)
eq('операция магазина относится к себе', inCategory('magnit', 'magnit'), true)
eq('раздел не относится к своему магазину', inCategory('groceries', 'magnit'), false)
eq('чужой раздел не захватывает', inCategory('magnit', 'shopping'), false)
eq('раздел разворачивается в подкатегории',
  expandCategoryIds(['groceries']).sort(),
  ['chizhik', 'groceries', 'magnit', 'pyaterochka', 'yarche'])
eq('пустой список не трогаем', expandCategoryIds([]), [])

// Обязательность наследуется от раздела, но явный `false` сильнее.
eq('«Продукты» обязательны', isEssential('groceries'), true)
eq('магазин продуктов обязателен вслед за разделом', isEssential('magnit'), true)
eq('такси внутри транспорта — не обязательная трата', isEssential('yandex_go'), false)
eq('«Транспорт» обязателен', isEssential('transport'), true)
eq('развлечения не обязательны', isEssential('entertainment'), false)

// ── Вложенность не глубже одного уровня ─────────────────────────────────────

const row = (over: Partial<CategoryRow>): CategoryRow => ({
  id: 'x', name: 'X', icon: '🏷️', color: '#000', type: 'expense',
  isArchived: 0, isCustom: 1, sortOrder: 0,
  createdAt: '', updatedAt: '', deletedAt: null, ...over,
})

const deep = mergeCategories([row({ id: 'c_deep', name: 'Внук', parentId: 'magnit' })])
eq('внутрь подкатегории вложить нельзя', deep.find(c => c.id === 'c_deep')?.parentId, null)

const self = mergeCategories([row({ id: 'c_self', name: 'Сам себе', parentId: 'c_self' })])
eq('ссылка на себя снимается', self.find(c => c.id === 'c_self')?.parentId, null)

const ghost = mergeCategories([row({ id: 'c_ghost', name: 'Сирота', parentId: 'нет-такой' })])
eq('ссылка в пустоту снимается', ghost.find(c => c.id === 'c_ghost')?.parentId, null)

const mixed = mergeCategories([row({ id: 'c_mix', name: 'Доход в расходах', type: 'income', parentId: 'groceries' })])
eq('раздел другого типа не принимает', mixed.find(c => c.id === 'c_mix')?.parentId, null)

const ok = mergeCategories([row({ id: 'c_shop', name: 'Светофор', parentId: 'groceries' })])
eq('своя подкатегория встаёт в раздел', ok.find(c => c.id === 'c_shop')?.parentId, 'groceries')
eq('своя подкатегория идёт за родными магазинами',
  ok.filter(c => c.parentId === 'groceries').map(c => c.id),
  ['magnit', 'pyaterochka', 'chizhik', 'yarche', 'c_shop'])

const unnested = mergeCategories([row({ id: 'wb', name: 'Wildberries', parentId: null, isCustom: 0 })])
eq('встроенную подкатегорию можно вынести наверх', unnested.find(c => c.id === 'wb')?.parentId, null)

// ── Аналитика сворачивает к разделу ─────────────────────────────────────────

setCategoryRegistry(mergeCategories([]))

const at = (y: number, mo: number, d: number, h: number) => new Date(y, mo - 1, d, h, 0, 0).toISOString()

let seq = 0
const tx = (over: Partial<Transaction>): Transaction => ({
  id: `t${++seq}`, type: 'expense', amount: toMinor('100'),
  categoryId: 'groceries', accountId: 'a', title: '', date: at(2026, 3, 10, 12),
  excludeFromStats: 0, source: 'manual', createdAt: '', updatedAt: '', deletedAt: null, ...over,
})

const month = [
  tx({ categoryId: 'magnit', amount: toMinor('600') }),
  tx({ categoryId: 'pyaterochka', amount: toMinor('300') }),
  tx({ categoryId: 'groceries', amount: toMinor('100') }),
  tx({ categoryId: 'wb', amount: toMinor('400') }),
  tx({ categoryId: 'ozon', amount: toMinor('100') }),
]

const cats = byCategory(month)
eq('разрезов ровно два — «Продукты» и «Товары»', cats.map(c => c.categoryId), ['groceries', 'shopping'])
eq('раздел собрал свои магазины', cats[0].amount, toMinor('1000'))
eq('операции раздела посчитаны все', cats[0].count, 3)
eq('доля считается от всех расходов', Math.round(cats[0].share), 67)
eq('подкатегории внутри раздела', cats[0].children.map(c => c.categoryId), ['magnit', 'pyaterochka'])
eq('доля магазина — ВНУТРИ раздела', Math.round(cats[0].children[0].share), 60)
eq('трата прямо на разделе не попала в подкатегории',
  cats[0].children.reduce((s, c) => s + c.amount, 0), toMinor('900'))
eq('у раздела без магазинов подкатегорий нет',
  byCategory([tx({ categoryId: 'health', amount: toMinor('50') })])[0].children, [])

eq('разрез «Категория» сворачивает к разделу', keyOf(tx({ categoryId: 'wb' }), 'category'), 'shopping')
eq('разрез «Подкатегория» оставляет магазин', keyOf(tx({ categoryId: 'wb' }), 'subcategory'), 'wb')

const maps = { accounts: [], profiles: [] }
const report = buildReport(month, 'category', 'expense', maps)
eq('отчёт по категориям свёрнут к разделам', report.map(r => r.key), ['groceries', 'shopping'])
eq('сумма раздела в отчёте', report[0].value, toMinor('1000'))
const sub = buildReport(month, 'subcategory', 'expense', maps)
eq('отчёт по подкатегориям показывает магазины',
  sub.map(r => r.key), ['magnit', 'wb', 'pyaterochka', 'groceries', 'ozon'])

const day = byDayBlocks(month)
eq('в дне раздел, а не каждый магазин строкой',
  day[0].categories.map(c => c.categoryId), ['groceries', 'shopping'])
eq('сумма раздела в дне', day[0].categories[0].amount, toMinor('1000'))

// Обязательные/дискреционные: магазин продуктов считается обязательным.
const t = totals([
  tx({ categoryId: 'magnit', amount: toMinor('600') }),
  tx({ categoryId: 'yandex_go', amount: toMinor('400') }),
])
eq('магазин продуктов — обязательная трата', t.essential, toMinor('600'))
eq('такси — дискреционная', t.discretionary, toMinor('400'))

// Бюджет на раздел ловит траты магазинов.
const range: Range = { from: new Date(2026, 2, 1), to: new Date(2026, 2, 31, 23, 59), label: 'март' }
const budget = (over: Partial<Budget>): Budget => ({
  id: 'b', categoryId: 'groceries', amount: toMinor('2000'), period: 'month',
  updatedAt: '', deletedAt: null, ...over,
})
const brows = budgetRows([budget({})], month, range)
eq('лимит на раздел считает траты магазинов', brows[0].spent, toMinor('1000'))
eq('процент лимита', Math.round(brows[0].pct), 50)
eq('лимит на магазин считает только его',
  budgetRows([budget({ id: 'b2', categoryId: 'magnit', amount: toMinor('1000') })], month, range)[0].spent,
  toMinor('600'))

// Аномалии сравнивают разделы: смена сети — не всплеск трат.
const history = [
  [tx({ categoryId: 'pyaterochka', amount: toMinor('1000') })],
  [tx({ categoryId: 'pyaterochka', amount: toMinor('1000') })],
]
eq('смена магазина внутри раздела — не аномалия',
  anomalies([tx({ categoryId: 'magnit', amount: toMinor('1000') })], history), [])
eq('рост самого раздела аномалией остаётся',
  anomalies([tx({ categoryId: 'magnit', amount: toMinor('5000') })], history).map(a => a.categoryId),
  ['groceries'])

// ── Условия выборки ─────────────────────────────────────────────────────────

const picked = applyFilters(month, { ...EMPTY_FILTERS, categoryIds: ['groceries'] })
eq('выбор раздела забирает его магазины', picked.length, 3)
eq('чужой раздел в выборку не попал', picked.some(x => x.categoryId === 'wb'), false)
eq('можно выбрать один магазин',
  applyFilters(month, { ...EMPTY_FILTERS, categoryIds: ['magnit'] }).map(x => x.categoryId), ['magnit'])
eq('исключение раздела убирает и его магазины',
  applyFilters(month, { ...EMPTY_FILTERS, excludeCategoryIds: ['groceries'] }).length, 2)
eq('исключение сильнее включения',
  applyFilters(month, { ...EMPTY_FILTERS, categoryIds: ['groceries'], excludeCategoryIds: ['groceries'] }).length, 0)

// ── Запись в базу ───────────────────────────────────────────────────────────

await db.categories.clear()
await db.syncQueue.clear()

const own = await createCategory({ name: 'Светофор', icon: '🚦', color: '#000', type: 'expense', parentId: 'groceries' })
eq('своя подкатегория сохранена с разделом', (await db.categories.get(own.id))?.parentId, 'groceries')

const bad = await createCategory({ name: 'Внук', icon: '🏷️', color: '#000', type: 'expense', parentId: 'magnit' })
eq('внутрь подкатегории записать нельзя', (await db.categories.get(bad.id))?.parentId, null)

const wrongType = await createCategory({ name: 'Доход', icon: '🏷️', color: '#000', type: 'income', parentId: 'groceries' })
eq('раздел чужого типа в базу не уедет', (await db.categories.get(wrongType.id))?.parentId, null)

await updateCategory(own.id, { parentId: null })
eq('подкатегорию можно вынести наверх', (await db.categories.get(own.id))?.parentId, null)

await updateCategory('wb', { name: 'ВБ' })
eq('правка имени не теряет раздел', (await db.categories.get('wb'))?.parentId, 'shopping')
eq('раздел уехал в очередь синка явным значением',
  ((await db.syncQueue.where('entityId').equals('wb').last())?.payload as CategoryRow).parentId, 'shopping')

// родителем остаётся раздел с детьми — сам он вложиться не может
await updateCategory('groceries', { parentId: 'shopping' })
eq('раздел с подкатегориями вложить нельзя', (await db.categories.get('groceries'))?.parentId, null)

eq('пять новых магазинов на месте',
  DEFAULT_CATEGORIES.filter(c => ['magnit', 'pyaterochka', 'chizhik', 'yarche', 'avito'].includes(c.id)).length, 5)

/**
 * У БРЕНДА значок — логотип, а не эмодзи: выведенный текстом, он превратился бы
 * в «/shops/ozon.png» в списке. У обычных подкатегорий («Заправка», «Аптека»)
 * логотипа нет и не должно быть — там эмодзи.
 */
const BRANDS = ['magnit', 'pyaterochka', 'chizhik', 'yarche', 'vkusno', 'rostics',
  'burger_king', 'yandex_go', 'ozon', 'wb', 'dns', 'avito']
eq('у каждого бренда логотип, а не эмодзи',
  BRANDS.filter(id => !DEFAULT_CATEGORIES.find(c => c.id === id)?.icon.startsWith('/')), [])
eq('каждый бренд лежит в разделе',
  BRANDS.filter(id => !DEFAULT_CATEGORIES.find(c => c.id === id)?.parentId), [])

// ── Новые стандартные разделы ───────────────────────────────────────────────

eq('автомобиль — свой раздел, а не часть транспорта', rootCategoryId('car'), 'car')
eq('заправка — внутри автомобиля', rootCategoryId('fuel'), 'car')
eq('штрафы — внутри автомобиля', rootCategoryId('fines'), 'car')
eq('состав раздела «Автомобиль»', categoryChildren('car').map(c => c.id),
  ['fuel', 'parking', 'car_service', 'fines'])
eq('авиабилеты — внутри путешествий', rootCategoryId('flights'), 'travel')
eq('ж/д билеты — внутри путешествий', rootCategoryId('trains'), 'travel')
eq('состав раздела «Путешествия»', categoryChildren('travel').map(c => c.id),
  ['flights', 'trains', 'hotels'])
eq('состав раздела «ЖКХ и аренда»', categoryChildren('housing').map(c => c.id),
  ['rent', 'utilities', 'electricity'])
eq('коммуналка обязательна вслед за ЖКХ', isEssential('utilities'), true)
eq('аптека обязательна вслед за здоровьем', isEssential('pharmacy'), true)
eq('метро обязательно вслед за транспортом', isEssential('transit'), true)
eq('заправка не обязательна: раздел «Автомобиль» не помечен', isEssential('fuel'), false)
eq('налоги — обязательная трата', isEssential('taxes'), true)

// Новые разделы верхнего уровня должны быть именно разделами, а не висеть внутри чужих.
eq('новые разделы — верхнего уровня',
  ['car', 'beauty', 'home', 'kids', 'gifts_exp', 'taxes'].filter(id => isSubcategory(id)), [])
eq('новые доходные категории на месте',
  ['cashback', 'sale'].filter(id => !DEFAULT_CATEGORIES.some(c => c.id === id && c.type === 'income')), [])

// «Другое» обязано остаться последним в выборе: новые разделы вставлены перед ним.
const expensePicks = selectableCategories('expense').map(c => c.id)
eq('«Другое» по-прежнему в конце выбора', expensePicks[expensePicks.length - 1], 'other_exp')

// Ни один id не продублирован — иначе одна категория молча затёрла бы другую.
eq('дублей id в справочнике нет',
  DEFAULT_CATEGORIES.length, new Set(DEFAULT_CATEGORIES.map(c => c.id)).size)

let failed = 0
for (const [name, pass, d] of checks) { console.log(`${pass ? '  ok  ' : ' FAIL '} ${name}${pass ? '' : ' — ' + d}`); if (!pass) failed++ }
console.log(`\n${checks.length - failed}/${checks.length} проверок вложенности категорий пройдено`)
process.exit(failed ? 1 : 0)
