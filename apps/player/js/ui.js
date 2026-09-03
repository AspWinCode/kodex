/* ============ KODEX OS — примитивы интерфейса ============ */
'use strict';

function esc(s) {
  return String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}
function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

/* ---------- редактор кода (CodeMirror 5, ванильно — без сборки) ----------
 * Подсветка синтаксиса Python, автоотступы после `:`, Tab как 4 пробела,
 * подсветка парных скобок — то, чего не даёт голый <textarea>, а для
 * Python (где отступ значим) это не косметика, а реальная эргономика.
 * CodeMirror вендорится в apps/player/vendor/codemirror — не внешний CDN,
 * чтобы верстак не зависел от стороннего аптайма. */
function mountCodeEditor(textareaEl, { onChange } = {}) {
  const cm = CodeMirror.fromTextArea(textareaEl, {
    mode: 'python',
    theme: 'kodex',
    lineNumbers: true,
    indentUnit: 4,
    tabSize: 4,
    indentWithTabs: false,
    smartIndent: true,
    matchBrackets: true,
    viewportMargin: Infinity,
    extraKeys: {
      Tab: (cm) => cm.replaceSelection('    ', 'end'),
    },
  });
  if (onChange) cm.on('change', () => onChange(cm.getValue()));
  return cm;
}

/* ---------- иконки (линейные, 1.5px) ---------- */
const ICONS = {
  hub: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 12l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/></svg>',
  registry: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 6a1 1 0 011-1h5l2 2h9a1 1 0 011 1v11a1 1 0 01-1 1H4a1 1 0 01-1-1V6z"/><path d="M7 13h6"/></svg>',
  terminal: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="9" r="2.5"/><path d="M8 17c.8-2 2.3-3 4-3s3.2 1 4 3"/></svg>',
  polygon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><path d="M12 4v3M12 17v3M4 12h3M17 12h3"/></svg>',
  comms: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 12a8 8 0 0116 0v4a2 2 0 01-2 2h-2v-6h4M4 12v4a2 2 0 002 2h2v-6H4"/></svg>',
  lock: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V7a4 4 0 018 0v4"/></svg>',
  check: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12.5l5 5L20 6.5"/></svg>',
  cross: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  doc: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h7"/></svg>',
  coin: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="8"/><path d="M12 8v8M9.5 9.8c0-1 1.1-1.8 2.5-1.8s2.5.8 2.5 1.8-1 1.5-2.5 1.9c-1.5.4-2.5 1-2.5 2s1.1 1.8 2.5 1.8 2.5-.8 2.5-1.8"/></svg>',
  chevron: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 3l7 6-2 10H7L5 9z"/><path d="M9 12l3 3 3-3"/></svg>',
  back: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M15 5l-7 7 7 7"/></svg>',
  close: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  hourglass: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M7 3h10M7 21h10M8 3c0 7 8 7 8 11s-8 4-8 7M16 3c0 7-8 7-8 11s8 4 8 7"/></svg>',
};

/* ---------- тосты ---------- */
function toast(kind, title, text, action) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const t = el(`<div class="toast toast-${kind}" role="status">
    <div class="toast-body">
      <div class="toast-title">${esc(title)}</div>
      ${text ? `<div class="toast-text">${esc(text)}</div>` : ''}
      ${action ? `<span class="toast-action">${esc(action.label)}</span>` : ''}
    </div>
    <button class="icon-btn" style="width:24px;height:24px" aria-label="Закрыть">${ICONS.close}</button>
  </div>`);
  const kill = () => { t.classList.add('is-leaving'); setTimeout(() => t.remove(), 200); };
  t.querySelector('.icon-btn').onclick = kill;
  if (action) t.querySelector('.toast-action').onclick = () => { kill(); action.fn(); };
  root.appendChild(t);
  if (kind !== 'error') {
    let timer = setTimeout(kill, kind === 'success' ? 4000 : 6000);
    t.onmouseenter = () => clearTimeout(timer);
    t.onmouseleave = () => { timer = setTimeout(kill, 2500); };
  }
  while (root.children.length > 3) root.firstElementChild.remove();
}

/* ---------- модальные окна ---------- */
function openModal(html, opts = {}) {
  const scrim = el(`<div class="scrim"><div class="modal ${opts.wide ? 'modal-wide' : ''}" role="dialog">${html}</div></div>`);
  const close = () => scrim.remove();
  if (!opts.locked) {
    scrim.addEventListener('click', e => { if (e.target === scrim) close(); });
    const onKey = e => { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); } };
    document.addEventListener('keydown', onKey);
  }
  document.getElementById('overlay-root').appendChild(scrim);
  return { scrim, modal: scrim.firstElementChild, close };
}

function confirmDialog(title, text, okLabel, onOk, danger) {
  const m = openModal(`
    <div class="display-m">${esc(title)}</div>
    <p class="t2" style="margin-top:10px;font-size:14px;line-height:22px">${esc(text)}</p>
    <div class="modal-actions">
      <button class="btn btn-ghost" data-x="no">Отмена</button>
      <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-x="yes">${esc(okLabel)}</button>
    </div>`);
  m.modal.querySelector('[data-x=no]').onclick = m.close;
  m.modal.querySelector('[data-x=yes]').onclick = () => { m.close(); onOk(); };
}

/* ---------- терминальная печать ---------- */
function typeText(node, text, speed, done) {
  let i = 0;
  node.classList.add('typing');
  node.textContent = '';
  const tick = () => {
    node.textContent = text.slice(0, ++i);
    if (i < text.length) setTimeout(tick, speed + Math.random() * 14);
    else { node.classList.remove('typing'); done && done(); }
  };
  tick();
}

/* ---------- авточекер ---------- *
 * Исполнение решения агента происходит НЕ в браузере (было — new Function()
 * прямо здесь), а на сервере, в изолированном Python-раннере
 * (services/python-runner) — см. Technical Architecture, Runner. Один вызов
 * возвращает результат сразу по всем уликам (evidence), каждая — со своим
 * набором тестов; сервер останавливается на первом провалившемся тесте
 * внутри улики, как раньше делал runTests() локально. */
async function runOnServer(code, fnName, evidence) {
  try {
    const res = await fetch('/api/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, fnName, evidence }),
    });
    if (!res.ok) {
      console.error('[runOnServer] /api/run вернул', res.status);
      return { runnerError: 'Сервер проверки временно недоступен. Попробуйте ещё раз через минуту.' };
    }
    return await res.json();
  } catch (e) {
    console.error('[runOnServer] сеть недоступна:', e);
    return { runnerError: 'Не удалось связаться с сервером проверки — проверьте соединение и попробуйте снова.' };
  }
}

function fmtVal(v) {
  if (v === undefined) return 'ничего (undefined)';
  return JSON.stringify(v);
}
function fmtCall(fnName, args) {
  const a = Array.isArray(args) ? args : [];
  return `${fnName || 'решение'}(${a.map(x => JSON.stringify(x)).join(', ')})`;
}

/* Частая беда новичка (особенно ребёнка): русская раскладка клавиатуры —
 * `print` набирается как `здште`, Python падает с NameError. Грубо вырезаем
 * строки и комментарии (там кириллица допустима) и смотрим, остались ли
 * русские буквы в «коде». Не блокирует запуск — только подсказывает. */
function looksLikeWrongLayout(code) {
  const stripped = String(code || '')
    .replace(/"""[\s\S]*?"""/g, '').replace(/'''[\s\S]*?'''/g, '')
    .replace(/#[^\n]*/g, '')
    .replace(/"[^"\n]*"/g, '').replace(/'[^'\n]*'/g, '');
  return /[а-яё]/i.test(stripped);
}

/* Человеко-понятное «что получилось / что ожидалось» для одного теста.
 * Работает и для function-mode (вызов функции с аргументами), и для
 * script-mode (fnName === '' — задачи на print: сверяется вывод программы).
 * Для script-mode показываем исходные данные (vars) и текст вывода — это
 * то, что видит и понимает новичок, а не нотация вызова. */
function fmtTestOutcome(fnName, test, got) {
  test = test || {};
  if (!fnName) {
    const vars = test.vars || {};
    const keys = Object.keys(vars);
    const given = keys.length
      ? 'При ' + keys.map(k => `${k} = ${JSON.stringify(vars[k])}`).join(', ') + ':\n'
      : '';
    return `${given}ваш код вывел: ${fmtVal(got)}\nа нужно было: ${fmtVal(test.expect)}`;
  }
  return `${fmtCall(fnName, test.args)} → получено ${fmtVal(got)}, ожидалось ${fmtVal(test.expect)}`;
}

/* ---------- визуализация MiniTurtle (Module 5, «Графика») ----------
 * Настоящий turtle рисует в окне — на сервере (изолированный Docker без
 * дисплея) это невозможно, поэтому Python Runner подменяет его на
 * MiniTurtle (services/python-runner/harness.py): решение агента
 * возвращает записанный путь как обычные данные, а рисунок строит уже
 * браузер — вот этой функцией, из ответа авточекера (response.lastResult). */
function renderTurtlePath(path) {
  if (!Array.isArray(path) || !path.length) return '<p class="t3">Путь пуст — решение ничего не нарисовало.</p>';
  const xs = path.flatMap(s => [s.from[0], s.to[0]]);
  const ys = path.flatMap(s => [s.from[1], s.to[1]]);
  const pad = 20;
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const w = Math.max(maxX - minX, 1), h = Math.max(maxY - minY, 1);
  const vbX = minX - pad, vbY = -maxY - pad, vbW = w + pad * 2, vbH = h + pad * 2;
  const lines = path
    .filter(s => s.pen)
    .map(s => `<line x1="${s.from[0]}" y1="${-s.from[1]}" x2="${s.to[0]}" y2="${-s.to[1]}" stroke="var(--accent)" stroke-width="${Math.max(w, h) / 80 || 1}" stroke-linecap="round"/>`)
    .join('');
  return `<svg class="turtle-canvas" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" xmlns="http://www.w3.org/2000/svg">${lines}</svg>`;
}

/* ---------- визуализация MiniChart (Module 9, «Визуализация») ----------
 * matplotlib рисует в окне или сохраняет PNG — ни то, ни другое нельзя
 * сравнить с ожидаемым значением как обычную улику, и рендерить PNG в
 * контейнере без дисплея ради того же результата — лишняя сложность.
 * MiniChart (harness.py) записывает данные графика вместо рисунка; эта
 * функция рисует их SVG на верстаке — тот же принцип, что и renderTurtlePath. */
function renderChartSpec(spec) {
  if (!spec || !spec.kind) return '<p class="t3">График пуст — решение не построило спецификацию.</p>';
  const W = 320, H = 200, pad = 28;
  const esc2 = s => esc(String(s));
  let inner = '';
  if (spec.kind === 'bar') {
    const { labels, values } = spec.data;
    const max = Math.max(...values, 1);
    const bw = (W - pad * 2) / values.length;
    inner = values.map((v, i) => {
      const h = (v / max) * (H - pad * 2);
      const x = pad + i * bw + bw * 0.15;
      const y = H - pad - h;
      return `<rect x="${x}" y="${y}" width="${bw * 0.7}" height="${h}" fill="var(--accent)"/>
        <text x="${x + bw * 0.35}" y="${H - pad + 14}" font-size="9" fill="var(--text-3)" text-anchor="middle">${esc2(labels[i])}</text>`;
    }).join('');
  } else if (spec.kind === 'line') {
    const { x, y } = spec.data;
    const maxX = Math.max(...x), minX = Math.min(...x);
    const maxY = Math.max(...y), minY = Math.min(...y) || 0;
    const sx = v => pad + (maxX === minX ? 0 : (v - minX) / (maxX - minX)) * (W - pad * 2);
    const sy = v => H - pad - (maxY === minY ? 0 : (v - minY) / (maxY - minY)) * (H - pad * 2);
    const points = x.map((v, i) => `${sx(v)},${sy(y[i])}`).join(' ');
    inner = `<polyline points="${points}" fill="none" stroke="var(--accent)" stroke-width="2"/>` +
      x.map((v, i) => `<circle cx="${sx(v)}" cy="${sy(y[i])}" r="2.5" fill="var(--accent)"/>`).join('');
  } else if (spec.kind === 'hist') {
    const { edges, counts } = spec.data;
    const max = Math.max(...counts, 1);
    const bw = (W - pad * 2) / counts.length;
    inner = counts.map((c, i) => {
      const h = (c / max) * (H - pad * 2);
      const x = pad + i * bw;
      const y = H - pad - h;
      return `<rect x="${x}" y="${y}" width="${bw - 2}" height="${h}" fill="var(--accent)"/>`;
    }).join('');
  }
  const titleLine = spec.title ? `<div class="mono-s t3" style="margin-bottom:6px">${esc2(spec.title)}</div>` : '';
  return `${titleLine}<svg class="chart-canvas" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
    <line x1="${pad}" y1="${H - pad}" x2="${W - pad}" y2="${H - pad}" stroke="var(--border)"/>
    ${inner}
  </svg>`;
}

/* ---------- разное ---------- */
function pictureScale(total, done, currentIdx) {
  let segs = '';
  for (let i = 0; i < total; i++) {
    segs += `<div class="picture-seg ${i < done ? 'is-full' : ''} ${i === done && currentIdx !== false ? 'is-current' : ''}"></div>`;
  }
  return `<div class="picture-scale" title="Полнота картины дела">${segs}</div>`;
}
function attemptsDots(left, max) {
  let d = '';
  for (let i = 0; i < max; i++) {
    const used = i >= left;
    d += `<span class="attempt-dot ${used ? 'used' : ''} ${!used && left === 1 ? 'last' : ''}"></span>`;
  }
  return `<span class="attempts" title="Попытки: ${left} из ${max}">${d}</span>`;
}
function diffDots(n) {
  return `<span class="diff-dots" title="Сложность">${[1, 2, 3].map(i => `<span class="diff-dot ${i <= n ? 'on' : ''}"></span>`).join('')}</span>`;
}
function curatorAvatar(cid, lg) {
  const c = CURATORS[cid];
  return `<div class="avatar ${lg ? 'avatar-lg' : ''}" title="${esc(c.name)}">${esc(c.initials)}</div>`;
}
