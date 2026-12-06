import { parseQuickAdd } from '../src/utils/quickAdd'
import { toMinor } from '../src/utils/money'

const checks: [string, boolean, string][] = []
const eq = (name: string, got: unknown, want: unknown) =>
  checks.push([name, JSON.stringify(got) === JSON.stringify(want), `получено ${JSON.stringify(got)}, ожидалось ${JSON.stringify(want)}`])

// ── Когда формы быть не должно ──────────────────────────────────────────────
// Обычный запуск приложения не должен открывать шит: это главная защита от
// «я просто открыл приложение, а оно просит ввести трату».

eq('пустая строка запроса — без формы', parseQuickAdd(''), null)
eq('чужие параметры не считаются быстрым вводом', parseQuickAdd('?utm_source=mail'), null)
eq('неизвестный тип операции отвергается', parseQuickAdd('?add=чтототам'), null)
eq('пустой add отвергается', parseQuickAdd('?add='), null)

// ── Тип операции ────────────────────────────────────────────────────────────

eq('add=1 — расход: самая короткая ссылка для «Команд»', parseQuickAdd('?add=1')?.type, 'expense')
eq('add=expense', parseQuickAdd('?add=expense')?.type, 'expense')
eq('add=income', parseQuickAdd('?add=income')?.type, 'income')
eq('add=transfer', parseQuickAdd('?add=transfer')?.type, 'transfer')
eq('русское название типа понимается', parseQuickAdd('?add=доход')?.type, 'income')
eq('регистр и пробелы не мешают', parseQuickAdd('?add=%20Expense%20')?.type, 'expense')

// ── Сумма ───────────────────────────────────────────────────────────────────

eq('сумма без копеек', parseQuickAdd('?add=1&amount=500')?.amountStr, '500')
eq('точка приводится к запятой', parseQuickAdd('?add=1&amount=500.50')?.amountStr, '500,50')
eq('запятая остаётся запятой', parseQuickAdd('?add=1&amount=500,50')?.amountStr, '500,50')
eq('сумма доходит до копеек целой', toMinor(parseQuickAdd('?add=1&amount=1500.55')!.amountStr), 150055)
// знак живёт в проводках, а не в сумме: минус из ссылки не должен ничего перевернуть
eq('минус отбрасывается', parseQuickAdd('?add=1&amount=-500')?.amountStr, '500')
eq('мусор вместо суммы — ноль, а не падение', parseQuickAdd('?add=1&amount=пятьсот')?.amountStr, '0')
eq('сумму не передали — ноль', parseQuickAdd('?add=1')?.amountStr, '0')
eq('третий знак после запятой отрезается', parseQuickAdd('?add=1&amount=10,999')?.amountStr, '10,99')
eq('пробелы внутри суммы не мешают', parseQuickAdd('?add=1&amount=1%20500')?.amountStr, '1500')

// ── Категория и название ────────────────────────────────────────────────────

eq('категория передаётся как есть', parseQuickAdd('?add=1&category=groceries')?.categoryId, 'groceries')
eq('подчёркивание в id допустимо', parseQuickAdd('?add=1&category=other_exp')?.categoryId, 'other_exp')
// id из ссылки всё равно сверяется со справочником в форме, но мусор не тащим
eq('посторонние символы в категории отбрасывают её', parseQuickAdd('?add=1&category=../../etc')?.categoryId, undefined)
eq('категорию не передали', parseQuickAdd('?add=1')?.categoryId, undefined)

eq('название передаётся', parseQuickAdd('?add=1&title=%D0%9F%D1%8F%D1%82%D1%91%D1%80%D0%BE%D1%87%D0%BA%D0%B0')?.title, 'Пятёрочка')
eq('пустое название не становится пустой строкой', parseQuickAdd('?add=1&title=%20%20')?.title, undefined)
eq('длинное название обрезается до 60', parseQuickAdd(`?add=1&title=${'я'.repeat(80)}`)?.title?.length, 60)

// ── Полная ссылка, какую делает команда на iOS ──────────────────────────────

eq('полный разбор ссылки из «Команд»',
  parseQuickAdd('?add=1&amount=1250&category=groceries&title=%D0%9C%D0%B0%D0%B3%D0%BD%D0%B8%D1%82'),
  { type: 'expense', amountStr: '1250', categoryId: 'groceries', title: 'Магнит' })

// строка запроса приходит и без «?» — из location.search она всегда с ним,
// но собирать ссылку руками в тестах и скриптах удобнее без
eq('работает и без ведущего вопросительного знака', parseQuickAdd('add=1&amount=99')?.amountStr, '99')

let failed = 0
for (const [name, pass, d] of checks) { console.log(`${pass ? '  ok  ' : ' FAIL '} ${name}${pass ? '' : ' — ' + d}`); if (!pass) failed++ }
console.log(`\n${checks.length - failed}/${checks.length} проверок быстрого ввода по ссылке пройдено`)
process.exit(failed ? 1 : 0)
