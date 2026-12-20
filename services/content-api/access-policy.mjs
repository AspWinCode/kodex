// Preliminary entitlement policy for the exhibition campaign. Not yet wired to HTTP.
export const DEFAULT_DEMO_LAST_SCENE = 18;

export function createCampaignAccessPolicy(orderedIds, { demoLastScene = DEFAULT_DEMO_LAST_SCENE } = {}) {
  if (!Array.isArray(orderedIds) || !orderedIds.length ||
      orderedIds.some(id => typeof id !== 'string' || id.length === 0) ||
      new Set(orderedIds).size !== orderedIds.length ||
      !Number.isSafeInteger(demoLastScene) || demoLastScene < 1 || demoLastScene >= orderedIds.length) {
    throw new TypeError('Invalid campaign access configuration');
  }

  const stages = new Map(orderedIds.map((id, index) => [id, index + 1]));
  return Object.freeze({
    demoLastScene,
    totalScenes: stages.size,
    // These flags must come only from authenticated server state, never request JSON.
    decide(caseId, { authenticatedLmsStudent = false, holdsCampaignEntitlement = false } = {}) {
      const scene = stages.get(caseId);
      if (scene === undefined) return 'not_found';
      if (authenticatedLmsStudent === true || holdsCampaignEntitlement === true || scene <= demoLastScene) {
        return 'allowed';
      }
      return 'requires_full_access';
    },
  });
}
