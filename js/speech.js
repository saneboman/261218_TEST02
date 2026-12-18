import { SPEECH_CONFIG } from './config.js';

let activeSequenceToken = 0;
let activeTimers = [];

export function isSpeechSupported() {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

function clearSequenceTimers() {
  for (const id of activeTimers) {
    window.clearTimeout(id);
  }
  activeTimers = [];
}

export function stopSpeech() {
  activeSequenceToken += 1;
  clearSequenceTimers();
  if (isSpeechSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // 일부 브라우저의 cancel 예외 무시
    }
  }
}

function pickKoreanVoice() {
  if (!isSpeechSupported()) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  return (
    voices.find((v) => v.lang && v.lang.toLowerCase() === 'ko-kr') ||
    voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('ko')) ||
    null
  );
}

/**
 * 단일 텍스트 발화 (Web Speech API ko-KR)
 */
export function speakText(text, { rate = SPEECH_CONFIG.normalRate, onStart, onEnd } = {}) {
  if (!isSpeechSupported()) {
    onStart?.();
    const fallbackTimer = window.setTimeout(() => onEnd?.(), 650);
    activeTimers.push(fallbackTimer);
    return false;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new window.SpeechSynthesisUtterance(text);
    utterance.lang = SPEECH_CONFIG.lang;
    utterance.rate = rate;
    const voice = pickKoreanVoice();
    if (voice) utterance.voice = voice;

    let ended = false;
    const finish = () => {
      if (ended) return;
      ended = true;
      onEnd?.();
    };

    utterance.onstart = () => onStart?.();
    utterance.onend = finish;
    utterance.onerror = finish;

    window.speechSynthesis.speak(utterance);

    // 일부 환경에서 onend가 누락되는 경우 대비 안전 타임아웃
    const safeMs = Math.max(1200, Math.round((text.length * 420) / rate) + 900);
    const guardTimer = window.setTimeout(finish, safeMs);
    activeTimers.push(guardTimer);
    return true;
  } catch {
    onEnd?.();
    return false;
  }
}

/**
 * 발음 팝업용 3회 자동 반복 재생:
 * 1회차 느리게 -> 2회차 보통 -> 3회차 보통
 * 각 회차 중 음절 인덱스를 순차 강조한다.
 */
export function speakWordThreeTimes(
  word,
  { onIteration, onSyllableHighlight, onComplete } = {}
) {
  stopSpeech();
  const token = activeSequenceToken;
  const syllables = [...word].filter((c) => c.trim() !== '');
  const schedule = [
    { round: 1, rate: SPEECH_CONFIG.slowRate, labelKo: '1/3 느리게', labelEn: 'Slow' },
    { round: 2, rate: SPEECH_CONFIG.normalRate, labelKo: '2/3 보통', labelEn: 'Normal' },
    { round: 3, rate: SPEECH_CONFIG.normalRate, labelKo: '3/3 보통', labelEn: 'Normal' },
  ];

  const runStep = (idx) => {
    if (token !== activeSequenceToken) return;
    if (idx >= schedule.length) {
      onSyllableHighlight?.(-1);
      onComplete?.();
      return;
    }

    const step = schedule[idx];
    onIteration?.(step);

    const perSyllableMs = Math.round((step.rate < 0.8 ? 420 : 260));
    syllables.forEach((_, sIdx) => {
      const t = window.setTimeout(() => {
        if (token !== activeSequenceToken) return;
        onSyllableHighlight?.(sIdx);
      }, sIdx * perSyllableMs);
      activeTimers.push(t);
    });

    const speakDone = () => {
      if (token !== activeSequenceToken) return;
      const gapTimer = window.setTimeout(() => {
        if (token !== activeSequenceToken) return;
        runStep(idx + 1);
      }, SPEECH_CONFIG.repeatGapMs);
      activeTimers.push(gapTimer);
    };

    if (isSpeechSupported()) {
      speakText(word, { rate: step.rate, onEnd: speakDone });
    } else {
      const simTimer = window.setTimeout(
        speakDone,
        Math.max(700, syllables.length * perSyllableMs + 220)
      );
      activeTimers.push(simTimer);
    }
  };

  runStep(0);
}

/**
 * 효과음 (Web Audio API — 외부 파일 없이 경쾌한 정답/오답/해금 톤 생성)
 */
let audioCtx = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return audioCtx;
}

export function playTone(type = 'success') {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') ctx.resume();
    const now = ctx.currentTime;
    const notes =
      type === 'success'
        ? [523.25, 659.25, 783.99]
        : type === 'unlock'
          ? [523.25, 659.25, 783.99, 1046.5]
          : [280, 220];

    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type === 'error' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.09);
      gain.gain.setValueAtTime(0.001, now + i * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.12, now + i * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.24);
    });
  } catch {
    // 오디오 자동재생 제한 시 무시
  }
}
