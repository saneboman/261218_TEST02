import { STORAGE_KEY, UNLOCK_RULES } from './config.js';

export function createDefaultState() {
  return {
    completedLearningZones: [],
    completedScenarios: {},
    learnedWordIds: [],
    unlockedPlaceIds: [],
    seenUnlockPopups: [],
  };
}

export function loadProgress() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw);
    return {
      completedLearningZones: Array.isArray(parsed.completedLearningZones)
        ? parsed.completedLearningZones
        : [],
      completedScenarios:
        parsed.completedScenarios && typeof parsed.completedScenarios === 'object'
          ? parsed.completedScenarios
          : {},
      learnedWordIds: Array.isArray(parsed.learnedWordIds)
        ? parsed.learnedWordIds
        : [],
      unlockedPlaceIds: Array.isArray(parsed.unlockedPlaceIds)
        ? parsed.unlockedPlaceIds
        : [],
      seenUnlockPopups: Array.isArray(parsed.seenUnlockPopups)
        ? parsed.seenUnlockPopups
        : [],
    };
  } catch {
    return createDefaultState();
  }
}

export function saveProgress(state) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('localStorage 저장 실패:', err);
  }
}

export function resetProgress() {
  const fresh = createDefaultState();
  saveProgress(fresh);
  return fresh;
}

export function getTotalStars(state) {
  return Object.values(state.completedScenarios).reduce(
    (sum, stars) => sum + (Number(stars) || 0),
    0
  );
}

export function getCompletedMissionCount(state) {
  return Object.keys(state.completedScenarios).length;
}

export function getLearnedWordCount(state) {
  return state.learnedWordIds.length;
}

export function isZoneCompleted(state, zoneId, scenarios) {
  const passedLearning = state.completedLearningZones.includes(zoneId);
  const hasCompletedScenario = scenarios
    .filter((sc) => sc.zoneId === zoneId)
    .some((sc) => (state.completedScenarios[sc.id] || 0) > 0);
  return passedLearning && hasCompletedScenario;
}

/**
 * 해금 규칙을 검사해 새로 해금되는 장소 ID 목록을 반환하고 state를 갱신한다.
 */
export function evaluateUnlocks(state, scenarios) {
  const totalStars = getTotalStars(state);
  const hasAnyCompletedZone =
    isZoneCompleted(state, 'usquare', scenarios) ||
    isZoneCompleted(state, 'subway', scenarios);

  if (!hasAnyCompletedZone) return [];

  const newlyUnlocked = [];
  for (const rule of UNLOCK_RULES) {
    if (
      totalStars >= rule.requiredStars &&
      !state.unlockedPlaceIds.includes(rule.placeId)
    ) {
      state.unlockedPlaceIds.push(rule.placeId);
      newlyUnlocked.push(rule.placeId);
    }
  }
  if (newlyUnlocked.length > 0) {
    saveProgress(state);
  }
  return newlyUnlocked;
}

export function getNextUnlockTarget(state) {
  const totalStars = getTotalStars(state);
  for (const rule of UNLOCK_RULES) {
    if (!state.unlockedPlaceIds.includes(rule.placeId)) {
      return {
        ...rule,
        remainingStars: Math.max(0, rule.requiredStars - totalStars),
      };
    }
  }
  return null;
}
