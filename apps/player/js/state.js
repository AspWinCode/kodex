/* ============ KODEX OS — состояние агента ============ */
'use strict';

const STORE_KEY = 'kodex-player-v1';

function playableDrills() {
  return POLYGON.filter(d => !isRetiredDrill(d));
}
function legacyStoryCaseState(id) {
  const before = S.legacyStoryDrafts?.[id] || S.cases[id];
  return before && !before.storyRevision ? before : null;
}
function hasArchivedCase(c) {
  if (!c) return false;
  const cs = c.storyRevision ? S.storyCases?.[c.id] : S.cases[c.id];
  return Boolean(cs?.status === CASE_STATE.SOLVED ||
    ((c.storyRevision || isRetiredCase(c)) && (() => {
      const legacy = legacyStoryCaseState(c.id);
      return legacy?.status === CASE_STATE.SOLVED || legacy?.status === CASE_STATE.ACTIVE || typeof legacy?.code === 'string';
    })()));
}
function activeCaseBucket(c) {
  return c?.storyRevision ? (S.storyCases ||= {}) : S.cases;
}
function allWorkingCases() {
  return Object.values({ ...S.cases, ...(S.storyCases || {}) });
}

function defaultState() {
  return {
    loggedIn: false,
    onboarded: false,
    agent: {
      callsign: '',
      reputation: 0,
      credits: 20,
      hintTokens: 1,        // бесплатные наводки
      joined: new Date().toISOString().slice(0, 10),
      badges: [],
      streak: 0,
      brass: false,
    },
    investigationStarted: false, // пролог можно перечитать; прогресс кампании ведётся отдельно
    storyCases: {},          // новая тематическая кампания; старые решения не перезаписываются
    cases: {},              // id → { status, stage, studied[], code, attempts, hintsUsed[], cooldownUntil, solvedAt, claimed, tries }
    messages: [
      (() => {
        const first = (typeof CASES !== 'undefined' && playableSequence()[0]) || null;
        return {
          id: 'msg-1', from: (first && first.curator) || 'viktor', time: 'сегодня 08:12', read: false,
          caseId: first ? first.id : null,
          text: first
            ? `Агент, для вас есть первое дело: «${first.title}». Подробности в картотеке.`
            : 'Агент, скоро для вас будет первое дело. Оставайтесь на связи.',
        };
      })(),
    ],
    inventory: {},          // shopId → count / true
    polygon: {},            // drillId → { done, code }
    log: [],                // { time, text, caseId }
    jarvisLog: {},          // caseId → [ {who, text} ]
    introSeen: [],          // caseId[] — список дел, чьё кинематографическое вступление уже показано
    tourStep: null,         // индекс текущего шага онбординга рабочего процесса (js/tour.js); null — ещё не начат
    tourDone: false,        // онбординг рабочего процесса пройден/пропущен
    events: [],             // журнал игровых событий (Event Bus/Game Event, см. js/engine.js)
  };
}

let S = loadState();

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return Object.assign(defaultState(), JSON.parse(raw));
  } catch (e) { /* повреждённый архив — начинаем чистое досье */ }
  return defaultState();
}

function save() {
  if (typeof publicProfile !== 'undefined' && publicProfile.active()) { publicProfile.sync(); return; }
  try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { /* offline-режим */ }
  if (S.lmsExternalRef) syncLmsProgress();
}

function resetState() {
  if (typeof publicProfile !== 'undefined' && publicProfile.active()) { S = defaultState(); save(); return; }
  const ref = S.lmsExternalRef;
  localStorage.removeItem(STORE_KEY);
  S = defaultState();
  if (ref) {
    fetch(`/api/lms-progress/${encodeURIComponent(ref)}`, { method: 'DELETE' }).catch(() => {});
  }
}

/* ---------- прогресс через LMS SSO (docs/17-lms-integration.md) ----------
 * Best-effort, как и остальная сетевая синхронизация в проекте (аналитика,
 * Publishing): сбой сети никогда не блокирует и не откатывает игровое
 * действие — localStorage уже сохранён к этому моменту в любом случае. */
function fetchLmsProgress(externalRef) {
  return fetch(`/api/lms-progress/${encodeURIComponent(externalRef)}`)
    .then(res => res.ok ? res.json() : null)
    .then(body => body && body.state)
    .catch(() => null);
}

let lmsSyncTimer = null;
function syncLmsProgress() {
  clearTimeout(lmsSyncTimer);
  lmsSyncTimer = setTimeout(() => {
    fetch(`/api/lms-progress/${encodeURIComponent(S.lmsExternalRef)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: S }),
    }).catch(() => { /* офлайн/сервис недоступен — прогресс уже в localStorage */ });
  }, 800);
}

/* ---------- селекторы ---------- */

function caseState(id) {
  const bucket = activeCaseBucket(caseById(id));
  if (!bucket[id]) {
    bucket[id] = {
      status: CASE_STATE.AVAILABLE, stage: 'briefing', studied: [], code: null,
      attempts: MAX_ATTEMPTS, hintsUsed: [], cooldownUntil: 0,
      solvedAt: null, claimed: false, tries: 0, versionOk: false, briefed: false,
      failStreak: 0, maxFailStreak: 0, hitCooldown: false,
    };
  }
  return bucket[id];
}

/* ---------- учебная траектория (Learning Architecture, docs/04) ----------
 * Дела проходятся последовательно в порядке массива CASES. Дело открывается,
 * когда раскрыто предыдущее играбельное дело программы. Ранг/репутация больше
 * НЕ являются ключом доступа (агент не может «перепрыгнуть» через тему,
 * набрав репутации на лёгких делах) — это признание заслуг и валюта Снабжения.
 * Непроходимых тупиков нет: у застрявшего дела остывает верстак и есть
 * Полигон и наводки, но следующая тема не открывается, пока текущая не закрыта. */
/* Порядок прохождения = (модуль, позиция внутри модуля).
 * Позиция сид-дела (data.js) = его номер в файле внутри модуля, с шагом 10
 * (10, 20, 30…). Дело, опубликованное методистом из LMS, несёт поле `order`
 * (число): вписать между сид-делами — 15, 25…; без `order` — в конец модуля. */
function playableSequence() {
  const playable = CASES.filter(isCampaignCase);
  const pos = new Map();
  const seedCountByModule = {};
  for (const c of playable) {
    if (c.order == null) {
      const m = Number(c.module) || 99;
      seedCountByModule[m] = (seedCountByModule[m] || 0) + 1;
      pos.set(c, seedCountByModule[m] * 10);
    }
  }
  for (const c of playable) {
    if (c.order != null) pos.set(c, Number(c.order));
    else if (!pos.has(c)) pos.set(c, 9999); // LMS-дело без order — в конец модуля
  }
  return playable.slice().sort((a, b) => {
    const am = Number(a.module) || 99, bm = Number(b.module) || 99;
    if (am !== bm) return am - bm;
    return pos.get(a) - pos.get(b);
  });
}
function casePrereq(c) {
  const seq = playableSequence();
  const idx = seq.findIndex(x => x.id === c.id);
  return idx > 0 ? seq[idx - 1] : null;
}

function caseStatus(c) {
  const cs = c.storyRevision ? S.storyCases?.[c.id] : S.cases[c.id];
  if (cs && cs.status === CASE_STATE.SOLVED) return CASE_STATE.SOLVED;
  if (isRetiredCase(c)) return CASE_STATE.LOCKED;
  if (cs && cs.status === CASE_STATE.ACTIVE) return CASE_STATE.ACTIVE;
  if (!c.playable) return CASE_STATE.LOCKED;
  const prev = casePrereq(c);
  if (prev && caseStatus(prev) !== CASE_STATE.SOLVED) return CASE_STATE.LOCKED;
  return CASE_STATE.AVAILABLE;
}

/* Следующее дело программы: единственное открытое, но ещё не раскрытое. */
function nextPlayableCase() {
  return playableSequence().find(c => caseStatus(c) === CASE_STATE.AVAILABLE) || null;
}
/* Прогресс по модулю: сколько его дел раскрыто из общего числа. */
function moduleProgress(n) {
  const cases = playableSequence().filter(c => c.module === n);
  const solved = cases.filter(c => caseStatus(c) === CASE_STATE.SOLVED).length;
  return { solved, total: cases.length, done: cases.length > 0 && solved === cases.length };
}
/* Модуль, на котором агент сейчас: первый незавершённый (или последний). */
function currentModule() {
  const nx = nextPlayableCase();
  if (nx) return nx.module;
  const act = activeCases()[0];
  if (act) return act.module;
  const last = playableSequence()[playableSequence().length - 1];
  return last ? last.module : 1;
}

function agentRank() { return rankByRep(S.agent.reputation); }
function nextRank() { return RANKS.find(r => r.threshold > S.agent.reputation) || null; }

function activeCases() {
  return CASES.filter(c => caseStatus(c) === 'active');
}
function availableCases() {
  return CASES.filter(c => caseStatus(c) === 'available');
}
function solvedCases() {
  return CASES.filter(c => caseStatus(c) === 'solved');
}
function campaignMessages() {
  return S.messages.filter(m => !isRetiredCase(m.caseId && caseById(m.caseId)));
}
function unreadCount() { return campaignMessages().filter(m => !m.read).length; }

function logEvent(text, caseId) {
  S.log.unshift({ time: new Date().toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), text, caseId: caseId || null });
  if (S.log.length > 40) S.log.pop();
}

/* ---------- мутации ---------- */

function takeCase(id) {
  const c = caseById(id);
  if (!c || isRetiredCase(c)) return;
  const cs = caseState(id);
  cs.status = CASE_STATE.ACTIVE;
  cs.stage = 'briefing';
  logEvent(`Дело ${caseById(id).num} взято в работу`, id);
  logGameEvent('case.taken', { caseId: id });
  save();
}

function grantBadge(id) {
  if (!S.agent.badges.includes(id)) {
    S.agent.badges.push(id);
    const b = BADGES.find(x => x.id === id);
    if (b) { sfx('badge'); toast('accent', 'Новый значок', `${b.icon} «${b.name}»`); }
    logGameEvent('achievement.granted', { id });
  }
}

function solveCase(id) {
  const c = caseById(id);
  const cs = caseState(id);
  const prevRank = agentRank().level;
  const alreadyRewarded = Boolean(c.storyRevision && S.cases[id]?.status === CASE_STATE.SOLVED);
  cs.status = CASE_STATE.SOLVED;
  cs.solvedAt = new Date().toLocaleDateString('ru-RU');
  if (c.storyRevision) {
    if (!alreadyRewarded) {
      if (S.cases[id] && !S.cases[id].storyRevision) (S.legacyStoryDrafts ||= {})[id] = S.cases[id];
      S.cases[id] = { ...cs, storyRevision: c.storyRevision };
    } else {
      queueNextCall();
      save();
      return { promoted: false, rank: agentRank(), rewarded: false };
    }
  }
  const reward = calcCaseReward(c);
  S.agent.credits += reward.credits;
  S.agent.reputation += reward.reputation;
  S.agent.streak += 1;
  logGameEvent('case.completed', { caseId: id, tries: cs.tries, hintsUsed: cs.hintsUsed.length });
  logGameEvent('xp.awarded', { caseId: id, amount: reward.reputation });
  logGameEvent('credits.awarded', { caseId: id, amount: reward.credits });
  checkAchievements(c, cs).forEach(grantBadge);
  logEvent(`Дело ${c.num} раскрыто (+${reward.credits} кр, +${reward.reputation} реп)`, id);
  const promoted = agentRank().level > prevRank;
  if (promoted) logGameEvent('rank.promoted', { caseId: id, rank: agentRank().level });
  // следующий вызов от куратора
  queueNextCall();
  save();
  return { promoted, rank: agentRank(), rewarded: true };
}

function queueNextCall() {
  const next = nextPlayableCase();
  if (next && !S.messages.some(m => m.caseId === next.id)) {
    const cur = CURATORS[next.curator];
    const startsModule = casePrereq(next) && casePrereq(next).module !== next.module;
    S.messages.unshift({
      id: 'msg-' + Date.now(), from: next.curator, read: false, caseId: next.id,
      time: 'только что',
      text: startsModule
        ? `Агент, ${cur.name.split(' ')[0]} на связи. Открыт новый раздел программы — «${moduleName(next.module)}». Первое дело: «${next.title}». Жду в картотеке.`
        : `Агент, ${cur.name.split(' ')[0]} на связи. Следующее дело: «${next.title}». Жду в картотеке.`,
    });
  } else if (!next && CASES.some(c => !c.playable)) {
    if (!S.messages.some(m => m.id === 'msg-locked-tease')) {
      S.messages.unshift({
        id: 'msg-locked-tease', from: 'viktor', read: false, caseId: null, time: 'только что',
        text: 'Вы прошли всю программу подготовки, агент. Директорат готовит особые операции — оставайтесь на связи.',
      });
    }
  }
}
