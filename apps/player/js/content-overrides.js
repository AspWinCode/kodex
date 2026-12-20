/* ============ KODEX OS — применение правок Studio ============ *
 * Studio (apps/studio) хранит созданные/изменённые методистом дела через
 * общий сервис content-api (packages/game-data/merge.js) — это сетевой
 * вызов, поэтому асинхронный. Здесь, до старта остальной логики (state.js,
 * app.js), эти правки накладываются на CASES «на месте» — весь остальной
 * код Player не знает и не должен знать, что часть дел пришла не из сида,
 * а из Studio. app.js обязан дождаться window.__CONTENT_READY__ перед
 * первым route().
 * ------------------------------------------------------------------- */
'use strict';

/* Локальные исправления формулировок кампании после слияния со Studio.
 * Не меняют ID, тесты, прогресс и опубликованные материалы в хранилище. */
function refineLearnerCases(cases) {
  function textEach(c, edit) {
    for (const key of ['task', 'goal', 'anno', 'starter']) {
      if (typeof c[key] === 'string') c[key] = edit(c[key]);
    }
    for (const rows of [c.briefing, c.versions, c.finale]) {
      for (const row of rows || []) if (typeof row.text === 'string') row.text = edit(row.text);
    }
    for (const mat of c.materials || []) {
      if (Array.isArray(mat.body)) mat.body = mat.body.map(item =>
        typeof item === 'string' ? edit(item) :
          typeof item?.code === 'string' ? { ...item, code: edit(item.code) } : item);
    }
  }

  // Required documents explain a similar pattern, not the answer to copy.
  const analogies = {
    applyDiscount: { code: 'def addBonus(points, bonus=5):\n    return points + bonus\n# addBonus(10) → 15, addBonus(10, 2) → 12' },
    countNetwork: 'Начните с текущей записи. Представьте дерево: А ведёт Б и В; у Б есть Г. Сколько контактов в ветке Б? Прибавьте эту сумму и сумму ветки В к одному контакту А.',
    logContact: { code: 'books_read = 0\ndef finish_book():\n    global books_read\n    books_read += 1\n    return books_read' },
    buildFullDossier: 'Потренируйтесь на другом наборе: у каждой книги есть название и список отзывов. Для каждой книги отдельно посчитайте отзывы, содержащие слово «смешно», и добавьте итоговую запись в общий список.',
    countVerifiedNetwork: 'Узел А не подтверждён, его дочерний узел Б подтверждён. Итог для А — один: сама А не считается, но это не повод пропускать Б. Отдельно решите, сколько даёт текущая запись, и отдельно обойдите её детей.',
    buildBarChart: { code: 'chart = new_chart()\nchart.bar(["Книги", "Комиксы"], [3, 5])\nchart.title("Чтение за месяц")\n# chart.spec хранит описание графика' },
    buildLineChart: { code: 'chart = new_chart()\nchart.line([1, 2, 3], [12, 14, 11])\nchart.title("Температура по дням")' },
    buildHistogram: { code: 'chart = new_chart()\nchart.hist([10, 11, 12, 18, 19, 20], 2)\n# Наблюдения попадут в два интервала.' },
  };

  for (const c of cases) {
    const analogy = analogies[c.fnName];
    if (analogy && Object.hasOwn(analogies, c.fnName)) {
      for (const mat of c.materials || []) {
        if (mat.key && Array.isArray(mat.body)) mat.body = mat.body.map(item =>
          typeof item?.code === 'string' && item.code.includes('def ' + c.fnName + '(') ? analogy : item);
      }
    }
    if (c.num === 'ДЕЛО-001') {
      textEach(c, s => s.replace(/print\((["'])Как\1\s*,\s*(["'])дела\2\s*,\s*(["'])\?\3\)/g, 'print("Как", "дела?")'));
    } else if (c.num === 'ДЕЛО-004' &&
      c.evidence?.some(ev => ev.tests?.some(t => t.expect === 'Всего фруктов: 7'))) {
      textEach(c, s => s.replace(/Всего фруктов: 7\.(?=$|[\s"»])/g, 'Всего фруктов: 7'));
    } else if (c.num === 'ДЕЛО-016' && /\btime_str\b/.test(c.task || '')) {
      const mat = (c.materials || []).find(m => m.title === 'Несколько print подряд');
      if (Array.isArray(mat?.body)) {
        mat.body.push('Буква f перед кавычками позволяет подставить значение переменной внутрь фигурных скобок. Сами скобки в выводе не появятся.',
          { code: 'sector = "Север"\nprint(f"Сектор: {sector}")\n# Вывод: Сектор: Север' });
      }
      c.example = 'При agent = "Лис", location = "Мост", time_str = "08:00":\nАгент: Лис\nТочка: Мост\nВремя: 08:00';
    } else if (c.num === 'ДЕЛО-022' && !c.fnName && /\blst\b/.test(c.task || '')) {
      c.task = 'В lst уже загружен список чисел. Напечатайте индекс первого отрицательного числа, считая с нуля. Если отрицательных чисел нет, напечатайте -1.';
      c.example = 'lst = [4, -2, -8] → 1';
      textEach(c, s => s
        .replace('сообщить его номер', 'сообщить его индекс (счёт начинается с нуля)')
        .replace('сообщаем номер', 'сообщаем индекс')
        .replace('Сбой на третьей позиции', 'Сбой по индексу 3'));
    } else if (c.num === 'ДЕЛО-023' && !c.fnName && /\blistA\b/.test(c.task || '')) {
      c.task = 'Напечатайте, сколько элементов списка listA встречаются в listB. Каждый элемент listA считается отдельно, даже если его значение уже встречалось. Повторы в listB не увеличивают счётчик.';
      c.example = 'listA = [8, 8, 3], listB = [8, 8] → 2';
      textEach(c, s => s.replace('Меня интересует не разница, а пересечение — сколько кодов встречается в обоих списках одновременно.',
        'Посчитайте все записи первого списка, чей код хотя бы раз встречается во втором.'));
    } else if (c.num === 'ДЕЛО-027' && !c.fnName && /\bscore\b/.test(c.task || '')) {
      const prefix = c.starter?.trim();
      if (prefix?.split('\n').every(line => line.trim().startsWith('#'))) {
        c.starter = prefix + '\n\nstatus = ""  # Замените значение по условиям задачи\ndossier = {"name": name, "status": status}\n# Напечатайте dossier\n';
      }
      c.example = 'name = "Лис", score = 40 → {\'name\': \'Лис\', \'status\': \'средний риск\'}';
      if (c.goal?.includes('buildDossier')) c.goal = 'Вычислите уровень риска и напечатайте словарь с именем и статусом.';
      textEach(c, s => s
        .replace('функция buildDossier должна возвращать сразу и имя, и статус риска — одной записью', 'напечатайте имя и статус риска вместе, одним словарём')
        .replace('Когда нужно вернуть сразу несколько связанных значений', 'Когда нужно хранить несколько связанных значений')
        .replace('В заготовке ниже эта запись уже расставлена — заполните только вычисление status.', 'В заготовке есть словарь dossier. Вычислите status, затем напечатайте dossier.')
        .replace(/if\s*\/\s*else if\s*\/\s*else/g, 'if / elif / else'));
      const recordMaterial = c.materials?.find(m => m.title === 'Именованная запись');
      if (Array.isArray(recordMaterial?.body)) recordMaterial.body = recordMaterial.body.map(item =>
        item?.code?.startsWith('return {') ? { code: 'book = {"title": "Маяк", "pages": 80}\nprint(book)  # печатаем весь словарь, а не только одно поле' } : item);
    } else if (c.num === 'ДЕЛО-028' && !c.fnName && /\bkeyword\b/.test(c.task || '')) {
      c.task = 'Напечатайте список имён в исходном порядке. Включайте имя, если заметка note содержит подстроку keyword, даже внутри слова. Заглавные и строчные буквы различаются.';
      c.example = 'keyword = "код": подходит "кодировка", но не "Кодировка".';
      if (c.goal?.includes('findMatches')) c.goal = 'Напечатайте список имён, чьи заметки содержат заданную подстроку.';
      textEach(c, s => s
        .replace('Соберите findMatches: функция должна найти всех фигурантов, в чьих заметках встречается одно и то же слово.', 'Найдите все заметки с заданной подстрокой и напечатайте список имён из этих записей.')
        .replace('Слово для поиска я передам отдельно', 'Подстрока для поиска уже передана в keyword')
        .replace('встречается ли слово внутри текста', 'встречается ли подстрока внутри текста с учётом регистра'));
    } else if (c.num === 'ДЕЛО-031' && !c.fnName && /\bnames\b/.test(c.task || '')) {
      if (c.goal?.includes('uniqueSuspects')) c.goal = 'Напечатайте отсортированный список уникальных имён.';
      textEach(c, s => s
        .replace('и желательно по алфавиту', 'обязательно по алфавиту')
        .replace('Соберите uniqueSuspects, которая возвращает уникальные имена по алфавиту.', 'Удалите повторы, отсортируйте имена, затем напечатайте итоговый список.')
        .replace('то, что нужно для проверки авточекером', 'именно этот список нужно напечатать для проверки'));
      const sortingMaterial = c.materials?.find(m => m.title === 'Уникальные и по порядку');
      if (Array.isArray(sortingMaterial?.body)) sortingMaterial.body = sortingMaterial.body.map(item =>
        item?.code?.includes('def uniqueSuspects(') ? { code: 'sizes = [42, 38, 42]\nordered = sorted(set(sizes))\nprint(ordered)  # [38, 42]' } : item);
      c.example = 'names = ["Яна", "Яна", "Борис"] → [\'Борис\', \'Яна\']';
    } else if (c.num === 'ДЕЛО-040' && c.fnName === 'buildFullDossier') {
      c.task = 'Верните список словарей в исходном порядке. У каждой входной записи есть name, score и notes. В выходной записи три поля: name — имя, status — «высокий риск» при score ≥ 70, «средний риск» при 40 ≤ score < 70, иначе «низкий риск»; mentions — число заметок с подстрокой keyword (с учётом регистра). Считайте заметки, а не количество вхождений в каждой заметке.';
      c.example = 'Для записи {"name": "Лис", "score": 40, "notes": ["код: код", "журнал"]} при keyword = "код":\n[{"name": "Лис", "status": "средний риск", "mentions": 1}]';
    } else if (c.num === 'ДЕЛО-045' && c.fnName === 'toGrid') {
      textEach(c, s => s.replace('должно точно делиться на rows × cols', 'должно быть ровно rows × cols'));
    } else if (c.num === 'ДЕЛО-047' && c.fnName === 'randomSample') {
      const right = c.versions?.find(v => v.correct);
      if (right) right.text = 'Одинаковый seed и одинаковые вызовы дают ту же выборку. Это позволяет повторить проверку, но само совпадение не доказывает подделку.';
      for (const line of c.finale || []) {
        if (typeof line.text === 'string' && line.text.includes('Одинаковый seed')) {
          line.text = 'Выборку удалось воспроизвести. Теперь её можно сравнить с отчётом по номерам, не делая выводов заранее.';
        }
      }
      textEach(c, s => s.replace('При одном и том же seed любой следующий вызов np.random выдаст одну и ту же последовательность — сколько бы раз её ни повторяли.',
        'Сбросьте генератор на тот же seed и повторите ту же последовательность вызовов: получите ту же выборку.'));
    }
  }
}

function reportOrder(versions, cs, random = Math.random) {
  const size = versions.length;
  const order = cs.versionOrder;
  if (Array.isArray(order) && order.length === size &&
      order.every(n => Number.isInteger(n) && n >= 0 && n < size) &&
      new Set(order).size === size) return order;
  const indices = versions.map((_, i) => i);
  for (let i = size - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  cs.versionOrder = indices;
  return indices;
}

function isChartPreview(spec) {
  function numericSeries(xs) {
    return Array.isArray(xs) && xs.length > 0 && xs.length <= 1000 && xs.every(x => Number.isFinite(x));
  }
  if (!spec || typeof spec.data !== 'object' || spec.data === null) return false;
  const { labels, values, x, y, edges, counts } = spec.data;
  if (spec.kind === 'bar') return numericSeries(values) && Array.isArray(labels) && labels.length === values.length &&
    labels.every(label => typeof label === 'string' || typeof label === 'number');
  if (spec.kind === 'line') return numericSeries(x) && numericSeries(y) && x.length === y.length;
  if (spec.kind === 'hist') return numericSeries(edges) && numericSeries(counts) && edges.length === counts.length + 1;
  return false;
}

function displayPythonError(raw) {
  const text = String(raw || '');
  if (/was never closed|unexpected EOF while parsing/i.test(text)) return 'Проверьте, все ли скобки закрыты.';
  if (/unterminated string|EOL while scanning string literal/i.test(text)) return 'Проверьте, стоят ли кавычки с обеих сторон строки.';
  if (/IndentationError|TabError/i.test(text)) return 'Проверьте отступы: строки внутри одного блока должны начинаться одинаково.';
  if (/SyntaxError/i.test(text)) return 'Проверьте синтаксис на указанной строке и строкой выше.';
  return '';
}

window.__CONTENT_READY__ = applyStudioOverrides(CASES).then(() => {
  refineLearnerCases(CASES);
  if (typeof installInvestigationTasks === 'function') installInvestigationTasks(CASES);
});
