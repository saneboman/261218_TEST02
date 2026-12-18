import { normalizeKoreanAnswer } from './hangul.js';
import { playTone, speakText, stopSpeech } from './speech.js';

export function calculateDialogueStars(cleanTurns, totalTurns) {
  if (totalTurns <= 0) return 1;
  if (cleanTurns >= totalTurns) return 3;
  if (cleanTurns / totalTurns >= 0.6) return 2;
  return 1;
}

export class DialogueMode {
  constructor({ containerEl, onComplete, onBackToMap }) {
    this.containerEl = containerEl;
    this.onComplete = onComplete;
    this.onBackToMap = onBackToMap;

    this.scenario = null;
    this.stage = 'brief'; // 'brief' | 'chat' | 'closing'
    this.turnIndex = 0;
    this.messages = []; // { id, sender: 'npc'|'user', text, en?, showEn? }
    this.attemptsOnTurn = 0;
    this.cleanTurns = 0;
    this.feedback = null; // { type, ko, en }
    this.wrongChoiceIdx = null;
    this.awaitingNext = false;
    this.nextMsgId = 1;
  }

  start(scenario) {
    stopSpeech();
    this.scenario = scenario;
    this.stage = 'brief';
    this.turnIndex = 0;
    this.messages = [];
    this.attemptsOnTurn = 0;
    this.cleanTurns = 0;
    this.feedback = null;
    this.wrongChoiceIdx = null;
    this.awaitingNext = false;
    this.render();
  }

  beginConversation() {
    this.stage = 'chat';
    this.turnIndex = 0;
    this.pushNpcTurn(0);
  }

  pushNpcTurn(idx) {
    const turn = this.scenario.turns[idx];
    if (!turn) {
      this.finishWithClosing();
      return;
    }
    this.attemptsOnTurn = 0;
    this.feedback = null;
    this.wrongChoiceIdx = null;
    this.awaitingNext = false;

    this.messages.push({
      id: this.nextMsgId++,
      sender: 'npc',
      text: turn.npc,
      en: turn.npcEn || '',
      showEn: false,
    });
    this.render();
    this.scrollChatToBottom();
    speakText(turn.npc);
  }

  finishWithClosing() {
    this.stage = 'closing';
    this.feedback = null;
    if (this.scenario.closingNpc) {
      this.messages.push({
        id: this.nextMsgId++,
        sender: 'npc',
        text: this.scenario.closingNpc,
        en: this.scenario.closingNpcEn || '',
        showEn: false,
      });
      speakText(this.scenario.closingNpc);
    }
    this.render();
    this.scrollChatToBottom();
  }

  handleChoice(optionIdx) {
    if (this.awaitingNext) return;
    const turn = this.scenario.turns[this.turnIndex];
    const chosenText = turn.options[optionIdx];

    if (optionIdx === turn.answerIndex) {
      playTone('success');
      if (this.attemptsOnTurn === 0) {
        this.cleanTurns += 1;
      }
      this.messages.push({
        id: this.nextMsgId++,
        sender: 'user',
        text: chosenText,
      });
      this.feedback = {
        type: 'success',
        ko: '👏 아주 자연스러운 대답이에요!',
        en: 'Great, natural response!',
      };
      this.turnIndex += 1;
      this.render();
      this.scrollChatToBottom();
      window.setTimeout(() => this.pushNpcTurn(this.turnIndex), 520);
      return;
    }

    // 오답 처리
    playTone('error');
    this.attemptsOnTurn += 1;
    this.wrongChoiceIdx = optionIdx;

    if (this.attemptsOnTurn === 1) {
      const correctOption = turn.options[turn.answerIndex];
      const firstWord = correctOption.split(' ')[0];
      this.feedback = {
        type: 'hint',
        ko: `💡 1차 힌트: '${firstWord}'(으)로 시작하는 표현을 골라 보세요! (${turn.grammarTag})`,
        en: `Hint: Try the expression starting with '${firstWord}'.`,
      };
      this.render();
      return;
    }

    // 2회 틀리면 정답 보여주고 다음 턴으로 진행 가능하게
    const answerText = turn.options[turn.answerIndex];
    this.messages.push({
      id: this.nextMsgId++,
      sender: 'user',
      text: `${answerText} (정답 확인)`,
    });
    this.awaitingNext = true;
    this.feedback = {
      type: 'error',
      ko: `정답은 "${answerText}"예요. 다음 대화로 넘어가 볼까요?`,
      en: `The answer is "${answerText}". Let’s continue to the next turn.`,
    };
    this.render();
    this.scrollChatToBottom();
  }

  handleTextSubmit(rawInput) {
    if (this.awaitingNext) return;
    const turn = this.scenario.turns[this.turnIndex];
    const trimmed = rawInput.trim();
    if (!trimmed) {
      this.feedback = {
        type: 'hint',
        ko: '한국어로 짧게 입력해 보세요!',
        en: 'Please type a short Korean response.',
      };
      this.render();
      return;
    }

    const normalizedInput = normalizeKoreanAnswer(trimmed);
    const normalizedAccepted = turn.acceptedAnswers.map(normalizeKoreanAnswer);
    const isCorrect = normalizedAccepted.includes(normalizedInput);

    if (isCorrect) {
      playTone('success');
      if (this.attemptsOnTurn === 0) {
        this.cleanTurns += 1;
      }
      this.messages.push({
        id: this.nextMsgId++,
        sender: 'user',
        text: trimmed,
      });
      this.feedback = {
        type: 'success',
        ko: '🎉 정확하게 말했어요!',
        en: 'Spot on!',
      };
      this.turnIndex += 1;
      this.render();
      this.scrollChatToBottom();
      window.setTimeout(() => this.pushNpcTurn(this.turnIndex), 520);
      return;
    }

    // 오답
    playTone('error');
    this.attemptsOnTurn += 1;

    if (this.attemptsOnTurn === 1) {
      // 1차 오답: 모범 답안 바로 보여주지 않고 첫 단어 힌트만 제공
      this.feedback = {
        type: 'hint',
        ko: `💡 1차 힌트: '${turn.hint}'(으)로 시작해서 말해 보세요!`,
        en: `Hint: Start your sentence with '${turn.hint}'.`,
      };
      this.render();
      return;
    }

    // 2차 오답: 모범 답안 표시 후 다음 턴 진행
    const modelAnswer = turn.acceptedAnswers[0];
    this.messages.push({
      id: this.nextMsgId++,
      sender: 'user',
      text: `${modelAnswer} (모범 답안)`,
    });
    this.awaitingNext = true;
    this.feedback = {
      type: 'error',
      ko: `모범 답안은 "${modelAnswer}"예요! 아래 버튼을 눌러 계속하세요.`,
      en: `Model answer: "${modelAnswer}". Tap Next to continue.`,
    };
    this.render();
    this.scrollChatToBottom();
  }

  proceedAfterReveal() {
    this.turnIndex += 1;
    this.pushNpcTurn(this.turnIndex);
  }

  toggleTranslation(msgId) {
    const msg = this.messages.find((m) => m.id === msgId);
    if (!msg) return;
    msg.showEn = !msg.showEn;
    this.render();
  }

  scrollChatToBottom() {
    const log = this.containerEl.querySelector('#dialogue-chat-log');
    if (log) {
      log.scrollTop = log.scrollHeight;
    }
  }

  render() {
    const sc = this.scenario;
    if (!sc) return;

    if (this.stage === 'brief') {
      this.containerEl.innerHTML = `
        <div class="card mission-brief">
          <div class="npc-avatar-wrap" aria-hidden="true">${sc.npc.emoji}</div>
          <span class="step-badge dialogue">💬 NPC 대화 미션 · Dialogue Mission</span>
          <h2 style="margin: 12px 0 4px;">${sc.title}</h2>
          <p class="sub-en" style="margin: 0 0 14px;">${sc.titleEn}</p>

          <div class="feedback-banner info" style="text-align:left; margin-bottom: 12px;">
            <strong>🎯 미션:</strong> ${sc.missionKo}
            <span class="en-inline">Mission: ${sc.missionEn}</span>
          </div>

          <div style="font-size:0.84rem; color: var(--text-muted);">대화 상대: <strong>${sc.npc.name}</strong> (${sc.npc.nameEn})</div>
          <div class="grammar-chips">
            ${sc.keyGrammar.map((g) => `<span class="grammar-chip">${g}</span>`).join('')}
          </div>

          <button id="btn-start-dialogue" type="button" class="btn btn-primary btn-full">
            대화 시작하기 ▶ / Start Dialogue
          </button>
        </div>
        <button id="btn-dialogue-back" type="button" class="btn btn-secondary btn-sm">← 지도로 돌아가기 / Back to Map</button>
      `;

      this.containerEl
        .querySelector('#btn-start-dialogue')
        .addEventListener('click', () => this.beginConversation());
      this.containerEl
        .querySelector('#btn-dialogue-back')
        .addEventListener('click', () => {
          stopSpeech();
          this.onBackToMap();
        });
      return;
    }

    const totalTurns = sc.turns.length;
    const shownTurn = Math.min(this.turnIndex + 1, totalTurns);
    const progressPct =
      this.stage === 'closing'
        ? 100
        : Math.round((this.turnIndex / totalTurns) * 100);
    const currentTurn = sc.turns[this.turnIndex];

    const chatHtml = this.messages
      .map((msg) => {
        if (msg.sender === 'npc') {
          return `
            <div class="chat-row npc">
              <div class="chat-avatar" aria-hidden="true">${sc.npc.emoji}</div>
              <div class="chat-bubble npc">
                <div class="npc-name">${sc.npc.name}</div>
                <div>${msg.text}</div>
                ${
                  msg.showEn && msg.en
                    ? `<div class="npc-translation">${msg.en}</div>`
                    : ''
                }
                <div class="npc-tools">
                  <button type="button" class="mini-tool-btn" data-speak-id="${msg.id}">🔊 듣기</button>
                  <button type="button" class="mini-tool-btn" data-toggle-en="${msg.id}">
                    ${msg.showEn ? '번역 숨기기' : 'EN 번역'}
                  </button>
                </div>
              </div>
            </div>
          `;
        }
        return `
          <div class="chat-row user">
            <div class="chat-bubble user">${msg.text}</div>
          </div>
        `;
      })
      .join('');

    let inputAreaHtml = '';
    if (this.stage === 'closing') {
      inputAreaHtml = `
        <button id="btn-finish-dialogue" type="button" class="btn btn-primary btn-full">
          결과 확인하기 ⭐ / See Result
        </button>
      `;
    } else if (this.awaitingNext) {
      inputAreaHtml = `
        <button id="btn-next-turn" type="button" class="btn btn-primary btn-full">
          다음 대화로 ▶ / Next Turn
        </button>
      `;
    } else if (currentTurn?.type === 'choice') {
      inputAreaHtml = `
        <div class="turn-tag-row">
          <span>알맞은 대답을 고르세요 · Choose the best reply</span>
          <span class="grammar-chip">${currentTurn.grammarTag}</span>
        </div>
        <div class="choice-list">
          ${currentTurn.options
            .map(
              (opt, idx) => `
              <button type="button"
                class="choice-btn ${this.wrongChoiceIdx === idx ? 'is-wrong' : ''}"
                data-choice-idx="${idx}">
                ${idx + 1}. ${opt}
              </button>`
            )
            .join('')}
        </div>
      `;
    } else if (currentTurn?.type === 'input') {
      inputAreaHtml = `
        <div class="turn-tag-row">
          <span>한국어로 직접 입력해 보세요 · Type in Korean</span>
          <span class="grammar-chip">${currentTurn.grammarTag}</span>
        </div>
        <form id="dialogue-input-form" class="text-answer-form">
          <input
            id="dialogue-text-input"
            class="text-answer-input"
            type="text"
            autocomplete="off"
            placeholder="${currentTurn.placeholder || '한국어로 입력해 보세요'}"
            aria-label="한국어 답변 입력"
          />
          <button type="submit" class="btn btn-primary">보내기</button>
        </form>
      `;
    }

    const feedbackHtml = this.feedback
      ? `<div class="feedback-banner ${this.feedback.type}" role="status" aria-live="polite">
           <div>${this.feedback.ko}</div>
           <span class="en-inline">${this.feedback.en}</span>
         </div>`
      : '';

    this.containerEl.innerHTML = `
      <div class="card">
        <div class="step-header">
          <span class="step-badge dialogue">💬 ${sc.title}</span>
          <strong>${this.stage === 'closing' ? '완료!' : `${shownTurn} / ${totalTurns}`}</strong>
        </div>
        <div class="progress-track" aria-hidden="true">
          <div class="progress-fill" style="width: ${progressPct}%"></div>
        </div>

        <div id="dialogue-chat-log" class="chat-log" style="margin-top:12px;">
          ${chatHtml}
        </div>

        ${feedbackHtml}

        <div class="dialogue-input-area">
          ${inputAreaHtml}
        </div>
      </div>

      <button id="btn-dialogue-back" type="button" class="btn btn-secondary btn-sm">← 지도로 돌아가기 / Back to Map</button>
    `;

    // 이벤트 연결
    this.containerEl.querySelectorAll('[data-speak-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.speakId);
        const msg = this.messages.find((m) => m.id === id);
        if (msg) speakText(msg.text);
      });
    });

    this.containerEl.querySelectorAll('[data-toggle-en]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.toggleTranslation(Number(btn.dataset.toggleEn));
      });
    });

    this.containerEl.querySelectorAll('[data-choice-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.handleChoice(Number(btn.dataset.choiceIdx));
      });
    });

    const inputForm = this.containerEl.querySelector('#dialogue-input-form');
    if (inputForm) {
      const inputEl = this.containerEl.querySelector('#dialogue-text-input');
      inputForm.addEventListener('submit', (e) => {
        e.preventDefault();
        this.handleTextSubmit(inputEl.value);
      });
      inputEl?.focus();
    }

    const nextTurnBtn = this.containerEl.querySelector('#btn-next-turn');
    if (nextTurnBtn) {
      nextTurnBtn.addEventListener('click', () => this.proceedAfterReveal());
    }

    const finishBtn = this.containerEl.querySelector('#btn-finish-dialogue');
    if (finishBtn) {
      finishBtn.addEventListener('click', () => {
        const stars = calculateDialogueStars(this.cleanTurns, totalTurns);
        this.onComplete({
          scenario: sc,
          stars,
          cleanTurns: this.cleanTurns,
          totalTurns,
        });
      });
    }

    this.containerEl
      .querySelector('#btn-dialogue-back')
      .addEventListener('click', () => {
        stopSpeech();
        this.onBackToMap();
      });
  }
}
