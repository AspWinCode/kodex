import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function load() {
  const box = vm.createContext({ structuredClone, console, MAX_ATTEMPTS:8,
    CASE_STATE:{SOLVED:'solved',ACTIVE:'active',AVAILABLE:'available',LOCKED:'locked'}, localStorage: { getItem: () => null, setItem() {} },
    sfx() {}, logGameEvent() {}, checkAchievements: () => [],
    isRetiredDrill: () => false });
  for (const file of ['packages/game-data/data.js', 'apps/player/js/investigation-content.js',
    'apps/player/js/investigation-scenes.js', 'apps/player/js/investigation-tasks.js', 'apps/player/js/state.js', 'apps/player/js/investigation.js']) {
    vm.runInContext(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), box);
  }
  vm.runInContext('installInvestigationTasks(CASES)', box);
  return box;
}

test('every active task has an exhibition dataset and independent controls', () => {
  const box = load();
  const cases = box.playableSequence();
  assert.equal(cases.length, 53);
  assert.equal(cases.filter(c => c.storyCheckpoint).length, 8);
  assert.ok(cases.every(c => c.storyRevision === 'exhibition-2' && c.task && c.example &&
    c.evidence.length === 2 && c.evidence.every(e => e.tests.length > 0) &&
    c.evidence.every(e => e.tests.every(t => c.fnName ? Array.isArray(t.args) : typeof t.expect === 'string'))));
  assert.ok(cases.every(c => !Object.hasOwn(c, 'solution')));
});

test('one passed row does not create an investigation clue; an exact full verification does', () => {
  const box = load();
  const c = box.caseById('case-b15');
  const e = box.storyTestEvidence(c);
  assert.equal(box.storyCheckpointValue(c, { results:[{evidenceId:'story-catalogue',pass:true}] }, e), undefined);
  const full = { results:e.map(row => ({evidenceId:row.id,pass:true})) };
  const output = box.storyCheckpointValue(c, full, e);
  assert.equal(output, 'До: 6\nПосле: 3\nРазница: 3');
  vm.runInContext('S.storyCases["case-b15"] = {status:"solved",storyProof:{revision:STORY_REVISION,value:"До: 6\\nПосле: 3\\nРазница: 3"}}', box);
  assert.equal(box.storyPriorCheckpoint(box.caseById('case-006')).module, 1);
  assert.equal(box.storyPriorCheckpoint(box.caseById('case-006')).value, output);
});

test('a later Python check actually receives the recorded earlier output', () => {
  const box = load();
  const c = box.caseById('case-020');
  const clone = obj => JSON.parse(JSON.stringify(obj));
  const detachedFixture = clone(c.evidence.at(-1).tests[0].vars.missing);
  vm.runInContext('S', box).storyCases['case-006'] = {
    status: 'solved', storyProof: { revision: 'exhibition-2', value: "['P-09', 'P-12']" },
  };
  assert.deepEqual(clone(box.storyTestEvidence(c).at(-1).tests[0].vars.missing), ['P-09','P-12']);
  assert.deepEqual(clone(c.evidence.at(-1).tests[0].vars.missing), detachedFixture);
  assert.equal(box.investigationReportReady(box.investigationProgress()), false);
});

test('working a rewritten case neither overwrites an old answer nor repeats its reward', () => {
  const box = load();
  const c = box.caseById('case-a01');
  vm.runInContext('S.cases["case-a01"] = {status:"solved",code:"old",tries:2}; S.agent.credits = 99;', box);
  assert.ok(box.hasArchivedCase(c));
  assert.equal(box.caseStatus(c), 'available');
  box.takeCase(c.id);
  box.caseState(c.id).code = 'new';
  assert.equal(box.solveCase(c.id).rewarded, false);
  assert.equal(box.legacyStoryCaseState(c.id).code, 'old');
  assert.equal(box.caseState(c.id).code, 'new');
  assert.equal(vm.runInContext('S.agent.credits',box), 99);
});

test('every practice has a unique opening, briefing and post-check story beat', () => {
  const box = load();
  const cases = box.playableSequence();
  const ids = vm.runInContext('Object.keys(INVESTIGATION_SCENES)', box);
  assert.deepEqual([...ids].sort(), Array.from(cases, c => c.id).sort());
  for (const key of ['hook', 'brief', 'after']) {
    assert.equal(new Set(cases.map(c => c.storyScene?.[key])).size, 53);
  }
  for (const c of cases) {
    assert.equal(c.anno, c.storyScene.hook);
    assert.ok(c.storyScene.brief.length >= 100);
    assert.ok(c.storyScene.after.length >= 45);
    assert.equal(c.briefing[1].text, c.storyScene.brief);
    assert.equal(c.briefing[2].text, c.task);
  }
  const firstFinding = cases[2];
  assert.equal(firstFinding.id, 'case-a03');
  assert.match(firstFinding.storyScene.after, /Первая находка: снимок каталога сохранился/);
  assert.equal(Boolean(firstFinding.storyCheckpoint), false);
  const last = cases.at(-1);
  assert.equal(last.id, 'case-040');
  assert.match(last.storyScene.after, /финальный отчёт/);
  assert.ok(cases.every(c => !/Марина|З-31|Z-31/.test(c.storyScene.hook + c.storyScene.brief + c.storyScene.after)));
});
