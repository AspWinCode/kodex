import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const data = readFileSync(new URL('../packages/game-data/data.js', import.meta.url), 'utf8');
const story = readFileSync(new URL('../apps/player/js/investigation.js', import.meta.url), 'utf8');
function load() {
  const calls = [];
  const ctx = vm.createContext({
    activeCases: () => [], nextPlayableCase: () => null, bindCommon() {}, save() { calls.push('save'); },
    moduleName: String, esc: String, CASE_STATE: { SOLVED: 'solved' }, caseStatus: c => ctx.S.cases[c.id]?.status,
    S: { cases: {} }, publicAccountUI: { beta: () => false },
  });
  vm.runInContext(data, ctx);
  vm.runInContext(story, ctx);
  vm.runInContext('function playableSequence() { return CASES.filter(c => c.playable && !isRetiredCase(c)); }', ctx);
  return { ctx, calls, cases: vm.runInContext('playableSequence()', ctx) };
}

test('eight story chapters cover all active cases once and preserve historical IDs', () => {
  const { ctx, cases } = load();
  const total = ctx.investigationProgress();
  assert.deepEqual(Array.from(total, c => c.module), [1, 2, 3, 4, 6, 7, 8, 9]);
  assert.deepEqual(Array.from(total, c => c.cases.length), [18, 5, 8, 5, 2, 5, 7, 3]);
  const missions = vm.runInContext('INVESTIGATION_MISSIONS', ctx);
  assert.deepEqual(Object.keys(missions).sort(), Array.from(cases, c => c.id).sort());
});

test('early and out-of-order progress never reveals the culprit or final answers', () => {
  const { ctx, calls, cases } = load();
  for (const c of cases.filter(c => c.module === 9)) ctx.S.cases[c.id] = { status: 'solved' };
  const root = { innerHTML: '', querySelector() { return null; } };
  ctx.renderInvestigation(root);
  assert.match(root.innerHTML, /Откроется после предыдущей главы/);
  assert.doesNotMatch(root.innerHTML, /Марина|З-31|name="why"/);
  assert.deepEqual(calls, []);
  for (const c of cases.filter(c => c.module === 1)) ctx.S.cases[c.id] = { status: 'solved' };
  ctx.renderInvestigation(root);
  assert.match(root.innerHTML, /карточек стало на три меньше/);
  assert.match(root.innerHTML, /Какие три карточки нужно искать в архиве/);
  assert.doesNotMatch(root.innerHTML, /файлы всех трёх проектов на месте|Марина/);
});

test('a completed sequence renders the report without changing counters', () => {
  const { ctx, calls, cases } = load();
  for (const c of cases) ctx.S.cases[c.id] = { status: 'solved', tries: 3, code: 'retained' };
  const before = JSON.stringify(ctx.S.cases);
  const root = { innerHTML: '', querySelector() { return null; } };
  ctx.renderInvestigation(root);
  assert.match(root.innerHTML, /id="investigation-report"/);
  assert.doesNotMatch(root.innerHTML, /Тайна раскрыта/);
  assert.equal(ctx.investigationReportValid({ who: 'tech', what: 'sheet', why: 'authors' }), false);
  assert.equal(ctx.investigationReportValid({ who: 'curator', what: 'sheet', why: 'authors' }), true);
  ctx.S.investigationComputedReport = { who: 'curator', what: 'sheet', why: 'authors' };
  ctx.renderInvestigation(root);
  assert.match(root.innerHTML, /Тайна раскрыта/);
  assert.doesNotMatch(root.innerHTML, /id="investigation-report"/);
  assert.equal(JSON.stringify(ctx.S.cases), before);
  assert.deepEqual(calls, []);
});
