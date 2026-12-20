import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const files = [
  'packages/game-data/data.js',
  'apps/player/js/state.js',
  'apps/player/js/engine.js',
  'apps/player/js/app.js',
];
function setup() {
  const calls = [];
  const screen = {};
  const ctx = vm.createContext({
    localStorage: { getItem: () => null, setItem() {} },
    window: { addEventListener() {} },
    document: { getElementById: () => screen },
    location: { hash: '#/hub' },
    URLSearchParams,
    renderHub: () => {},
    renderRegistry: () => calls.push('registry'),
    renderPolygon: () => calls.push('polygon'),
    renderArchive: (_, id) => calls.push('archive:' + id),
    renderDrill: (_, id) => calls.push('drill:' + id),
    renderBench: (_, c) => calls.push('bench:' + c.id),
    closeJarvis() {},
    go(path) { ctx.location.hash = '#' + path; },
    screen,
  });
  const run = (code) => vm.runInContext(code, ctx);
  for (const f of files) {
    vm.runInContext(readFileSync(new URL('../' + f, import.meta.url), 'utf8'), ctx, { filename: f });
  }
  run('renderShell = () => screen; S.onboarded = true;');
  const route = (hash) => {
    ctx.location.hash = hash;
    run('route()');
    return ctx.location.hash;
  };
  return { run, route, calls };
}
const asJSON = (v) => JSON.parse(JSON.stringify(v));

test('campaign skips all four legacy Turtle cases and keeps IDs and other modules', () => {
  const { run } = setup();
  assert.equal(run('playableSequence().length'), 53);
  assert.deepEqual(asJSON(run('moduleProgress(5)')), { solved: 0, total: 0, done: false });
  assert.equal(run('moduleProgress(6).total'), 2);
  assert.equal(run('moduleProgress(7).total'), 5);
  assert.equal(run('moduleProgress(8).total'), 7);
  assert.equal(run('moduleProgress(9).total'), 3);
  assert.equal(run('caseById("case-026").num'), 'ДЕЛО-041');
  assert.equal(run('casePrereq(caseById("case-025")).id'), 'case-021b');
  assert.equal(run('casePrereq(caseById("case-027")).id'), 'case-025');
  assert.equal(run('nextPlayableCase().id'), run('playableSequence()[0].id'));
  run('for (const c of playableSequence().filter(x => x.module <= 4)) caseState(c.id).status = CASE_STATE.SOLVED;');
  assert.equal(run('nextPlayableCase().id'), 'case-025');
  run('caseState("case-025").status = CASE_STATE.SOLVED');
  assert.equal(run('nextPlayableCase().id'), 'case-027');
});

test('legacy drafts and completions keep data but cannot block or reopen the active sequence', () => {
  const { run, route, calls } = setup();
  run(`
    S.cases['case-022'] = { status: CASE_STATE.ACTIVE, code: 'legacy draft', attempts: 2 };
    S.cases['case-023'] = { status: CASE_STATE.SOLVED, code: 'legacy solved' };
    S.agent.reputation = 512;
    S.agent.badges = ['mod-5'];
    S.messages = [{ caseId: 'case-022', text: 'old invitation', read: false }];
  `);
  const prior = run('JSON.stringify(S)');
  assert.equal(run('activeCases().length'), 0);
  assert.equal(run('solvedCases().filter(c => isRetiredCase(c)).length'), 1);
  assert.equal(run('unreadCount()'), 0);
  assert.equal(route('#/case/case-022/bench'), '#/archive/case-022');
  route('#/archive/case-022');
  assert.equal(calls.at(-1), 'archive:case-022');
  assert.equal(route('#/case/case-023/report'), '#/archive/case-023');
  assert.equal(route('#/case/case-024/briefing'), '#/registry');
  run('takeCase("case-024")');
  assert.equal(run('JSON.stringify(S)'), prior);
});

test('campaign completion and Polygon badge require only current tasks', () => {
  const { run, route, calls } = setup();
  run(`
    for (const c of playableSequence()) caseState(c.id).status = CASE_STATE.SOLVED;
    for (const d of playableDrills()) S.polygon[d.id] = { done: true };
  `);
  assert.equal(run('nextPlayableCase()'), null);
  assert.equal(run('playableDrills().length'), 13);
  assert.equal(run('playableDrills().some(d => d.id === "drill-chart")'), true);
  assert.equal(run('checkAchievements(playableSequence().at(-1), { studied: [] }).includes("certificate")'), true);
  assert.equal(route('#/polygon/drill-turtle'), '#/polygon');
  assert.equal(run('Object.hasOwn(S.polygon, "drill-turtle")'), false);
  run('S.polygon["drill-turtle"] = { done: false, code: "preserved" }');
  route('#/polygon/drill-turtle');
  assert.equal(calls.at(-1), 'drill:drill-turtle');
  assert.equal(run('S.polygon["drill-turtle"].code'), 'preserved');
  run('var earned = []; grantBadge = id => earned.push(id); checkPolygonScoutAchievement()');
  assert.deepEqual(asJSON(run('earned')), ['polygon-scout']);
});