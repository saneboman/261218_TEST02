/**
 * 한글 유니코드 자모 합성 / 분해 / 오답 진단 모듈
 * 공식: 0xAC00 + (초성 × 21 + 중성) × 28 + 종성
 */

export const CHOSEONG = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ',
  'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
];

export const JUNGSEONG = [
  'ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ',
  'ㅘ', 'ㅙ', 'ㅚ', 'ㅛ', 'ㅜ', 'ㅝ', 'ㅞ', 'ㅟ', 'ㅠ',
  'ㅡ', 'ㅢ', 'ㅣ',
];

export const JONGSEONG = [
  '', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ',
  'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ',
  'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
];

const HANGUL_BASE = 0xac00;
const HANGUL_END = 0xd7a3;

/**
 * 초성, 중성, 종성(자모 문자열 또는 인덱스)으로 완성형 한글 1글자를 합성한다.
 */
export function composeHangul(cho, jung, jong = '') {
  const choIdx = typeof cho === 'number' ? cho : CHOSEONG.indexOf(cho);
  const jungIdx = typeof jung === 'number' ? jung : JUNGSEONG.indexOf(jung);
  const jongIdx =
    typeof jong === 'number'
      ? jong
      : jong === '' || jong == null
        ? 0
        : JONGSEONG.indexOf(jong);

  if (
    choIdx < 0 ||
    choIdx >= CHOSEONG.length ||
    jungIdx < 0 ||
    jungIdx >= JUNGSEONG.length ||
    jongIdx < 0 ||
    jongIdx >= JONGSEONG.length
  ) {
    return null;
  }

  const codePoint = HANGUL_BASE + (choIdx * 21 + jungIdx) * 28 + jongIdx;
  return String.fromCharCode(codePoint);
}

/**
 * 부분 입력 시 화면 프리뷰용 합성 도우미
 */
export function previewSyllable(cho, jung, jong = '') {
  if (cho && jung) {
    const composed = composeHangul(cho, jung, jong || '');
    if (composed) return composed;
  }
  return [cho, jung, jong].filter(Boolean).join('');
}

/**
 * 완성형 한글 1글자를 초성/중성/종성으로 분해한다.
 */
export function decomposeHangul(char) {
  if (!char || typeof char !== 'string') return null;
  const code = char.charCodeAt(0);
  if (code < HANGUL_BASE || code > HANGUL_END) {
    return null;
  }
  const offset = code - HANGUL_BASE;
  const jongIdx = offset % 28;
  const jungIdx = Math.floor(offset / 28) % 21;
  const choIdx = Math.floor(offset / (21 * 28));

  return {
    char,
    cho: CHOSEONG[choIdx],
    jung: JUNGSEONG[jungIdx],
    jong: JONGSEONG[jongIdx],
    choIdx,
    jungIdx,
    jongIdx,
  };
}

/**
 * 단어 문자열을 완성형 한글 음절 배열로 분해 (공백 제외)
 */
export function decomposeWord(word) {
  return [...word]
    .filter((ch) => ch.trim() !== '')
    .map((ch) => decomposeHangul(ch))
    .filter(Boolean);
}

/**
 * 학습자 입력(slot)과 정답 음절(target)을 비교해 틀린 칸과 친절한 피드백을 반환
 */
export function diagnoseSyllableMismatch(target, slot) {
  const wrongFields = [];
  let reasonKo = '';
  let reasonEn = '';

  const choOk = slot.cho === target.cho;
  const jungOk = slot.jung === target.jung;
  const jongOk = (slot.jong || '') === (target.jong || '');

  if (!choOk) wrongFields.push('cho');
  if (!jungOk) wrongFields.push('jung');
  if (!jongOk) wrongFields.push('jong');

  if (wrongFields.length === 0) {
    return { isCorrect: true, wrongFields: [], reasonKo: '', reasonEn: '' };
  }

  // 가장 명확한 한 줄 이유 우선 선정
  if (!slot.cho) {
    reasonKo = '첫 자음(초성)이 비어 있어요.';
    reasonEn = 'Please pick the initial consonant.';
  } else if (!slot.jung) {
    reasonKo = '모음(중성)이 비어 있어요.';
    reasonEn = 'Please pick the vowel.';
  } else if (choOk && jungOk && target.jong && !slot.jong) {
    reasonKo = '이 글자는 받침이 필요해요!';
    reasonEn = 'This syllable needs a final consonant (batchim)!';
  } else if (choOk && jungOk && !target.jong && slot.jong) {
    reasonKo = '이 글자에는 받침이 없어요!';
    reasonEn = 'This syllable has no final consonant (batchim)!';
  } else if (!choOk) {
    reasonKo = '첫 자음(초성)을 다시 확인해 보세요.';
    reasonEn = 'Check the initial consonant again.';
  } else if (!jungOk) {
    reasonKo = '모음(중성)을 다시 확인해 보세요.';
    reasonEn = 'Check the vowel again.';
  } else {
    reasonKo = '받침(종성) 자음을 다시 확인해 보세요.';
    reasonEn = 'Check the final consonant (batchim) again.';
  }

  return {
    isCorrect: false,
    wrongFields,
    reasonKo,
    reasonEn,
  };
}

/**
 * NPC 대화 입력형 정답 비교용 문자열 정규화 (공백 + 문장부호 제거)
 */
export function normalizeKoreanAnswer(text) {
  if (typeof text !== 'string') return '';
  return text
    .trim()
    .replace(/[\s.,?!~·'"()\-–—:;…]/g, '')
    .toLowerCase();
}
