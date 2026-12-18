import {
  JONGSEONG,
  decomposeWord,
  diagnoseSyllableMismatch,
  previewSyllable,
} from './hangul.js';
import { playTone } from './speech.js';

export class LearningMode {
  constructor({ containerEl, pronunciationPopup, onComplete, onBackToMap }) {
    this.containerEl = containerEl;
    this.pronunciationPopup = pronunciationPopup;
    this.onComplete = onComplete;
    this.onBackToMap = onBackToMap;

    this.zoneName = '';
    this.queue = [];
    this.missedWords = [];
    this.currentIndex = 0;
    this.isReviewRound = false;
    this.learnedIds = new Set();

    // 현재 단어 상태
    this.targetSyllables = [];
    this.slots = [];
    this.activeSylIdx = 0;
    this.activeField = 'cho'; // 'cho' | 'jung' | 'jong'
    this.feedback = { type: 'info', ko: '', en: '' };
    this.wrongMap = {}; // { '0-jong': true }
    this.attemptedWrongOnCurrent = false;
  }

  start({ zoneName, words }) {
    this.zoneName = zoneName;
    this.queue = [...words];
    this.missedWords = [];
    this.currentIndex = 0;
    this.isReviewRound = false;
    this.learnedIds = new Set();
    this.loadCurrentWord();
  }

  loadCurrentWord() {
    const wordObj = this.queue[this.currentIndex];
    if (!wordObj) return;
    this.targetSyllables = decomposeWord(wordObj.word);
    this.slots = this.targetSyllables.map(() => ({
      cho: '',
      jung: '',
      jong: '',
    }));
    this.activeSylIdx = 0;
    this.activeField = 'cho';
    this.wrongMap = {};
    this.attemptedWrongOnCurrent = false;
    this.feedback = {
      type: 'info',
      ko: '파란 자음과 주황 모음을 눌러 단어를 조립해 보세요!',
      en: 'Tap blue consonants and orange vowels to assemble the Korean word.',
    };
    this.render();
  }

  handleTileTap(jamo, tileType) {
    const slot = this.slots[this.activeSylIdx];
    if (!slot) return;
    this.wrongMap = {};

    if (tileType === 'consonant') {
      if (this.activeField === 'cho') {
        slot.cho = jamo;
        this.activeField = 'jung';
      } else if (this.activeField === 'jong') {
        if (JONGSEONG.includes(jamo)) {
          slot.jong = jamo;
          this.advanceToNextEmptySyllable();
        }
      } else {
        // 현재 모음 칸에 포커스되어 있는데 자음을 눌렀을 때:
        // 초성이 비었으면 초성에, 이미 초성+중성이 있으면 종성에 스마트 입력
        if (!slot.cho) {
          slot.cho = jamo;
          this.activeField = 'jung';
        } else if (slot.jung && JONGSEONG.includes(jamo)) {
          slot.jong = jamo;
          this.advanceToNextEmptySyllable();
        } else {
          slot.cho = jamo;
        }
      }
    } else if (tileType === 'vowel') {
      slot.jung = jamo;
      // 모음을 채웠으면 다음 칸(받침 또는 다음 글자 초성)으로 자연스럽게 포커스
      const target = this.targetSyllables[this.activeSylIdx];
      if (target && target.jong) {
        this.activeField = 'jong';
      } else if (this.activeSylIdx + 1 < this.slots.length) {
        this.activeSylIdx += 1;
        this.activeField = 'cho';
      } else {
        this.activeField = 'jong';
      }
    }

    this.render();
  }

  advanceToNextEmptySyllable() {
    if (this.activeSylIdx + 1 < this.slots.length) {
      const nextSlot = this.slots[this.activeSylIdx + 1];
      if (!nextSlot.cho) {
        this.activeSylIdx += 1;
        this.activeField = 'cho';
      }
    }
  }

  handleHint() {
    // 첫 번째로 미완성/오답인 음절의 첫 자음(초성)을 공개
    let targetIdx = this.slots.findIndex(
      (s, i) => s.cho !== this.targetSyllables[i].cho
    );
    if (targetIdx < 0) targetIdx = 0;

    const firstConsonant = this.targetSyllables[targetIdx].cho;
    this.slots[targetIdx].cho = firstConsonant;
    this.activeSylIdx = targetIdx;
    this.activeField = 'jung';
    this.wrongMap = {};
    this.feedback = {
      type: 'hint',
      ko: `💡 힌트: ${targetIdx + 1}번째 글자의 첫 자음은 '${firstConsonant}'예요!`,
      en: `Hint: The first consonant of syllable #${targetIdx + 1} is '${firstConsonant}'.`,
    };
    this.render();
  }

  handleClearCurrent() {
    const slot = this.slots[this.activeSylIdx];
    if (!slot) return;
    slot.cho = '';
    slot.jung = '';
    slot.jong = '';
    this.activeField = 'cho';
    this.wrongMap = {};
    this.render();
  }

  handleCheck() {
    const wordObj = this.queue[this.currentIndex];
    const wrongMap = {};
    let firstReason = null;

    this.targetSyllables.forEach((target, idx) => {
      const result = diagnoseSyllableMismatch(target, this.slots[idx]);
      if (!result.isCorrect) {
        result.wrongFields.forEach((f) => {
          wrongMap[`${idx}-${f}`] = true;
        });
        if (!firstReason) {
          firstReason = { idx, ...result };
        }
      }
    });

    if (firstReason) {
      playTone('error');
      this.wrongMap = wrongMap;
      this.activeSylIdx = firstReason.idx;
      this.activeField = firstReason.wrongFields[0] || 'cho';
      this.feedback = {
        type: 'error',
        ko: `${firstReason.idx + 1}번째 글자: ${firstReason.reasonKo}`,
        en: `Syllable #${firstReason.idx + 1}: ${firstReason.reasonEn}`,
      };

      if (!this.attemptedWrongOnCurrent) {
        this.attemptedWrongOnCurrent = true;
        if (!this.missedWords.some((w) => w.id === wordObj.id)) {
          this.missedWords.push(wordObj);
        }
      }
      this.render();
      return;
    }

    // 정답!
    playTone('success');
    this.learnedIds.add(wordObj.id);
    this.feedback = {
      type: 'success',
      ko: `🎉 정답이에요! "${wordObj.word}" 발음을 들어볼까요?`,
      en: `Correct! Let's listen to "${wordObj.word}".`,
    };
    this.render();

    const isLastWord =
      this.currentIndex === this.queue.length - 1 &&
      (this.isReviewRound || this.missedWords.length === 0);

    this.pronunciationPopup.open(wordObj, {
      buttonLabel: isLastWord ? '대화 시작하기 ▶ / Next' : '다음 단어 ▶ / Next',
      onClose: () => this.moveNext(),
    });
  }

  moveNext() {
    if (this.currentIndex + 1 < this.queue.length) {
      this.currentIndex += 1;
      this.loadCurrentWord();
      return;
    }

    // 틀린 단어가 있으면 복습 라운드 자동 시작
    if (!this.isReviewRound && this.missedWords.length > 0) {
      this.isReviewRound = true;
      this.queue = [...this.missedWords];
      this.missedWords = [];
      this.currentIndex = 0;
      this.loadCurrentWord();
      this.feedback = {
        type: 'hint',
        ko: '🔁 복습 라운드! 아까 틀렸던 단어를 한 번 더 조립해 봐요.',
        en: 'Review Round! Let’s assemble the word(s) you missed once more.',
      };
      this.render();
      return;
    }

    // 학습 미션 통과!
    this.onComplete([...this.learnedIds]);
  }

  render() {
    const wordObj = this.queue[this.currentIndex];
    if (!wordObj) return;

    const total = this.queue.length;
    const progressPct = Math.round(((this.currentIndex + 1) / total) * 100);

    const consonants = wordObj.tilePool?.consonants || ['ㄱ', 'ㄴ', 'ㄷ', 'ㄹ', 'ㅁ'];
    const vowels = wordObj.tilePool?.vowels || ['ㅏ', 'ㅓ', 'ㅗ', 'ㅜ', 'ㅣ'];

    this.containerEl.innerHTML = `
      <div class="card">
        <div class="step-header">
          <span class="step-badge ${this.isReviewRound ? 'review' : ''}">
            ${this.isReviewRound ? '🔁 복습 라운드 · Review' : `🔤 학습 미션 · ${this.zoneName}`}
          </span>
          <strong>${this.currentIndex + 1} / ${total}</strong>
        </div>
        <div class="progress-track" aria-hidden="true">
          <div class="progress-fill" style="width: ${progressPct}%"></div>
        </div>

        <div class="word-prompt">
          <div class="word-emoji" aria-hidden="true">${wordObj.emoji}</div>
          <p class="word-meaning-ko">${wordObj.meaningKo}</p>
          <p class="word-meaning-en">${wordObj.meaningEn}</p>
        </div>

        <div class="syllable-row">
          ${this.slots
            .map((slot, idx) => {
              const composed = previewSyllable(slot.cho, slot.jung, slot.jong);
              const isActive = idx === this.activeSylIdx;
              return `
                <div class="syllable-box ${isActive ? 'is-active' : ''}" data-syl-box="${idx}">
                  <div class="syllable-preview ${composed ? 'has-char' : ''}" aria-label="${idx + 1}번째 글자 미리보기">
                    ${composed || '?'}
                  </div>
                  <div class="jamo-slots">
                    <button type="button"
                      class="jamo-slot slot-cho ${slot.cho ? 'filled' : ''} ${isActive && this.activeField === 'cho' ? 'is-focused' : ''} ${this.wrongMap[`${idx}-cho`] ? 'is-wrong' : ''}"
                      data-slot-syl="${idx}" data-slot-field="cho" aria-label="${idx + 1}번째 초성">
                      <span class="jamo-slot-label">초성</span>
                      <span class="jamo-slot-val">${slot.cho || '·'}</span>
                    </button>
                    <button type="button"
                      class="jamo-slot slot-jung ${slot.jung ? 'filled' : ''} ${isActive && this.activeField === 'jung' ? 'is-focused' : ''} ${this.wrongMap[`${idx}-jung`] ? 'is-wrong' : ''}"
                      data-slot-syl="${idx}" data-slot-field="jung" aria-label="${idx + 1}번째 중성">
                      <span class="jamo-slot-label">중성</span>
                      <span class="jamo-slot-val">${slot.jung || '·'}</span>
                    </button>
                    <button type="button"
                      class="jamo-slot slot-jong ${slot.jong ? 'filled' : ''} ${isActive && this.activeField === 'jong' ? 'is-focused' : ''} ${this.wrongMap[`${idx}-jong`] ? 'is-wrong' : ''}"
                      data-slot-syl="${idx}" data-slot-field="jong" aria-label="${idx + 1}번째 받침">
                      <span class="jamo-slot-label">받침</span>
                      <span class="jamo-slot-val">${slot.jong || '·'}</span>
                    </button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>

        <div class="feedback-banner ${this.feedback.type}" role="status" aria-live="polite">
          <div>${this.feedback.ko}</div>
          <span class="en-inline">${this.feedback.en}</span>
        </div>

        <div class="tile-section">
          <div>
            <div class="tile-group-label consonant">자음 타일 · Consonants (파랑)</div>
            <div class="tile-grid">
              ${consonants
                .map(
                  (c) => `
                  <button type="button" class="jamo-tile consonant" data-tile-type="consonant" data-jamo="${c}">
                    ${c}
                  </button>`
                )
                .join('')}
            </div>
          </div>

          <div>
            <div class="tile-group-label vowel">모음 타일 · Vowels (주황)</div>
            <div class="tile-grid">
              ${vowels
                .map(
                  (v) => `
                  <button type="button" class="jamo-tile vowel" data-tile-type="vowel" data-jamo="${v}">
                    ${v}
                  </button>`
                )
                .join('')}
            </div>
          </div>
        </div>

        <div class="btn-row" style="margin-top: 16px;">
          <button id="btn-learn-hint" type="button" class="btn btn-secondary btn-sm">💡 힌트 / Hint</button>
          <button id="btn-learn-clear" type="button" class="btn btn-secondary btn-sm">⌫ 지우기</button>
          <button id="btn-learn-check" type="button" class="btn btn-primary">확인 / Check</button>
        </div>
      </div>

      <button id="btn-learn-back" type="button" class="btn btn-secondary btn-sm">← 지도로 돌아가기 / Back to Map</button>
    `;

    // 슬롯 클릭: 포커스 전환 (이미 채워진 슬롯을 다시 누르면 비우기)
    this.containerEl.querySelectorAll('.jamo-slot').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sylIdx = Number(btn.dataset.slotSyl);
        const field = btn.dataset.slotField;
        if (this.activeSylIdx === sylIdx && this.activeField === field) {
          this.slots[sylIdx][field] = '';
        } else {
          this.activeSylIdx = sylIdx;
          this.activeField = field;
        }
        this.wrongMap = {};
        this.render();
      });
    });

    this.containerEl.querySelectorAll('.jamo-tile').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.handleTileTap(btn.dataset.jamo, btn.dataset.tileType);
      });
    });

    this.containerEl
      .querySelector('#btn-learn-hint')
      .addEventListener('click', () => this.handleHint());
    this.containerEl
      .querySelector('#btn-learn-clear')
      .addEventListener('click', () => this.handleClearCurrent());
    this.containerEl
      .querySelector('#btn-learn-check')
      .addEventListener('click', () => this.handleCheck());
    this.containerEl
      .querySelector('#btn-learn-back')
      .addEventListener('click', () => this.onBackToMap());
  }
}
