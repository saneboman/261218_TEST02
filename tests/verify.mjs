import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  composeHangul,
  decomposeHangul,
  decomposeWord,
  diagnoseSyllableMismatch,
  normalizeKoreanAnswer,
} from '../js/hangul.js';
import { calculateDialogueStars } from '../js/dialogueMode.js';
import {
  UNLOCK_RULES,
  computeGeoBounds,
  hasValidCoords,
  projectLatLng,
} from '../js/config.js';
import {
  createDefaultState,
  evaluateUnlocks,
  getCompletedMissionCount,
  getLearnedWordCount,
  getTotalStars,
  loadProgress,
  resetProgress,
  saveProgress,
} from '../js/storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function readJson(relPath) {
  const full = path.join(rootDir, relPath);
  return JSON.parse(fs.readFileSync(full, 'utf8'));
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`✅ PASS: ${name}`);
}

// ============================================================================
// 1. 유니코드 한글 합성/분해 검증
// ============================================================================
test('유니코드 합성 공식 대표 글자 검증 (가, 각, 한, 국, 어, 힣, 표, 환, 승)', () => {
  const cases = [
    { cho: 'ㄱ', jung: 'ㅏ', jong: '', expected: '가' },
    { cho: 'ㄱ', jung: 'ㅏ', jong: 'ㄱ', expected: '각' },
    { cho: 'ㅎ', jung: 'ㅏ', jong: 'ㄴ', expected: '한' },
    { cho: 'ㄱ', jung: 'ㅜ', jong: 'ㄱ', expected: '국' },
    { cho: 'ㅇ', jung: 'ㅓ', jong: '', expected: '어' },
    { cho: 'ㅎ', jung: 'ㅣ', jong: 'ㅎ', expected: '힣' },
    { cho: 'ㅍ', jung: 'ㅛ', jong: '', expected: '표' },
    { cho: 'ㅎ', jung: 'ㅘ', jong: 'ㄴ', expected: '환' },
    { cho: 'ㅅ', jung: 'ㅡ', jong: 'ㅇ', expected: '승' },
    { cho: 'ㄷ', jung: 'ㅏ', jong: 'ㄺ', expected: '닭' },
  ];

  for (const c of cases) {
    const actual = composeHangul(c.cho, c.jung, c.jong);
    assert.equal(actual, c.expected, `Expected ${c.expected}, got ${actual}`);

    const dec = decomposeHangul(c.expected);
    assert.ok(dec, `Failed to decompose ${c.expected}`);
    assert.equal(dec.cho, c.cho);
    assert.equal(dec.jung, c.jung);
    assert.equal(dec.jong, c.jong);
  }

  // 경계값(0xAC00 ~ 0xD7A3) 확인
  assert.equal(composeHangul(0, 0, 0), '가');
  assert.equal(composeHangul(18, 20, 27), '힣');
  assert.equal('가'.charCodeAt(0), 0xac00);
  assert.equal('힣'.charCodeAt(0), 0xd7a3);
});

test('오답 진단 로직 (받침 누락/불필요/초성·중성 오답)', () => {
  const targetHan = decomposeHangul('한');
  const missingBatchim = diagnoseSyllableMismatch(targetHan, {
    cho: 'ㅎ',
    jung: 'ㅏ',
    jong: '',
  });
  assert.equal(missingBatchim.isCorrect, false);
  assert.deepEqual(missingBatchim.wrongFields, ['jong']);
  assert.match(missingBatchim.reasonKo, /받침이 필요해요/);

  const targetPyo = decomposeHangul('표');
  const extraBatchim = diagnoseSyllableMismatch(targetPyo, {
    cho: 'ㅍ',
    jung: 'ㅛ',
    jong: 'ㄱ',
  });
  assert.equal(extraBatchim.isCorrect, false);
  assert.deepEqual(extraBatchim.wrongFields, ['jong']);
  assert.match(extraBatchim.reasonKo, /받침이 없어요/);
});

test('대화 입력 정규화 및 별 계산 로직', () => {
  assert.equal(
    normalizeKoreanAnswer('  표 한 장 주세요!  '),
    normalizeKoreanAnswer('표한장주세요')
  );
  assert.equal(
    normalizeKoreanAnswer('승강장이 어디예요?'),
    normalizeKoreanAnswer('승강장이 어디예요')
  );
  assert.equal(calculateDialogueStars(4, 4), 3);
  assert.equal(calculateDialogueStars(3, 4), 2);
  assert.equal(calculateDialogueStars(1, 4), 1);
});

// ============================================================================
// 2. 정적 JSON 5종 형식 및 무결성 검증
// ============================================================================
const placesData = readJson('data/places.json');
const stationsData = readJson('data/stations.json');
const wordsData = readJson('data/words.json');
const scenariosData = readJson('data/scenarios.json');
const phoneticsData = readJson('data/phonetics.json');

test('모든 JSON 파일에 meta.source 및 meta.asOf 필드 존재', () => {
  for (const [name, obj] of [
    ['places.json', placesData],
    ['stations.json', stationsData],
    ['words.json', wordsData],
    ['scenarios.json', scenariosData],
    ['phonetics.json', phoneticsData],
  ]) {
    assert.ok(obj.meta?.source, `${name}: meta.source 누락`);
    assert.ok(obj.meta?.asOf, `${name}: meta.asOf 누락`);
  }
});

test('scenarios.json 전체 무결성 (턴 수, 선택지 인덱스, 허용 답안, 힌트, 복습 단어 ID)', () => {
  const scenarios = scenariosData.scenarios;
  assert.ok(Array.isArray(scenarios) && scenarios.length >= 4);

  const usquareSc = scenarios.filter((s) => s.zoneId === 'usquare');
  const subwaySc = scenarios.filter((s) => s.zoneId === 'subway');
  assert.ok(usquareSc.length >= 2, '유·스퀘어 시나리오 최소 2개 필요');
  assert.ok(subwaySc.length >= 2, '지하철 시나리오 최소 2개 필요');

  const allWordIds = new Set();
  for (const list of Object.values(wordsData.zones)) {
    list.forEach((w) => allWordIds.add(w.id));
  }
  for (const list of Object.values(wordsData.reviewExtras)) {
    list.forEach((w) => allWordIds.add(w.id));
  }

  for (const sc of scenarios) {
    assert.ok(sc.id && sc.placeId && sc.title, `시나리오 기본 필드 누락: ${sc.id}`);
    assert.ok(
      Array.isArray(sc.turns) && sc.turns.length >= 3 && sc.turns.length <= 5,
      `${sc.id}: 턴 수는 3~5개여야 함 (현재 ${sc.turns?.length})`
    );

    sc.turns.forEach((turn, idx) => {
      assert.ok(turn.npc && turn.npcEn, `${sc.id} turn#${idx}: npc/npcEn 누락`);
      assert.ok(turn.grammarTag, `${sc.id} turn#${idx}: grammarTag 누락`);
      assert.ok(
        turn.type === 'choice' || turn.type === 'input',
        `${sc.id} turn#${idx}: 잘못된 턴 타입 ${turn.type}`
      );

      if (turn.type === 'choice') {
        assert.ok(
          Array.isArray(turn.options) &&
            turn.options.length >= 3 &&
            turn.options.length <= 4,
          `${sc.id} turn#${idx}: 선택지는 3~4개여야 함`
        );
        assert.ok(
          Number.isInteger(turn.answerIndex) &&
            turn.answerIndex >= 0 &&
            turn.answerIndex < turn.options.length,
          `${sc.id} turn#${idx}: answerIndex 범위 오류 (${turn.answerIndex})`
        );
      } else {
        assert.ok(
          Array.isArray(turn.acceptedAnswers) && turn.acceptedAnswers.length >= 1,
          `${sc.id} turn#${idx}: acceptedAnswers 누락`
        );
        turn.acceptedAnswers.forEach((ans) => {
          assert.ok(
            typeof ans === 'string' && normalizeKoreanAnswer(ans).length > 0,
            `${sc.id} turn#${idx}: 비어있는 허용 답안 존재`
          );
        });
        assert.ok(
          typeof turn.hint === 'string' && turn.hint.trim().length > 0,
          `${sc.id} turn#${idx}: input 턴 1차 힌트 누락`
        );
      }
    });

    (sc.reviewWordIds || []).forEach((wid) => {
      assert.ok(allWordIds.has(wid), `${sc.id}: 존재하지 않는 reviewWordId (${wid})`);
    });
  }
});

test('words.json 조립 가능성 및 phonetics.json 자모 커버리지 검증', () => {
  for (const [zoneId, words] of Object.entries(wordsData.zones)) {
    assert.ok(
      words.length >= 3 && words.length <= 5,
      `${zoneId}: 학습 단어는 3~5개여야 함 (현재 ${words.length})`
    );
    for (const w of words) {
      const syls = decomposeWord(w.word);
      assert.ok(syls.length > 0, `${w.id}: 한글 음절 분해 실패`);
      for (const s of syls) {
        assert.ok(
          w.tilePool.consonants.includes(s.cho),
          `${w.word}: 초성 '${s.cho}'가 tilePool.consonants에 없음`
        );
        assert.ok(
          w.tilePool.vowels.includes(s.jung),
          `${w.word}: 중성 '${s.jung}'가 tilePool.vowels에 없음`
        );
        if (s.jong) {
          assert.ok(
            w.tilePool.consonants.includes(s.jong),
            `${w.word}: 받침 '${s.jong}'가 tilePool.consonants에 없음`
          );
        }
        assert.ok(phoneticsData.phonemes[s.cho], `phonetics.json에 '${s.cho}' 누락`);
        assert.ok(phoneticsData.phonemes[s.jung], `phonetics.json에 '${s.jung}' 누락`);
        if (s.jong) {
          assert.ok(phoneticsData.phonemes[s.jong], `phonetics.json에 '${s.jong}' 누락`);
        }
      }
    }
  }
});

test('places.json 및 stations.json 좌표 및 선형 투영 검증', () => {
  assert.equal(stationsData.stations.length, 5);
  const allGeo = [
    ...stationsData.stations,
    ...placesData.places.filter(hasValidCoords),
  ];
  const bounds = computeGeoBounds(allGeo);

  for (const st of stationsData.stations) {
    assert.ok(hasValidCoords(st), `역 좌표 누락: ${st.name}`);
    const pt = projectLatLng(st.lat, st.lng, bounds);
    assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y));
  }

  const tbdPlaces = placesData.places.filter((p) => !hasValidCoords(p));
  console.log(
    'ℹ️  좌표 미확정(TODO: 확인 필요) 항목:',
    tbdPlaces.map((p) => `${p.name} (${p.id})`).join(', ') || '없음'
  );
});

// ============================================================================
// 3. 진행도 저장(localStorage), 해금 규칙, 초기화 로직 시뮬레이션
// ============================================================================
test('진행도 저장, 해금 판정(편의점 해금), 새로고침 복원 및 초기화 검증', () => {
  const mem = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => mem.set(k, String(v)),
    },
  };

  const state = createDefaultState();
  saveProgress(state);
  assert.equal(getTotalStars(loadProgress()), 0);

  // 유·스퀘어 학습 통과 + 시나리오 1 별 2개 획득 시뮬레이션
  state.completedLearningZones.push('usquare');
  state.learnedWordIds.push('w-pyo', 'w-eodi', 'w-eolma', 'w-chulbal');
  state.completedScenarios['usquare-01'] = 2;
  saveProgress(state);

  const unlocked = evaluateUnlocks(state, scenariosData.scenarios);
  assert.deepEqual(unlocked, [UNLOCK_RULES[0].placeId]);
  assert.equal(unlocked[0], 'convenience');

  // 새로고침 후 복원 검증
  const reloaded = loadProgress();
  assert.equal(getTotalStars(reloaded), 2);
  assert.equal(getCompletedMissionCount(reloaded), 1);
  assert.equal(getLearnedWordCount(reloaded), 4);
  assert.ok(reloaded.unlockedPlaceIds.includes('convenience'));

  // 초기화 검증
  const fresh = resetProgress();
  assert.equal(getTotalStars(fresh), 0);
  assert.equal(fresh.unlockedPlaceIds.length, 0);
});

console.log(`\n🎉 총 ${passed}개 자동 검증 항목 모두 통과!`);
