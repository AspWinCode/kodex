import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const content = readFileSync(new URL('../apps/player/js/content-overrides.js', import.meta.url), 'utf8');
const screens = readFileSync(new URL('../apps/player/js/screens.js', import.meta.url), 'utf8');
const casesData = readFileSync(new URL('../packages/game-data/data.js', import.meta.url), 'utf8');

function load() {
  const calls = [];
  const ctx = vm.createContext({ window: {}, applyStudioOverrides: async () => {},
    caseById: id => ({ id }),
    caseStatus: c => c.id === 'locked' ? 'locked' : 'available',
    takeCase: id => calls.push(['take', id]),
    location: { set hash(url) { calls.push(['go', url]); } },
    S: {},
  });
  vm.runInContext(casesData, ctx);
  vm.runInContext(content, ctx);
  vm.runInContext(screens, ctx);
  return { ctx, cases: vm.runInContext('CASES', ctx), calls };
}

test('published text corrections leave evidence and IDs untouched', () => {
  const { ctx } = load();
  const cases = [
    { id: 'one', num: 'ДЕЛО-001', task: 'print("Как", "дела", "?")', materials: [{ body: [{ code: 'print(\'Как\', \'дела\', \'?\')' }] }] },
    { id: 'four', num: 'ДЕЛО-004', briefing: [{ text: 'Выведите ровно «Всего фруктов: 7».' }, { text: 'Ровно: Всего фруктов: 7.' }],
      evidence: [{ tests: [{ expect: 'Всего фруктов: 7' }] }] },
    { id: 'custom', num: 'ДЕЛО-004', task: 'Всего фруктов: 7.', evidence: [{ tests: [{ expect: 'Всего фруктов: 7.' }] }] },
  ];
  ctx.refineLearnerCases(cases);
  assert.deepEqual(cases.map(c => c.id), ['one', 'four', 'custom']);
  assert.equal(cases[0].task, 'print("Как", "дела?")');
  assert.equal(cases[0].materials[0].body[0].code, cases[0].task);
  assert.equal(cases[1].briefing[1].text, 'Ровно: Всего фруктов: 7');
  assert.equal(cases[1].evidence[0].tests[0].expect, 'Всего фруктов: 7');
  assert.equal(cases[2].task, 'Всего фруктов: 7.');
});

test('course conditions teach exact behavior without touching validators', async () => {
  const { ctx, cases } = load();
  const hashes = cases.map(c => JSON.stringify([c.id, c.evidence, c.fnName]));
  await ctx.window.__CONTENT_READY__;
  const byNum = n => cases.find(c => c.num === 'ДЕЛО-' + n);
  assert.match(byNum('016').materials[0].body.map(x => x.code || x).join('\n'), /print\(f"/);
  assert.match(byNum('022').task, /с нуля/);
  assert.match(byNum('023').task, /Повторы в listB не увеличивают/);
  assert.match(byNum('027').starter, /dossier =/);
  assert.match(byNum('028').task, /подстроку/);
  for (const n of ['027', '028', '031']) {
    assert.match(byNum(n).goal, /напечатайте/i);
    assert.match(byNum(n).briefing.map(x => x.text).join(' '), /напечатайте/i);
    assert.equal(byNum(n).fnName, '');
  }
  assert.match(byNum('027').materials[0].body.find(x => x.code).code, /print\(book\)/);
  assert.match(byNum('031').materials[1].body.find(x => x.code).code, /print\(ordered\)/);
  assert.match(byNum('028').materials[1].body[0], /с учётом регистра/);
  assert.match(byNum('040').task, /список словарей/);
  assert.match(byNum('040').task, /40 ≤ score < 70/);
  assert.match(byNum('045').materials[0].body.join('\n'), /ровно rows × cols/);
  assert.match(byNum('047').versions.find(v => v.correct).text, /не доказывает/);
  assert.equal(byNum('032').materials.find(m => m.title === 'Расчёт скидки').body.some(x => String(x.code).includes('def applyDiscount(')), false);
  assert.deepEqual(cases.map(c => JSON.stringify([c.id, c.evidence, c.fnName])), hashes);
});

test('answer permutation is stable across reload and validates restored data', () => {
  const { ctx } = load();
  const options = [{ correct: true }, { correct: false }, { correct: false }];
  const first = {};
  const sequence = [...ctx.reportOrder(options, first, () => 0)];
  assert.deepEqual(sequence, [1, 2, 0]);
  const restored = JSON.parse(JSON.stringify(first));
  assert.deepEqual([...ctx.reportOrder(options, restored, () => 0.99)], sequence);
  assert.deepEqual([...ctx.reportOrder(options, {versionOrder:[0,0,0]}, () => 0.99)], [0,1,2]);
});

test('start shortcuts use normal case acquisition and refuse locked cases', () => {
  const { ctx, calls } = load();
  ctx.beginPlayableCase('locked', 'fast');
  assert.deepEqual(calls, []);
  ctx.beginPlayableCase('case-025', 'fast');
  ctx.beginPlayableCase('case-026', 'brief');
  assert.deepEqual(calls, [['take','case-025'],['go','/case/case-025/bench'],
    ['take','case-026'],['go','/case/case-026/briefing?instant=1']]);
});

test('draft accepts valid chart shape and ignores incomplete runner output', () => {
  const { ctx } = load();
  assert.ok(ctx.isChartPreview({ kind:'bar', data:{ labels:['a'], values:[1] } }));
  assert.ok(ctx.isChartPreview({ kind:'hist', data:{ edges:[0,1,2], counts:[2,1] } }));
  assert.ok(ctx.isChartPreview({ kind:'line', data:{ x:[0,1], y:[3,5] } }));
  assert.equal(ctx.isChartPreview({ kind:'bar' }), false);
  assert.equal(ctx.isChartPreview({ kind:'bar', data:{ labels:[], values:[1] } }), false);
  assert.equal(ctx.isChartPreview({ kind:'line', data:{ x:[0,1], y:[NaN,5] } }), false);
  assert.match(ctx.displayPythonError("SyntaxError: '(' was never closed (<string>, line 1)"), /скобки закрыты/);
});
