'use strict';

const INVESTIGATION_TITLE = 'Дело о пропавшем финале';
const INVESTIGATION_OPENING = 'За час до финала выставки из каталога исчезли три ученических проекта. Павел, техник, последним дежурил у экрана. Но дежурство ещё не улика. Выясните, куда делись работы, кто изменил их статус и зачем.';
const INVESTIGATION_CHAPTERS = [
  { module: 1, title: 'Пустые места', question: 'Сколько мест в каталоге опустело?', clue: 'Сводка подтверждает, что после обновления карточек стало на три меньше. Их номера ещё предстоит установить.' },
  { module: 2, title: 'Ложный след', question: 'Какие три карточки нужно искать в архиве?', clue: 'Сравнение двух каталогов даёт точные коды пропавших карточек. Теперь проверим файлы и ведомости этих проектов.' },
  { module: 3, title: 'Общая ведомость', question: 'Что объединяет три проекта?', clue: 'Файлы пропавших проектов есть в архиве. Сверка показывает: три карточки относятся к одной ведомости, а не к трём независимым спискам.' },
  { module: 4, title: 'Проверка статуса', question: 'Куда ушли карточки?', clue: 'До обновления: «Опубликовано». После: «Черновик». Независимая повторная проверка дала тот же результат для всех трёх проектов. Работы не удаляли.' },
  { module: 6, title: 'Три записи, одно действие', question: 'Проекты меняли по одному или вместе?', clue: 'У каждой строки одинаковый номер события С-208. В журнале это одно действие «перевести В-17 в черновики», а не три независимые правки.' },
  { module: 7, title: 'Время не алиби', question: 'Что можно доказать по времени событий?', clue: 'Изменения укладываются в один короткий интервал после 09:00. Это согласуется с одним действием, но время дежурства не устанавливает автора. Нужна запись о том, кто подтвердил С-208.' },
  { module: 8, title: 'Подтверждённое действие', question: 'Кто подтвердил перенос и что к этому привело?', clue: 'Журнал С-208: перенос В-17 подтвердила Марина, куратор. К событию привязана более ранняя заявка З-31: у двух карточек ведомости перепутаны имена авторов.' },
  { module: 9, title: 'Картина целиком', question: 'Какая версия объясняет все улики сразу?', clue: '08:54 — заявка З-31 о перепутанных авторах; 09:03 — Марина переводит В-17 в черновики; 09:05 — Павел замечает пустые карточки. Наблюдатель и инициатор — разные люди.' },
];

// Use stable IDs: the display title/order can be configured through Studio.
const INVESTIGATION_MISSIONS = {
  'case-a01': 'Выведите строку без лишних знаков. Так выглядит первая строка сводки.',
  'case-a02': 'Подставьте имя из записи вместо ручной перепечатки.',
  'case-a03': 'Разбейте сводку на строки, чтобы две записи не сливались.',
  'case-b01': 'Потренируйтесь сверять точный вывод: проверяйте число, пробелы и знаки.',
  'case-b02': 'Выведите состав списка: важна каждая запись, а не только общий счёт.',
  'case-b03': 'Подготовьте единый формат карточки, чтобы сравнить сведения из разных списков.',
  'case-b04': 'Выведите отдельные показатели в строгом порядке.',
  'case-b05': 'Составьте короткий отчёт из нескольких строк.',
  'case-b06': 'Проверьте длину строки, чтобы замечать неполные записи.',
  'case-b07': 'Приведите подписи к единому виду перед сопоставлением.',
  'case-b08': 'Найдите запись по её позиции, не перепутав индекс с порядковым номером.',
  'case-b09': 'Проверьте простое правило отбора перед сверкой каталога.',
  'case-b10': 'Сопоставьте два признака: одного совпадения ещё недостаточно.',
  'case-b11': 'Отработайте корректировку исходного числа до публикации сводки.',
  'case-b12': 'Отследите изменение счётчика после добавления новых записей.',
  'case-b13': 'Соберите имя, место и время в три строки такого же формата, как в журнале.',
  'case-b14': 'Проверьте, какие данные подходят для подсчёта, а какие нужно преобразовать.',
  'case-b15': 'Сведите результаты нескольких операций в итоговую запись.',
  'case-001': 'Отработайте обработку строки по заданному правилу перед сравнением записей.',
  'case-002': 'Разберите, как условие помогает обойти пропущенную запись.',
  'case-004': 'Проверьте значения ровно на границе фильтра, а не только выше и ниже.',
  'case-005': 'Найдите первый сбой в последовательности и зафиксируйте его индекс.',
  'case-006': 'Сравните два списка и проверьте, как на результат влияют повторные записи.',
  'case-003': 'Соберите записи по одному признаку, не теряя отдельные элементы архива.',
  'case-007': 'Обработайте неполные карточки: отсутствие поля само по себе не доказательство.',
  'case-008': 'Сведите ряд показаний к диапазону и проверьте крайние значения.',
  'case-009': 'Соберите два связанных значения в одну запись, пригодную для ведомости.',
  'case-010': 'Найдите упоминания в заметках, сохраняя исходный порядок.',
  'case-011': 'Отберите нужные записи по признаку, не меняя исходные данные.',
  'case-019': 'Используйте неизменяемую пару значений как единый ориентир в записи.',
  'case-020': 'Удалите повторы и отсортируйте имена, чтобы отчёты можно было сравнить.',
  'case-015': 'Задайте обычное значение параметра, оставив возможность передать другое.',
  'case-016': 'Выделите маленькую повторяемую операцию во вложенную функцию.',
  'case-017': 'Потренируйте базовый случай рекурсии: проверка должна завершаться предсказуемо.',
  'case-018': 'Обойдите вложенные записи так, чтобы не потерять дочерние ветки.',
  'case-021b': 'Проверьте, что повторный вызов не обнуляет общий итог.',
  'case-025': 'Соберите в досье несколько проверок, которые раньше делали по отдельности.',
  'case-027': 'Отберите подтверждённые записи, не отбрасывая их дочерние связи.',
  'case-012': 'Получите числовую сводку ряда вместо ручного перебора.',
  'case-028': 'Выделите нужный отрезок наблюдений и проверьте обе границы среза.',
  'case-029': 'Разложите показания по строкам и столбцам, сохранив порядок.',
  'case-030': 'Отфильтруйте измерения: превышение порога ещё не доказывает причину.',
  'case-031': 'Сделайте выборку воспроизводимой, чтобы другой ученик мог повторить проверку.',
  'case-013': 'Найдите строку таблицы по показателю и извлеките соответствующее поле.',
  'case-032': 'Сверьте среднее и границы ряда перед сопоставлением ведомостей.',
  'case-033': 'Оставьте строки, которые удовлетворяют правилу отбора.',
  'case-034': 'Отсортируйте записи, чтобы видеть приоритет проверки.',
  'case-035': 'Прочитайте ведомость как таблицу и проверьте итог по столбцу.',
  'case-036': 'Сгруппируйте строки по куратору, не смешивая участников.',
  'case-037': 'Соберите сводку по группам, не делая вывод только из одной строки.',
  'case-038': 'Сравните группы на диаграмме: различие в нагрузке не доказывает авторство.',
  'case-039': 'Постройте линию событий, чтобы разделить действие и последующее наблюдение.',
  'case-040': 'Покажите распределение наблюдений: форма графика помогает проверять, но не заменяет документы.',
};

const INVESTIGATION_QUESTIONS = [
  { key: 'who', label: 'Кто перевёл карточки в черновики?', correct: 'curator',
    options: [['tech', 'Павел, техник'], ['curator', 'Марина, куратор'], ['volunteer', 'Лера, волонтёр']] },
  { key: 'what', label: 'Что произошло с проектами?', correct: 'sheet',
    options: [['erase', 'Файлы всех финалистов удалили'], ['unchanged', 'В каталоге ничего не менялось'], ['sheet', 'Три карточки из В-17 перевели в черновики']] },
  { key: 'why', label: 'Что подтверждает причину переноса?', correct: 'authors',
    options: [['authors', 'В заявке З-31 до переноса зафиксировали перепутанных авторов'], ['shift', 'Павел дежурил в этот день'], ['chart', 'На графике есть группа близких отметок']] },
];

function investigationProgress(sequence = playableSequence(), solvedCase = c => caseStatus(c) === CASE_STATE.SOLVED,
  proofFor = typeof readStoryProof === 'function' ? readStoryProof : undefined) {
  let priorDone = true;
  return INVESTIGATION_CHAPTERS.map((chapter, i) => {
    const cases = sequence.filter(c => c.module === chapter.module);
    const solved = cases.filter(solvedCase).length;
    const output = proofFor?.(chapter.module);
    const done = priorDone && cases.length > 0 && solved === cases.length && (!proofFor || output !== undefined);
    const row = { ...chapter, number: i + 1, cases, solved, done, output, unlocked: priorDone };
    priorDone = done;
    return row;
  });
}

function investigationReportReady(progress, sequence = playableSequence(), solvedCase = c => caseStatus(c) === CASE_STATE.SOLVED) {
  return progress.length === INVESTIGATION_CHAPTERS.length && progress.every(row => row.done) &&
    sequence.length > 0 && sequence.every(solvedCase);
}

function investigationReportValid(answers) {
  if (typeof storyProofInputs !== 'function') return INVESTIGATION_QUESTIONS.every(q => answers?.[q.key] === q.correct);
  const proof = storyProofInputs();
  const who = { 'Марина': 'curator', 'Павел': 'tech', 'Лера': 'volunteer' }[proof.signed?.[0]];
  return who !== undefined && answers?.who === who &&
    answers.what === 'sheet' && proof.missing?.length === 3 && proof.sheets?.[0] === 'V-17' && proof.drafts === 3 &&
    answers.why === 'authors' && proof.signed?.[1] === 'Z-31';
}

function currentInvestigationCase() {
  const available = activeCases()[0] || nextPlayableCase();
  return available?.storyScene ? available : null;
}

function openInvestigationStep() {
  const c = currentInvestigationCase();
  if (!S.investigationStarted) { go('/investigation/prologue'); return; }
  if (!c) { go('/investigation'); return; }
  if (caseStatus(c) === CASE_STATE.ACTIVE) {
    const cs = caseState(c.id);
    // Resume the student's draft instead of sending them back through the map.
    go(`/case/${c.id}/${['check', 'report'].includes(cs.stage) ? cs.stage : 'bench'}`);
  } else beginPlayableCase(c.id, 'fast');
}

function investigationCard() {
  const chapters = investigationProgress();
  const found = chapters.filter(c => c.done).length;
  const next = currentInvestigationCase();
  const finished = found === chapters.length;
  return `<section class="card investigation-entry investigation-feature" aria-labelledby="investigation-home-title">
    <div><div class="section-title">Сквозное расследование · ${found}/${chapters.length} улик</div>
      <h2 class="display-l" id="investigation-home-title">${esc(INVESTIGATION_TITLE)}</h2>
      <p class="t2">${finished ? 'Сведите найденные улики в финальный отчёт.' : 'Три проекта исчезли из каталога перед финалом. Выясните, что с ними произошло.'}</p>
      ${S.investigationStarted && next ? `<p class="body-s t3">Следующая сцена: ${esc(next.title)}</p>` : ''}
      <div class="investigation-actions">
        ${!S.investigationStarted ? '<button class="btn btn-primary btn-l" data-go="/investigation/prologue">Открыть расследование</button>'
          : next ? '<button class="btn btn-primary btn-l" id="hub-investigation-continue">Продолжить расследование</button>'
          : '<button class="btn btn-primary btn-l" data-go="/investigation">К финалу расследования</button>'}
        ${S.investigationStarted && next ? '<button class="btn btn-secondary" data-go="/investigation">Доска расследования</button>' : ''}
      </div>
    </div>
  </section>`;
}

function renderInvestigationPrologue(root) {
  kodexBeta.mark('prologue');
  const started = Boolean(S.investigationStarted);
  const next = currentInvestigationCase();
  const pastWork = Object.values(S.storyCases || {}).some(c => c.status === 'active' || c.status === 'solved');
  root.innerHTML = `<article class="card investigation-prologue" aria-labelledby="prologue-title">
    <header>
      <p class="section-title">Сквозное расследование · Пролог</p>
      <h1 class="display-l" id="prologue-title" tabindex="-1">${esc(INVESTIGATION_TITLE)}</h1>
      <p class="t3">Выставочный зал. До финального показа остался час.</p>
      ${publicAccountUI.beta() ? '<p class="body-s">Все 53 сцены бесплатны в бете. Начать можно без регистрации.</p>' : ''}
    </header>
    <div class="prologue-story">
      <p>Павел, дежурный техник, проверяет большой экран перед открытием дверей. На месте трёх ученических проектов пустые ячейки. Ещё недавно карточки были на экране. Теперь никто не знает, куда исчезли работы и можно ли успеть вернуть их к показу.</p>
      <p>Лера, волонтёр, просит не трогать экран до проверки. Марина, куратор выставки, собирает ведомости и журналы. У всех разные объяснения: ошибка на экране, перестановка в программе или чьё-то действие. Пока доказательств нет.</p>
      <blockquote>«Агент, начните со снимков каталога. Не ищите виновного, пока не выясните, что изменилось». <span class="t3">Виктор Кодэкс</span></blockquote>
    </div>
    <section class="prologue-mission" aria-label="Ваша задача">
      <h2 class="heading-s">Ваша задача</h2>
      <p>Вы расследуете дело с помощью Python. В каждой сцене читайте, что произошло, и проверяйте очередную зацепку кодом. В конце восьми глав надо объяснить, что случилось с работами, кто это подтвердил и зачем.</p>
    </section>
    ${!started && pastWork ? '<p class="body-s t3">Ваши решения и черновики на месте. После пролога вернётесь к текущему шагу.</p>' : ''}
    <div class="investigation-actions">
      <button class="btn btn-primary btn-l" id="investigation-enter">${!next ? 'К финалу расследования' : started || pastWork ? 'Продолжить расследование' : 'Начать расследование'}</button>
      ${started ? '<button class="btn btn-secondary" data-go="/investigation">Доска расследования</button>' : ''}
      <button class="btn btn-ghost" data-go="/hub">В оперативный центр</button>
    </div>
  </article>`;
  bindCommon(root);
  root.querySelector('#investigation-enter').onclick = () => {
    if (!S.onboarded && (publicAccountUI.beta() || publicAccountUI.allowed())) {
      S.loggedIn = true;
      S.onboarded = true;
      S.agent.callsign ||= 'АГЕНТ';
    }
    S.investigationStarted = true;
    save();
    kodexBeta.mark('start');
    openInvestigationStep();
  };
  root.querySelector('#prologue-title').focus({ preventScroll: true });
}

function renderInvestigationContext(root, c) {
  const chapter = investigationProgress().find(row => row.module === c.module);
  if (!chapter || !chapter.unlocked || !chapter.cases.some(item => item.id === c.id)) return;
  const index = chapter.cases.findIndex(item => item.id === c.id) + 1;
  const prior = c.storyRevision ? storyPriorCheckpoint(c) : null;
  const mission = INVESTIGATION_MISSIONS[c.id] || 'Отработайте этот приём на учебных данных, прежде чем сверять материалы главы.';
  const card = el(`<aside class="card investigation-context" aria-label="Связь со сквозным расследованием">
    <div><div class="section-title">Глава ${chapter.number} · Практика ${index}/${chapter.cases.length}</div>
    <strong>${esc(chapter.title)}: ${esc(chapter.question)}</strong>
    <p class="body-s t2">${esc(c.storyTopic || mission)}</p>
    ${prior?.value === undefined ? '' : `<details><summary>Проверенные данные предыдущей главы</summary><pre class="story-result">${esc(storyOutcomeLabel(prior.value))}</pre></details>`}</div>
    <button class="btn btn-ghost btn-s" data-go="/investigation">Доска расследования</button>
  </aside>`);
  root.prepend(card);
  bindCommon(card);
}

function renderInvestigation(root) {
  const progress = investigationProgress();
  const ready = investigationReportReady(progress);
  const completed = ready && investigationReportValid(S.investigationComputedReport);
  const next = currentInvestigationCase();
  root.innerHTML = `<section class="investigation-board" aria-labelledby="investigation-title">
    <header class="card investigation-intro">
      <div class="section-title">Архив выставки · ${progress.filter(row => row.done).length} из ${progress.length} улик</div>
      <h1 class="display-l" id="investigation-title">${esc(INVESTIGATION_TITLE)}</h1>
      <p class="t2">${esc(INVESTIGATION_OPENING)}</p>
      <p class="body-s t2">Работайте с данными выставки. Контрольная практика каждой главы сохраняет результат вашего кода как улику. Следующие главы используют эти результаты.</p>
      <div class="investigation-actions">
        ${next ? '<button class="btn btn-primary" id="board-investigation-continue">Продолжить расследование</button>' : ''}
        <button class="btn btn-secondary" data-go="/investigation/prologue">Перечитать пролог</button>
        <button class="btn btn-ghost btn-s" data-go="/hub">В оперативный центр</button>
      </div>
      ${Object.values(S.cases || {}).some(c => !c.storyRevision && c.status === 'solved') ? '<p class="body-s t2">Решения и награды из прежней программы сохранены. Новые улики нужно получить на данных выставки. <a href="#/terminal/stats">Работы из прежней программы →</a></p>' : ''}
    </header>
    <ol class="investigation-chapters">
      ${progress.map(row => `<li class="card investigation-chapter ${row.done ? 'is-confirmed' : ''}">
        <div class="section-title">Глава ${row.number} · ${esc(moduleName(row.module))}</div>
        <h2 class="heading-s">${esc(row.title)}</h2>
        <div class="body-s t2">${row.done ? esc(row.clue) : row.unlocked ? esc(row.question) : 'Откроется после предыдущей главы.'}</div>
        ${row.done && row.output !== undefined ? `<pre class="story-result" aria-label="Результат программы">${esc(storyOutcomeLabel(row.output))}</pre>` : ''}
        ${row.done && row.module === 9 && row.output && typeof isChartPreview === 'function' && isChartPreview(row.output) ?
          `<div class="story-chart">${renderChartSpec(row.output)}</div>` : ''}
        <span class="badge ${row.done ? 'badge-accent' : 'badge-neutral'}">${row.done ? 'Улика подтверждена' : row.unlocked ? `${row.solved}/${row.cases.length} практик` : 'Закрыто'}</span>
      </li>`).join('')}
    </ol>
    <section class="card investigation-final" aria-labelledby="investigation-final-title">
      <h2 class="display-m" id="investigation-final-title">${completed ? 'Тайна раскрыта' : 'Финальный отчёт'}</h2>
      ${completed ? `<p>Марина перевела три карточки ведомости В-17 в черновики, чтобы не опубликовать работы под чужими именами. Исходные файлы остались на месте. Павел заметил пустые карточки позже и не был инициатором.</p>
        <p class="body-s t2">В отчёте сошлись три факта: запись С-208, список проектов В-17 и заявка З-31. Следующий шаг оргкоманды: исправить подписи, согласовать их с учениками и вернуть работы в каталог.</p>`
        : ready ? `<p class="body-s t2">Соберите версию по документам. Ошибку можно исправить: финал не тратит попытки и не меняет награды.</p>
        <form id="investigation-report">
          ${INVESTIGATION_QUESTIONS.map(q => `<fieldset><legend>${esc(q.label)}</legend>
            ${q.options.map(([value, label]) => `<label><input type="radio" name="${esc(q.key)}" value="${esc(value)}" required> ${esc(label)}</label>`).join('')}
          </fieldset>`).join('')}
          <button type="submit" class="btn btn-primary">Проверить версию</button>
          <p role="status" id="investigation-feedback" tabindex="-1"></p>
        </form>` : '<p class="body-s t2">Отчёт откроется после завершения всех практик кампании.</p>'}
    </section>
  </section>`;
  if (completed && publicAccountUI.beta()) {
    root.querySelector('.investigation-final').insertAdjacentHTML('afterend', kodexBeta.link('final'));
    kodexBeta.bind(root);
  }
  bindCommon(root);
  root.querySelector('#board-investigation-continue')?.addEventListener('click', openInvestigationStep);
  root.querySelector('#investigation-report')?.addEventListener('submit', event => {
    event.preventDefault();
    const answers = Object.fromEntries(new FormData(event.currentTarget));
    if (!investigationReportReady(investigationProgress()) || !investigationReportValid(answers)) {
      const feedback = root.querySelector('#investigation-feedback');
      feedback.textContent = 'Не все части версии подтверждены. Сверьте события, ведомость и заявку на доске.';
      feedback.focus();
      return;
    }
    S.investigationComputedReport = answers;
    kodexBeta.mark('final');
    save();
    renderInvestigation(root);
    const title = root.querySelector('#investigation-final-title');
    title.tabIndex = -1;
    title.focus();
  });
}
