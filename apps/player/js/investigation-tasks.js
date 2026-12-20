'use strict';

const STORY_REVISION = 'exhibition-2';
const STORY_LEGACY_CONTENT = new Map();
// Numbered by the active programme, not by the retired Turtle positions.
const STORY_CHECKPOINTS = { 1: 'case-b15', 2: 'case-006', 3: 'case-020', 4: 'case-021b',
  6: 'case-027', 7: 'case-031', 8: 'case-037', 9: 'case-040' };

// Only safe, known outputs from the fully passed check may enter the next task.
// Every stored value comes with the current task revision.
function storyCheckpointValue(c, response, evidence) {
  if (!c?.storyCheckpoint || !response || response.runnerError || response.compileError ||
      !evidence.every(e => response.results?.some(r => r.evidenceId === e.id && r.pass === true))) return undefined;
  const canonical = evidence.at(-1)?.tests[0]?.expect;
  // Script runner confirms literal stdout (ignores final newline); function
  // runner returns the actual normalized result of the last, canonical test.
  if (!c.fnName) return typeof canonical === 'string' ? canonical : undefined;
  return response.lastResult === undefined || response.lastResult === null ? undefined : response.lastResult;
}

function readStoryProof(module) {
  const cs = S.storyCases?.[STORY_CHECKPOINTS[module]];
  return cs?.status === 'solved' && cs.storyProof?.revision === STORY_REVISION ? cs.storyProof.value : undefined;
}

function storyPriorCheckpoint(c) {
  const modules = Object.keys(STORY_CHECKPOINTS).map(Number);
  const here = modules.indexOf(c.module);
  if (here <= 0) return null;
  const module = modules[here - 1];
  return { module, value: readStoryProof(module) };
}

function storyListFromOutput(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !/^\[(?:'[A-Z]-\d+'(?:, '[A-Z]-\d+')*)?\]$/.test(value)) return undefined;
  return Array.from(value.matchAll(/'([^']+)'/g), m => m[1]);
}

function storyProofInputs() {
  const beforeAfter = readStoryProof(1);
  const counts = typeof beforeAfter === 'string' && beforeAfter.match(/^До: (\d+)\nПосле: (\d+)\nРазница: (\d+)$/);
  return {
    before: counts ? Number(counts[1]) : undefined,
    after: counts ? Number(counts[2]) : undefined,
    removedCount: counts ? Number(counts[3]) : undefined,
    missing: storyListFromOutput(readStoryProof(2)),
    sheets: storyListFromOutput(readStoryProof(3)),
    drafts: readStoryProof(4),
    event: readStoryProof(6),
    window: readStoryProof(7),
    signed: readStoryProof(8),
  };
}

function storyTestEvidence(c, evidence = c.evidence, p = storyProofInputs()) {
  const canonical = evidence.at(-1);
  if (!canonical || canonical.id !== 'story-catalogue') return evidence;
  const t = structuredClone(canonical.tests[0]);
  const v = t.vars;
  const a = t.args;
  // Filter the source rows with outputs the learner has already proved.
  if (c.id === 'case-006' && v && Number.isInteger(p.before) && Number.isInteger(p.after)) {
    v.before = v.before.slice(0, p.before);
    v.after = v.after.slice(0, p.after);
  }
  if (['case-003', 'case-020'].includes(c.id) && v && Array.isArray(p.missing)) v.missing = p.missing;
  if (c.id === 'case-021b' && a && Array.isArray(p.sheets) && Array.isArray(p.missing)) {
    const source = { 'V-17': { 'P-04': 'draft', 'P-09': 'draft', 'P-12': 'draft' } };
    a[0] = p.missing.map(id => source[p.sheets[0]]?.[id]).filter(Boolean);
  }
  if (c.id === 'case-025' && a && Array.isArray(p.missing) && Number.isInteger(p.drafts)) a[0] = p.missing.slice(0, p.drafts);
  if (c.id === 'case-027' && a && Array.isArray(p.missing) && Number.isInteger(p.drafts)) {
    a[0] = a[0].filter(row => p.missing.includes(row.id)).slice(0, p.drafts);
  }
  if (c.id === 'case-031' && a && typeof p.event === 'string') {
    const journal = { 'S-201': [530], 'S-208': [543, 543, 544], 'S-209': [552] };
    a[0] = journal[p.event] || [];
  }
  if (c.id === 'case-035' && a && Array.isArray(p.sheets)) a[1] = p.sheets[0];
  if (c.id === 'case-037' && a && typeof p.event === 'string' && Array.isArray(p.window)) {
    const minutes = { 'S-201': 530, 'S-208': 543, 'S-209': 552 };
    a[0] = a[0].filter(row => minutes[row.event_id] >= p.window[0] && minutes[row.event_id] <= p.window[1]);
    a[2] = p.event;
  }
  if (c.id === 'case-040' && a && Array.isArray(p.window) && Array.isArray(p.signed)) {
    const ticketMinute = { 'Z-25': 529, 'Z-31': 534 };
    const minute = ticketMinute[p.signed[1]];
    a[0] = a[0].map(row => row.stage === 1 ? { ...row, minute } :
      row.stage === 2 ? { ...row, minute: p.window[0] } : row);
  }
  return [...evidence.slice(0, -1), { ...canonical, tests: [t] }];
}

function storyPythonLiteral(value) {
  if (value === null) return 'None';
  if (value === true) return 'True';
  if (value === false) return 'False';
  if (Array.isArray(value)) return '[' + value.map(storyPythonLiteral).join(', ') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value).map(([k, v]) =>
    JSON.stringify(k) + ': ' + storyPythonLiteral(v)).join(', ') + '}';
  return JSON.stringify(value);
}

function storyFixtureText(c) {
  const t = storyTestEvidence(c).at(-1)?.tests[0];
  if (!t) return '';
  return t.vars ? Object.entries(t.vars).map(([k, v]) => k + ' = ' + storyPythonLiteral(v)).join('\n')
    : c.fnName + '(' + (t.args || []).map(storyPythonLiteral).join(', ') + ')';
}

function storyOutcomeLabel(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && typeof value.kind === 'string') {
    const d = value.data || {};
    return value.kind === 'line' && d.x ? 'Точки шкалы: ' + JSON.stringify(d.x)
      : 'Спецификация графика: ' + JSON.stringify(d);
  }
  return JSON.stringify(value);
}

function installInvestigationTasks(cases) {
  for (const [id, authored] of Object.entries(INVESTIGATION_TASKS)) {
    const c = cases.find(item => item.id === id);
    if (!c || !c.playable || isRetiredCase(c)) continue;
    STORY_LEGACY_CONTENT.set(id, { ...c });
    const scene = INVESTIGATION_SCENES[id];
    const first = authored.tests[0];
    const control = authored.tests.slice(1);
    const convert = t => Object.hasOwn(t, 'globals') ? { vars: t.globals, expect: t.expect } : { args: t.args, expect: t.expect };
    const catalogue = { id: 'story-catalogue', name: 'Материал выставки', tests: [convert(first)] };
    const extra = { id: 'story-controls', name: 'Проверка на других данных', tests: control.map(convert) };
    const fixture = first.globals ? Object.entries(first.globals).map(([k, v]) => k + ' = ' + storyPythonLiteral(v)).join('\n')
      : authored.fnName + '(' + (first.args || []).map(storyPythonLiteral).join(', ') + ')';
    Object.assign(c, {
      storyRevision: STORY_REVISION, storyCheckpoint: Boolean(authored.checkpoint), storyTopic: authored.topic,
      storyScene: scene, title: authored.title, anno: scene.hook, goal: authored.topic,
      task: authored.task, example: authored.example, starter: authored.starter,
      fnName: authored.fnName, visual: authored.visual || undefined,
      briefing: [{ curator: c.curator, text: scene.hook },
        { curator: c.curator, text: scene.brief },
        { curator: c.curator, text: authored.task },
        { curator: c.curator, text: authored.lesson }],
      suspects: 'Данные каталога выставки',
      evidence: [extra, catalogue],
      materials: [
        { id: 'story-method', type: 'справка', title: authored.topic, key: true, x: 26, y: 29,
          meta: { source: 'Штаб выставки', author: 'Методисты Kodex' }, body: [authored.lesson, authored.example] },
        { id: 'story-data', type: 'запись', title: 'Входные данные выставки', key: false, x: 70, y: 63,
          meta: { source: 'Досье выставки', author: 'Оперативный центр' }, body: [
            'Это основной набор. Код также проверяется на другом наборе: не подставляйте числа или строки из примера вручную.',
            { code: fixture },
          ] },
      ],
      hints: { 1: authored.hint, 2: authored.lesson, 3: authored.example },
      versions: [{ text: 'Результат сверился с данными программы.', correct: true }],
      finale: [{ curator: c.curator, text: authored.checkpoint
        ? 'Вы получили проверенный результат. Он отправится на доску расследования после закрытия практики.'
        : 'Практика зачтена. Переходите к следующему шагу проверки каталога.' }],
    });
  }
}
