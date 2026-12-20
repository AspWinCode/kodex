/* ============ KODEX OS — первый онбординг рабочего процесса ============ *
 * Проводит новобранца по всему пути дела: оперативный центр → брифинг →
 * материалы (доска расследования) → верстак → проверка улик → отчёт.
 * Показывает, куда нажимать и что означает каждый экран. Запускается один
 * раз — только на самом первом деле программы, пока S.tourDone не выставлен.
 * Не блокирует интерфейс: подсветка + карточка-подсказка, реальные кнопки
 * продолжают работать. */
'use strict';

const KX_TOUR_STAGE_IX = { hub: 0, briefing: 1, map: 2, bench: 3, check: 4, report: 5 };

const KX_TOUR_STEPS = [
  {
    stage: 'hub', sel: '.hub-main .btn-primary',
    title: 'Ваше первое дело',
    text: 'Директорат назначил вам дело. Нажмите кнопку на карточке — откроется досье, там его можно взять в работу.',
    place: 'bottom',
  },
  {
    stage: 'briefing', sel: '.briefing-feed',
    title: 'Брифинг',
    text: 'Куратор вводит вас в курс дела. Справа — карточка цели: что произошло, кто фигуранты, что считается уликой.',
    place: 'right',
  },
  {
    stage: 'briefing', sel: '#brief-accept button',
    title: 'Примите дело',
    text: 'Прочитали брифинг — нажмите «Принять дело». Откроется доска расследования.',
    place: 'top', waitMs: 30000,
  },
  {
    stage: 'map', sel: '.casemap',
    title: 'Доска расследования',
    text: 'Каждая карточка на доске — документ по делу. Нажимайте и изучайте их: улики, показания, справки. Ключевые материалы отмечены — без них на верстак не пустят.',
    place: 'top', noClickAdvance: true,
  },
  {
    stage: 'map', sel: '#to-bench',
    title: 'На верстак',
    text: 'Когда ключевые материалы изучены, кнопка загорится. Верстак — это ваша мастерская, где вы напишете код и раскроете улики.',
    place: 'left',
  },
  {
    stage: 'bench', sel: '#task-box',
    title: 'Условие задачи',
    text: 'Здесь коротко сформулировано, что должен делать ваш код. Нажмите на блок — развернётся полный текст с примерами.',
    place: 'bottom',
  },
  {
    stage: 'bench', sel: '.bench-editor-col .CodeMirror',
    title: 'Верстак — редактор кода',
    text: 'Тут вы пишете решение на Python. Команды набираются английскими буквами; русский — только в кавычках. Черновик сохраняется сам.',
    place: 'right', noClickAdvance: true,
  },
  {
    stage: 'bench', sel: '#side-toggle',
    title: 'Материалы под рукой',
    text: 'Нужно свериться с документом дела прямо во время работы — откройте эту панель, не покидая верстак.',
    place: 'bottom',
  },
  {
    stage: 'bench', sel: '#dry-run',
    title: 'Черновой прогон',
    text: 'Быстрая проверка кода, которая НЕ тратит попытки. Запускайте её сколько угодно, пока отлаживаете решение.',
    place: 'top',
  },
  {
    stage: 'bench', sel: '.bench-footer .bench-meta',
    title: 'Попытки',
    text: 'Отправка на проверку тратит попытку. Если они закончатся — верстак ненадолго остынет, а размяться можно на Полигоне.',
    place: 'top', noClickAdvance: true,
  },
  {
    stage: 'bench', sel: '.jarvis-fab',
    title: 'Джарвисмен',
    text: 'Зашли в тупик — нажмите на этот ромб. Джарвисмен даст наводку: от лёгкого намёка до разбора подхода. Первая — за счёт агентства.',
    place: 'left',
  },
  {
    stage: 'bench', sel: '#submit',
    title: 'Отправить на проверку',
    text: 'Уверены в решении — жмите сюда. Сеть Кодэкс прогонит ваш код по всем уликам дела.',
    place: 'top',
  },
  {
    stage: 'check', sel: '.check-list',
    title: 'Проверка улик',
    text: 'Каждая строка — улика. Авточекер сети сверяет результат вашего кода с тем, что должно получиться.',
    place: 'bottom', noClickAdvance: true,
  },
  {
    stage: 'check', sel: '#run-check',
    title: 'Запустите проверку',
    text: 'Нажмите — и наблюдайте, как улики подтверждаются одна за другой. Не сошлось — вернётесь на верстак и поправите код.',
    place: 'top', optional: true, waitMs: 3500,
  },
  {
    stage: 'check', sel: '[data-go$="/report"]',
    title: 'Все улики подтверждены',
    text: 'Отлично. Осталось закрыть дело — переходите к отчёту.',
    place: 'top', optional: true, waitMs: 60000,
  },
  {
    stage: 'report', sel: '.report-inner',
    title: 'Отчёт по делу',
    text: 'Подтвердите итоговую версию — какая сходится с уликами. Дальше куратор подведёт итог, а Директорат начислит кредиты и репутацию.',
    place: 'right', noClickAdvance: true,
  },
  {
    stage: 'report', sel: '.report-inner',
    title: 'Вы прошли весь путь агента',
    text: 'Брифинг → материалы → верстак → проверка → отчёт. Так устроено каждое дело. Дальше вы справитесь сами, агент.',
    place: 'right', noClickAdvance: true, last: true,
  },
];

const kxTour = (function () {
  let box = null, cleanupPos = null, pollTimer = null, syncTimer = null, curStep = null;

  function removePop() {
    if (cleanupPos) { cleanupPos(); cleanupPos = null; }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (syncTimer) { clearInterval(syncTimer); syncTimer = null; }
    if (box) { box.remove(); box = null; }
    curStep = null;
  }

  function finish() {
    S.tourDone = true; save();
    removePop();
  }

  function advance() {
    removePop();
    S.tourStep = (S.tourStep || 0) + 1;
    save();
    tick();
  }

  function activeStage() {
    const r = currentRoute();
    if (r.name === 'hub') return 0;
    if (r.name === 'case') return KX_TOUR_STAGE_IX[r.stage] ?? -1;
    return -1;
  }

  function tick() {
    if (typeof S === 'undefined' || !S.onboarded || S.tourDone) { removePop(); return; }

    const r = currentRoute();
    // Кампания объясняет путь в прологе и на экране сцены, без старого тура по картотеке.
    if ((r.name === 'hub' && currentInvestigationCase()) ||
        (r.name === 'case' && caseById(r.caseId)?.storyScene)) { removePop(); return; }
    const firstId = (playableSequence()[0] || {}).id;
    // тур — только для самого первого дела; на любом другом деле считаем пройденным
    if (r.name === 'case' && firstId && r.caseId !== firstId) { finish(); return; }

    // тур предназначен для чистого старта: если агент уже раскрыл дело —
    // считаем, что интерфейс освоен, и больше не мешаем
    if (S.tourStep == null && solvedCases().length) { finish(); return; }

    const stage = activeStage();
    if (stage < 0) { removePop(); return; }

    if (S.tourStep == null) S.tourStep = 0;
    // проскочили экран, к шагам которого не вернулись, — двигаем указатель вперёд
    while (KX_TOUR_STEPS[S.tourStep] && KX_TOUR_STAGE_IX[KX_TOUR_STEPS[S.tourStep].stage] < stage) {
      S.tourStep++;
    }
    save();

    const step = KX_TOUR_STEPS[S.tourStep];
    if (!step) { finish(); return; }
    if (KX_TOUR_STAGE_IX[step.stage] > stage) { removePop(); return; } // до этого шага ещё не дошли

    if (curStep === step && box) { position(step); return; }
    removePop();
    waitFor(step, (target) => render(step, target));
  }

  function isVisible(t) {
    if (!t) return false;
    const r = t.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function waitFor(step, cb) {
    const deadline = Date.now() + (step.waitMs || 12000);
    const look = () => {
      const t = document.querySelector(step.sel);
      if (isVisible(t)) { clearInterval(pollTimer); pollTimer = null; cb(t); return; }
      if (Date.now() > deadline) {
        clearInterval(pollTimer); pollTimer = null;
        if (step.optional) advance(); // необязательный шаг — просто пропускаем
      }
    };
    look();
    if (!pollTimer && !box) pollTimer = setInterval(look, 250);
  }

  function render(step, target) {
    const idx = KX_TOUR_STEPS.indexOf(step);
    box = el(`
      <div class="kx-tour" role="dialog" aria-live="polite">
        <div class="kx-tour-mask" data-e="t"></div>
        <div class="kx-tour-mask" data-e="r"></div>
        <div class="kx-tour-mask" data-e="b"></div>
        <div class="kx-tour-mask" data-e="l"></div>
        <div class="kx-tour-ring" id="kx-tour-ring"></div>
        <div class="kx-tour-pop" id="kx-tour-pop">
          <div class="kx-tour-step">Шаг ${idx + 1} из ${KX_TOUR_STEPS.length}</div>
          <div class="kx-tour-title">${esc(step.title)}</div>
          <div class="kx-tour-text">${esc(step.text)}</div>
          <div class="kx-tour-row">
            <button class="kx-tour-skip" data-x="skip">Пропустить обучение</button>
            <button class="btn btn-primary btn-s" data-x="next">${step.last ? 'Готово' : 'Далее'}</button>
          </div>
        </div>
      </div>`);
    document.body.appendChild(box);

    box.querySelector('[data-x=next]').onclick = () => step.last ? finish() : advance();
    box.querySelector('[data-x=skip]').onclick = () => {
      confirmDialog('Пропустить обучение?', 'Подсказки больше не появятся. Вернуть их можно будет, сбросив досье в личном терминале.', 'Пропустить', finish);
    };

    // держим подсветку на цели: макет мог ещё не устояться (веб-шрифт, перерисовка
    // сетки хаба, повторный рендер экрана проверки/кулдауна верстака)
    curStep = step;
    position(step);
    requestAnimationFrame(() => position(step));
    syncTimer = setInterval(() => position(step), 400);
  }

  function position(step) {
    if (!box) return;
    const target = document.querySelector(step.sel);
    const ring = box.querySelector('#kx-tour-ring');
    const pop = box.querySelector('#kx-tour-pop');
    if (!isVisible(target)) return; // цель временно исчезла (перерисовка) — ждём

    const r = target.getBoundingClientRect();
    const pad = 6;
    const hx = Math.max(0, r.left - pad), hy = Math.max(0, r.top - pad);
    const hr = Math.min(innerWidth, r.right + pad), hb = Math.min(innerHeight, r.bottom + pad);
    ring.style.top = hy + 'px'; ring.style.left = hx + 'px';
    ring.style.width = (hr - hx) + 'px'; ring.style.height = (hb - hy) + 'px';
    const m = (e) => box.querySelector(`.kx-tour-mask[data-e="${e}"]`).style;
    Object.assign(m('t'), { top: '0', left: '0', width: '100%', height: hy + 'px' });
    Object.assign(m('b'), { top: hb + 'px', left: '0', width: '100%', height: 'auto', bottom: '0' });
    Object.assign(m('l'), { top: hy + 'px', left: '0', width: hx + 'px', height: (hb - hy) + 'px' });
    Object.assign(m('r'), { top: hy + 'px', left: hr + 'px', width: 'auto', right: '0', height: (hb - hy) + 'px' });

    const pw = pop.offsetWidth || 320, ph = pop.offsetHeight || 160;
    const gap = 14, vw = innerWidth, vh = innerHeight;
    let place = step.place || 'bottom';
    if (place === 'bottom' && r.bottom + gap + ph > vh) place = 'top';
    if (place === 'top' && r.top - gap - ph < 0) place = 'bottom';
    if (place === 'right' && r.right + gap + pw > vw) place = 'left';
    if (place === 'left' && r.left - gap - pw < 0) place = 'bottom';

    let top, left;
    if (place === 'bottom') { top = r.bottom + gap; left = r.left + r.width / 2 - pw / 2; }
    else if (place === 'top') { top = r.top - gap - ph; left = r.left + r.width / 2 - pw / 2; }
    else if (place === 'right') { left = r.right + gap; top = r.top + r.height / 2 - ph / 2; }
    else { left = r.left - gap - pw; top = r.top + r.height / 2 - ph / 2; }

    pop.style.top = Math.max(12, Math.min(top, vh - ph - 12)) + 'px';
    pop.style.left = Math.max(12, Math.min(left, vw - pw - 12)) + 'px';

    if (!cleanupPos) {
      const upd = () => position(step);
      addEventListener('resize', upd);
      addEventListener('scroll', upd, true);
      cleanupPos = () => { removeEventListener('resize', upd); removeEventListener('scroll', upd, true); };
    }
  }

  return { tick, finish };
})();
