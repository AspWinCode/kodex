import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createCampaignAccessPolicy } from '../services/content-api/access-policy.mjs';

const ctx = vm.createContext({});
vm.runInContext(readFileSync(new URL('../packages/game-data/data.js', import.meta.url), 'utf8'), ctx);
const cases = Array.from(vm.runInContext('CASES.filter(c => c.playable && !isRetiredCase(c)).map(c => c.id)', ctx));
const access = createCampaignAccessPolicy(cases);

test('the draft demo ends at the first chapter checkpoint', () => {
  assert.equal(access.totalScenes, 53);
  assert.equal(cases[17], 'case-b15');
  assert.equal(access.decide(cases[17]), 'allowed');
  assert.equal(access.decide(cases[18]), 'requires_full_access');
});

test('enrolled LMS students and paid users keep full access; the archive is separate', () => {
  for (const flags of [{ authenticatedLmsStudent:true }, { holdsCampaignEntitlement:true }]) {
    assert.equal(access.decide(cases.at(-1), flags), 'allowed');
    assert.equal(access.decide('not-in-campaign', flags), 'not_found');
  }
  assert.equal(access.decide(cases.at(-1), { holdsCampaignEntitlement:'true' }), 'requires_full_access');
});

test('16 scenes is supported without trusting an inconsistent configuration', () => {
  const exact = createCampaignAccessPolicy(cases, { demoLastScene:16 });
  assert.equal(exact.decide(cases[15]), 'allowed');
  assert.equal(exact.decide(cases[16]), 'requires_full_access');
  assert.throws(() => createCampaignAccessPolicy(cases, { demoLastScene:53 }), TypeError);
  assert.throws(() => createCampaignAccessPolicy([cases[0],cases[0]], { demoLastScene:1 }), TypeError);
});
