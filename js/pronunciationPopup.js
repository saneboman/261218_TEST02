import { decomposeWord } from './hangul.js';
import {
  isSpeechSupported,
  speakText,
  speakWordThreeTimes,
  stopSpeech,
} from './speech.js';
import { SPEECH_CONFIG } from './config.js';

function getPhonemeData(phonetics, jamo) {
  return phonetics?.phonemes?.[jamo] || phonetics?.default;
}

/**
 * 옆모습 단면 입모양 SVG (입술, 혀 위치, 입 벌림, 비음/거센소리 공기 흐름)
 */
function buildSideProfileSvg(side, label) {
  const jaw = side.jawOpen ?? 12;
  const protrude = side.lipProtrude ?? 0;
  const tipX = side.tongueTipX ?? 52;
  const tipY = side.tongueTipY ?? 72;
  const bodyX = side.tongueBodyX ?? 66;
  const bodyY = side.tongueBodyY ?? 68;

  const upperLipX = 28 - protrude * 0.45;
  const lowerLipX = 30 - protrude * 0.45;
  const lowerLipY = 64 + jaw * 0.85;
  const lowerJawY = 74 + jaw * 0.9;

  const nasalPath = side.nasal
    ? `<path d="M 86 58 Q 74 34 40 34" fill="none" stroke="#1565c0" stroke-width="2.5" stroke-dasharray="4 3" />
       <polygon points="35,34 42,30 42,38" fill="#1565c0" />
       <text x="58" y="28" font-size="9" font-weight="700" fill="#1565c0">코(비음)</text>`
    : '';

  const airPath = side.aspirated
    ? `<path d="M 38 61 Q 20 61 8 59" fill="none" stroke="#d84315" stroke-width="2.5" stroke-dasharray="3 2" />
       <polygon points="4,59 11,55 11,63" fill="#d84315" />`
    : '';

  const tenseBadge = side.tense
    ? `<circle cx="90" cy="92" r="5" fill="#d84315" />
       <text x="98" y="95" font-size="8" font-weight="800" fill="#d84315">힘!</text>`
    : '';

  return `
    <svg viewBox="0 0 130 115" role="img" aria-label="${label} 옆모습 발음 단면도">
      <!-- 머리/얼굴 윤곽 -->
      <path d="M 112 10 L 42 10 Q 34 10 34 22 L 24 40 Q 22 44 28 45 L 32 46
               L ${upperLipX} 54 Q ${upperLipX - 4} 57 ${upperLipX + 2} 59 L 36 59
               L 36 ${lowerLipY} L ${lowerLipX + 2} ${lowerLipY} Q ${lowerLipX - 4} ${lowerLipY + 4} ${lowerLipX + 2} ${lowerLipY + 8}
               L 36 ${lowerJawY + 12} Q 42 108 66 108 L 112 108 Z"
            fill="#fde8d7" stroke="#b07d62" stroke-width="1.8" />
      <!-- 입안 공간(구강) -->
      <path d="M 34 54 Q 54 40 82 44 Q 96 48 96 76 L 96 106 L 78 106 L 78 82 Q 58 ${lowerJawY + 6} 36 ${lowerLipY} Z"
            fill="#fff5f5" stroke="#d9a09a" stroke-width="1.4" />
      <!-- 입천장(경구개/연구개) 강조선 -->
      <path d="M 38 51 Q 56 39 82 44" fill="none" stroke="#c06c64" stroke-width="2.4" stroke-linecap="round" />
      <!-- 윗니 & 아랫니 -->
      <rect x="34" y="52" width="5" height="7" rx="1.5" fill="#ffffff" stroke="#b0bec5" stroke-width="1" />
      <rect x="35" y="${lowerLipY - 6}" width="5" height="6" rx="1.5" fill="#ffffff" stroke="#b0bec5" stroke-width="1" />
      <!-- 혀 (파라미터 기반 동적 곡선) -->
      <path d="M 42 ${lowerJawY + 4}
               Q ${tipX - 6} ${tipY + 4} ${tipX} ${tipY}
               Q ${bodyX} ${bodyY} 84 ${Math.min(92, bodyY + 14)}
               L 84 104 L 44 104 Z"
            fill="#ef6c72" stroke="#b71c1c" stroke-width="1.5" />
      <!-- 혀끝 포인트 -->
      <circle cx="${tipX}" cy="${tipY}" r="3.2" fill="#ffeb3b" stroke="#b71c1c" stroke-width="1" />
      ${nasalPath}
      ${airPath}
      ${tenseBadge}
    </svg>
  `;
}

/**
 * 정면 입술 모양 SVG (입 가로폭, 세로 벌림, 둥글림, 치아 보임)
 */
function buildFrontLipsSvg(front, label) {
  const w = front.width ?? 32;
  const h = front.height ?? 12;
  const round = front.round ?? 0.25;
  const cx = 65;
  const cy = 58;

  const lipThick = 7 + round * 4;
  const outerW = w + 10;
  const outerH = h + lipThick;
  const cupidsDip = (1 - round) * 5;

  const teethMarkup =
    front.teethVisible && h >= 7
      ? `<rect x="${cx - w * 0.62}" y="${cy - h + 1}" width="${w * 1.24}" height="${Math.min(7, h * 0.45)}" rx="2" fill="#ffffff" />`
      : '';

  const tongueMarkup =
    h >= 11
      ? `<ellipse cx="${cx}" cy="${cy + h * 0.45}" rx="${w * 0.55}" ry="${h * 0.36}" fill="#e57373" />`
      : '';

  return `
    <svg viewBox="0 0 130 115" role="img" aria-label="${label} 정면 입술 모양">
      <!-- 얼굴 하단 배경 -->
      <ellipse cx="${cx}" cy="${cy}" rx="56" ry="48" fill="#fde8d7" stroke="#d7b49e" stroke-width="1.5" />
      <!-- 윗입술 + 아랫입술 바깥 윤곽 -->
      <path d="M ${cx - outerW} ${cy}
               Q ${cx - outerW * 0.55} ${cy - outerH} ${cx - outerW * 0.16} ${cy - outerH + cupidsDip * 0.4}
               Q ${cx} ${cy - outerH + cupidsDip} ${cx + outerW * 0.16} ${cy - outerH + cupidsDip * 0.4}
               Q ${cx + outerW * 0.55} ${cy - outerH} ${cx + outerW} ${cy}
               Q ${cx + outerW * 0.6} ${cy + outerH + 3} ${cx} ${cy + outerH + 3}
               Q ${cx - outerW * 0.6} ${cy + outerH + 3} ${cx - outerW} ${cy} Z"
            fill="#e57373" stroke="#b71c1c" stroke-width="1.6" />
      <!-- 입 안쪽 열림 -->
      <ellipse cx="${cx}" cy="${cy}" rx="${w}" ry="${Math.max(2, h)}" fill="#5d1f24" />
      ${tongueMarkup}
      ${teethMarkup}
    </svg>
  `;
}

export class PronunciationPopup {
  constructor({ overlayEl, bodyEl, phonetics }) {
    this.overlayEl = overlayEl;
    this.bodyEl = bodyEl;
    this.phonetics = phonetics;
    this.onClose = null;
    this.currentWord = null;
    this.syllables = [];
    this.selectedSyllableIdx = 0;
    this.selectedPhoneme = 'ㅏ';

    this.overlayEl.addEventListener('click', (e) => {
      if (e.target === this.overlayEl) {
        this.close();
      }
    });
  }

  open(wordObj, { buttonLabel = '다음 ▶ / Next', onClose = null } = {}) {
    stopSpeech();
    this.currentWord = wordObj;
    this.onClose = onClose;
    this.buttonLabel = buttonLabel;
    this.syllables = decomposeWord(wordObj.word);
    this.selectedSyllableIdx = 0;
    this.selectedPhoneme = this.pickDefaultPhonemeForSyllable(this.syllables[0]);

    this.render();
    this.overlayEl.classList.remove('hidden');

    // 자동 3회 반복 재생 (1회차 느리게, 2~3회차 보통)
    this.playThreeTimes();
  }

  close() {
    stopSpeech();
    this.overlayEl.classList.add('hidden');
    const cb = this.onClose;
    this.onClose = null;
    cb?.();
  }

  pickDefaultPhonemeForSyllable(syl) {
    if (!syl) return 'ㅏ';
    // 초성 'ㅇ'은 무음이므로 중성 모음을 대표 입모양으로 표시
    if (syl.cho === 'ㅇ') return syl.jung;
    return syl.cho;
  }

  getPhonemesOfSyllable(syl) {
    if (!syl) return [];
    const list = [
      { jamo: syl.cho, role: '초성', type: 'consonant' },
      { jamo: syl.jung, role: '중성', type: 'vowel' },
    ];
    if (syl.jong) {
      list.push({ jamo: syl.jong, role: '받침', type: 'consonant' });
    }
    return list;
  }

  playThreeTimes() {
    const word = this.currentWord?.word;
    if (!word) return;
    const roundBadge = this.bodyEl.querySelector('#pron-round-badge');

    speakWordThreeTimes(word, {
      onIteration: (step) => {
        if (roundBadge) {
          roundBadge.textContent = `🔊 ${step.labelKo} · ${step.labelEn}`;
        }
      },
      onSyllableHighlight: (sIdx) => {
        this.highlightSyllable(sIdx);
        if (sIdx >= 0 && this.syllables[sIdx]) {
          this.selectedSyllableIdx = sIdx;
          this.selectedPhoneme = this.pickDefaultPhonemeForSyllable(
            this.syllables[sIdx]
          );
          this.updateMouthSection();
        }
      },
      onComplete: () => {
        if (roundBadge) {
          roundBadge.textContent = '✅ 3회 듣기 완료 · Finished 3 repeats';
        }
      },
    });
  }

  highlightSyllable(idx) {
    const chips = this.bodyEl.querySelectorAll('.pron-syllable-chip');
    chips.forEach((chip, i) => {
      chip.classList.toggle('is-playing', i === idx);
    });
  }

  updateMouthSection() {
    const syl = this.syllables[this.selectedSyllableIdx];
    const phonemes = this.getPhonemesOfSyllable(syl);
    const tabsHost = this.bodyEl.querySelector('#pron-phoneme-tabs');
    const mouthHost = this.bodyEl.querySelector('#pron-mouth-grid');
    const tipHost = this.bodyEl.querySelector('#pron-phoneme-tip');

    if (tabsHost) {
      tabsHost.innerHTML = phonemes
        .map(
          (p) => `
          <button type="button"
            class="phoneme-tab ${p.type} ${p.jamo === this.selectedPhoneme ? 'is-active' : ''}"
            data-jamo="${p.jamo}">
            ${p.jamo} <small>(${p.role})</small>
          </button>`
        )
        .join('');

      tabsHost.querySelectorAll('.phoneme-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.selectedPhoneme = btn.dataset.jamo;
          this.updateMouthSection();
        });
      });
    }

    const pData = getPhonemeData(this.phonetics, this.selectedPhoneme);
    if (mouthHost && pData) {
      mouthHost.innerHTML = `
        <div class="mouth-card">
          <div class="mouth-card-label">옆모습 단면 · Side view (${this.selectedPhoneme})</div>
          ${buildSideProfileSvg(pData.side, this.selectedPhoneme)}
        </div>
        <div class="mouth-card">
          <div class="mouth-card-label">정면 입술 · Front lips (${this.selectedPhoneme})</div>
          ${buildFrontLipsSvg(pData.front, this.selectedPhoneme)}
        </div>
      `;
    }

    if (tipHost && pData) {
      tipHost.innerHTML = `
        <strong>[${this.selectedPhoneme}] 발음 포인트:</strong> ${pData.tipKo}
        <span class="en-inline">${pData.tipEn}</span>
      `;
    }

    // 음절 칩 선택 상태 동기화
    this.bodyEl.querySelectorAll('.pron-syllable-chip').forEach((chip, i) => {
      chip.classList.toggle('is-selected', i === this.selectedSyllableIdx);
    });
  }

  render() {
    const w = this.currentWord;
    const hasChange =
      w.actualPronunciation &&
      w.actualPronunciation.replace(/\s+/g, '') !== w.word.replace(/\s+/g, '');

    const speechNotice = isSpeechSupported()
      ? ''
      : '<p class="meta-note">🔇 이 브라우저에서는 소리 재생이 지원되지 않아요. 입모양과 발음 표기를 보고 따라해 보세요.</p>';

    this.bodyEl.innerHTML = `
      <div class="pron-header">
        <div id="pron-round-badge" class="pron-round-pill">🔊 발음 듣는 중...</div>
        <h2 id="pron-modal-title" class="hidden">${w.word} 발음 안내</h2>

        <div class="pron-word-row" role="group" aria-label="단어 음절 선택">
          ${this.syllables
            .map(
              (s, idx) => `
              <button type="button" class="pron-syllable-chip ${idx === 0 ? 'is-selected' : ''}" data-syl-idx="${idx}">
                ${s.char}
              </button>`
            )
            .join('')}
        </div>

        <div class="pron-meta">
          <span class="pron-actual">
            발음: [${w.actualPronunciation || w.word}]${hasChange ? ' ✨' : ''}
          </span>
          <span class="pron-roman">${w.romanization || ''}</span>
        </div>

        <p class="pron-note">
          ${w.emoji || ''} <strong>${w.meaningKo}</strong> (${w.meaningEn})<br />
          ${w.pronunciationNoteKo || ''}
          <span class="pron-note-en">${w.pronunciationNoteEn || ''}</span>
        </p>
        ${speechNotice}
      </div>

      <div id="pron-phoneme-tabs" class="phoneme-tabs"></div>
      <div id="pron-mouth-grid" class="mouth-grid"></div>
      <div id="pron-phoneme-tip" class="phoneme-tip"></div>

      <div class="btn-row">
        <button id="btn-pron-replay" type="button" class="btn btn-secondary btn-sm">🔁 다시 듣기</button>
        <button id="btn-pron-slow" type="button" class="btn btn-secondary btn-sm">🐢 느리게</button>
        <button id="btn-pron-next" type="button" class="btn btn-primary btn-sm">${this.buttonLabel}</button>
      </div>

      <p class="pron-disclaimer">
        ※ ${this.phonetics.meta.disclaimerKo}<br />
        ${this.phonetics.meta.disclaimerEn}
      </p>
    `;

    this.bodyEl.querySelectorAll('.pron-syllable-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const idx = Number(chip.dataset.sylIdx);
        this.selectedSyllableIdx = idx;
        this.selectedPhoneme = this.pickDefaultPhonemeForSyllable(
          this.syllables[idx]
        );
        this.updateMouthSection();
      });
    });

    this.bodyEl
      .querySelector('#btn-pron-replay')
      .addEventListener('click', () => this.playThreeTimes());

    this.bodyEl.querySelector('#btn-pron-slow').addEventListener('click', () => {
      stopSpeech();
      const roundBadge = this.bodyEl.querySelector('#pron-round-badge');
      if (roundBadge) roundBadge.textContent = '🐢 천천히 듣기 · Slow';
      speakText(w.word, { rate: SPEECH_CONFIG.slowRate });
    });

    this.bodyEl
      .querySelector('#btn-pron-next')
      .addEventListener('click', () => this.close());

    this.updateMouthSection();
  }
}
