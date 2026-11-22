/**
 * Логотип своей категории: картинка с диска → маленькая квадратная `data:`-строка,
 * которая кладётся в поле `icon` ровно туда же, где у встроенных брендов лежит
 * путь `/shops/*.png`. Рисует её тот же `CategoryIcon`.
 *
 * Почему не файл и не отдельная таблица: `icon` уже синхронизируется между
 * устройствами как обычный текст, и логотип приезжает вместе с категорией сам.
 * Цена этого — размер строки, поэтому картинка ОБЯЗАТЕЛЬНО ужимается здесь,
 * а не кладётся как есть: снимок с телефона — это 3–5 МБ, они ушли бы
 * в IndexedDB, в очередь синка и в Supabase одной строкой и похоронили бы
 * отправку (пачки собираются по 200 записей, см. `planChunks`).
 */

/** Сторона итоговой картинки. 96 px хватает: крупнее иконки в интерфейсе нет. */
export const LOGO_SIZE = 96

/** Потолок для готовой `data:`-строки. При 96 px до него не дотягивается даже PNG с альфой. */
export const LOGO_MAX_BYTES = 60_000

/** Предел для ИСХОДНОГО файла: декодировать в память 50-мегабайтный tiff незачем. */
const SOURCE_MAX_BYTES = 12 * 1024 * 1024

/** Загружает файл в картинку через objectURL и обязательно его освобождает. */
function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Не удалось прочитать картинку')) }
    img.src = url
  })
}

/**
 * Вписывает картинку в квадрат по принципу «cover»: берётся центральный
 * квадрат оригинала. Обрезать по центру честнее, чем растягивать, — логотип
 * не должен поплыть по пропорциям.
 */
function drawSquare(img: HTMLImageElement): HTMLCanvasElement {
  const side = Math.min(img.naturalWidth, img.naturalHeight)
  const sx = (img.naturalWidth - side) / 2
  const sy = (img.naturalHeight - side) / 2

  const canvas = document.createElement('canvas')
  canvas.width = LOGO_SIZE
  canvas.height = LOGO_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Браузер не дал нарисовать картинку')
  // фон не заливаем: у логотипов бывает прозрачность, и белый квадрат
  // на тёмной карточке выглядел бы хуже, чем сам логотип
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, sx, sy, side, side, 0, 0, LOGO_SIZE, LOGO_SIZE)
  return canvas
}

/**
 * Файл → `data:`-строка для поля `icon`.
 * Бросает `Error` с текстом для пользователя — вызывающий показывает его тостом.
 */
export async function fileToLogo(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Это не картинка')
  if (file.size > SOURCE_MAX_BYTES) throw new Error('Картинка слишком большая — до 12 МБ')

  const canvas = drawSquare(await loadImage(file))

  // WebP заметно компактнее PNG на логотипах и умеет прозрачность. Если браузер
  // его не умеет, `toDataURL` молча отдаёт PNG — ловим это по префиксу,
  // а не по вере в поддержку.
  const candidates = [
    canvas.toDataURL('image/webp', 0.9),
    canvas.toDataURL('image/webp', 0.7),
    canvas.toDataURL('image/png'),
  ]
  const fit = candidates.find(d => d.startsWith('data:image/') && d.length <= LOGO_MAX_BYTES)
  if (!fit) throw new Error('Не получилось ужать логотип — попробуйте картинку попроще')
  return fit
}
