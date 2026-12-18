import { UNLOCK_RULES } from './config.js';
import { loadAllData } from './dataLoader.js';
import { DialogueMode } from './dialogueMode.js';
import { LearningMode } from './learningMode.js';
import { GwangjuMapView, renderUnlockChip } from './mapView.js';
import { PronunciationPopup } from './pronunciationPopup.js';
import { isSpeechSupported, playTone, stopSpeech } from './speech.js';
import {
  evaluateUnlocks,
  getCompletedMissionCount,
  getLearnedWordCount,
  getTotalStars,
  loadProgress,
  resetProgress,
  saveProgress,
} from './storage.js';

class GwangjuKoreanApp {
  constructor() {
    this.data = null;
    this.state = loadProgress();
    this.activeView = 'map';
    this.pendingZone = null;
    this.pendingScenarioId = null;
    this.selectedSheetScenarioId = null;

    this.els = {
      viewMap: document.getElementById('view-map'),
      viewLearning: document.getElementById('view-learning'),
      viewDialogue: document.getElementById('view-dialogue'),
      viewResult: document.getElementById('view-result'),
      statStars: document.getElementById('stat-stars'),
      statMissions: document.getElementById('stat-missions'),
      statWords: document.getElementById('stat-words'),
      speechWarning: document.getElementById('speech-warning'),
      nextUnlockChip: document.getElementById('next-unlock-chip'),
      mapSvgHost: document.getElementById('map-svg-host'),
      mapStage: document.getElementById('map-stage'),
      placeCard: document.getElementById('place-card'),
      placeCardBackdrop: document.getElementById('place-card-backdrop'),
      placeCardContent: document.getElementById('place-card-content'),
      learningContainer: document.getElementById('learning-container'),
      dialogueContainer: document.getElementById('dialogue-container'),
      resultContainer: document.getElementById('result-container'),
      pronModal: document.getElementById('pronunciation-modal'),
      pronModalBody: document.getElementById('pronunciation-modal-body'),
      unlockModal: document.getElementById('unlock-modal'),
      unlockModalBody: document.getElementById('unlock-modal-body'),
      resetModal: document.getElementById('reset-modal'),
    };
  }

  async init() {
    if (!isSpeechSupported()) {
      this.els.speechWarning.classList.remove('hidden');
    }

    try {
      this.data = await loadAllData();
    } catch (err) {
      this.els.mapSvgHost.innerHTML = `
        <div style="padding:24px;text-align:center;">
          <h3>데이터를 불러오지 못했어요</h3>
          <p>${err.message}</p>
          <p style="font-size:0.85rem;color:#52635f;">로컬 웹 서버(HTTP)에서 열어 주세요.</p>
        </div>
      `;
      return;
    }

    this.pronunciationPopup = new PronunciationPopup({
      overlayEl: this.els.pronModal,
      bodyEl: this.els.pronModalBody,
      phonetics: this.data.phonetics,
    });

    this.mapView = new GwangjuMapView({
      hostEl: this.els.mapSvgHost,
      stageEl: this.els.mapStage,
      onSelectItem: (sel) => this.openPlaceSheet(sel),
    });

    this.learningMode = new LearningMode({
      containerEl: this.els.learningContainer,
      pronunciationPopup: this.pronunciationPopup,
      onComplete: (learnedIds) => this.handleLearningComplete(learnedIds),
      onBackToMap: () => this.showView('map'),
    });

    this.dialogueMode = new DialogueMode({
      containerEl: this.els.dialogueContainer,
      onComplete: (result) => this.handleDialogueComplete(result),
      onBackToMap: () => this.showView('map'),
    });

    this.bindGlobalControls();
    this.refreshHomeUI();
  }

  bindGlobalControls() {
    document.getElementById('btn-home').addEventListener('click', () => {
      stopSpeech();
      this.closePlaceSheet();
      this.showView('map');
    });

    document.getElementById('btn-zoom-in').addEventListener('click', () => {
      this.mapView.zoomBy(1.22);
    });
    document.getElementById('btn-zoom-out').addEventListener('click', () => {
      this.mapView.zoomBy(0.82);
    });
    document.getElementById('btn-zoom-reset').addEventListener('click', () => {
      this.mapView.resetView();
    });

    document
      .getElementById('btn-close-card')
      .addEventListener('click', () => this.closePlaceSheet());
    this.els.placeCardBackdrop.addEventListener('click', () =>
      this.closePlaceSheet()
    );

    // 초기화 모달
    document.getElementById('btn-reset').addEventListener('click', () => {
      this.els.resetModal.classList.remove('hidden');
    });
    document
      .getElementById('btn-cancel-reset')
      .addEventListener('click', () => {
        this.els.resetModal.classList.add('hidden');
      });
    document
      .getElementById('btn-confirm-reset')
      .addEventListener('click', () => {
        stopSpeech();
        this.state = resetProgress();
        this.mapView.setRecentlyUnlocked([]);
        this.els.resetModal.classList.add('hidden');
        this.closePlaceSheet();
        this.showView('map');
        this.refreshHomeUI();
      });
  }

  showView(name) {
    this.activeView = name;
    this.els.viewMap.classList.toggle('hidden', name !== 'map');
    this.els.viewLearning.classList.toggle('hidden', name !== 'learning');
    this.els.viewDialogue.classList.toggle('hidden', name !== 'dialogue');
    this.els.viewResult.classList.toggle('hidden', name !== 'result');

    if (name === 'map') {
      this.refreshHomeUI();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  refreshHomeUI() {
    this.els.statStars.textContent = String(getTotalStars(this.state));
    this.els.statMissions.textContent = String(
      getCompletedMissionCount(this.state)
    );
    this.els.statWords.textContent = String(getLearnedWordCount(this.state));
    renderUnlockChip(this.els.nextUnlockChip, this.state);
    this.mapView.render(this.data, this.state);
  }

  openPlaceSheet({ kind, item }) {
    if (kind === 'station') {
      this.renderOpenZoneSheet({
        zoneId: 'subway',
        icon: '🚇',
        isTerminal: false,
        title: `${item.officialName} (${item.stationCode})`,
        subtitle: `${item.nameEn} · 광주 도시철도 1호선`,
        descKo: item.descriptionKo,
        descEn: item.descriptionEn,
        recommendedScenarioId: item.recommendedScenarioId,
        metaSource: `${item.source} (${item.asOf})`,
      });
      return;
    }

    // place
    if (item.id === 'usquare') {
      this.renderOpenZoneSheet({
        zoneId: 'usquare',
        icon: item.icon,
        isTerminal: true,
        title: `${item.name} (${item.subtitle})`,
        subtitle: item.nameEn,
        descKo: item.descriptionKo,
        descEn: item.descriptionEn,
        recommendedScenarioId: 'usquare-01',
        metaSource: `${item.source} (${item.asOf})`,
      });
      return;
    }

    // 잠금 장소 또는 해금되었지만 콘텐츠 준비 중인 장소
    const isUnlocked = this.state.unlockedPlaceIds.includes(item.id);
    const rule = UNLOCK_RULES.find((r) => r.placeId === item.id);
    const totalStars = getTotalStars(this.state);

    if (isUnlocked) {
      this.els.placeCardContent.innerHTML = `
        <div class="place-sheet-head">
          <div class="place-sheet-icon is-unlocked-soon">${item.icon}</div>
          <div>
            <h2 class="place-sheet-title">${item.name}</h2>
            <p class="place-sheet-sub">${item.nameEn} · 해금 완료!</p>
          </div>
        </div>
        <p class="place-sheet-desc">
          🎉 축하해요! <strong>${item.name}</strong>이(가) 열렸어요.<br />
          ${item.descriptionKo}
        </p>
        <p class="place-sheet-desc-en">${item.descriptionEn}</p>
        <div class="feedback-banner hint" style="margin-bottom:14px;">
          🛠️ 이 장소의 대화 미션은 현재 준비 중이에요!
          <span class="en-inline">Unlocked! Interactive missions for this place are coming soon.</span>
        </div>
        <button id="btn-sheet-ok" type="button" class="btn btn-secondary btn-full">지도로 돌아가기 / Back to Map</button>
      `;
    } else {
      const needStars = rule ? rule.requiredStars : '?';
      this.els.placeCardContent.innerHTML = `
        <div class="place-sheet-head">
          <div class="place-sheet-icon is-locked">🔒</div>
          <div>
            <h2 class="place-sheet-title">${item.name}</h2>
            <p class="place-sheet-sub">${item.nameEn} · 곧 열려요 / Coming soon</p>
          </div>
        </div>
        <p class="place-sheet-desc">${item.descriptionKo}</p>
        <p class="place-sheet-desc-en">${item.descriptionEn}</p>
        <div class="feedback-banner info" style="margin-bottom:14px;">
          ⭐ 열린 구역에서 별 <strong>${needStars}개</strong>를 모으면 열려요! (현재 ⭐ ${totalStars}/${needStars})
          <span class="en-inline">Earn ${needStars} stars in open zones to unlock this place.</span>
        </div>
        <button id="btn-sheet-ok" type="button" class="btn btn-secondary btn-full">닫기 / Close</button>
      `;
    }

    this.els.placeCardContent
      .querySelector('#btn-sheet-ok')
      .addEventListener('click', () => this.closePlaceSheet());

    this.els.placeCardBackdrop.classList.remove('hidden');
    this.els.placeCard.classList.remove('hidden');
  }

  renderOpenZoneSheet({
    zoneId,
    icon,
    isTerminal,
    title,
    subtitle,
    descKo,
    descEn,
    recommendedScenarioId,
    metaSource,
  }) {
    const zoneScenarios = this.data.scenarios.filter(
      (s) => s.zoneId === zoneId
    );
    const hasPassedLearning =
      this.state.completedLearningZones.includes(zoneId);
    this.selectedSheetScenarioId =
      recommendedScenarioId || zoneScenarios[0]?.id;

    const renderOptions = () =>
      zoneScenarios
        .map((sc) => {
          const stars = this.state.completedScenarios[sc.id] || 0;
          const starStr =
            stars > 0
              ? '★'.repeat(stars) + '☆'.repeat(3 - stars)
              : '미완료';
          const isSelected = sc.id === this.selectedSheetScenarioId;
          return `
            <button type="button" class="scenario-option ${isSelected ? 'is-selected' : ''}" data-sc-id="${sc.id}">
              <span>
                <span class="scenario-option-title">${sc.title}</span>
                <span class="scenario-option-en">${sc.titleEn}</span>
              </span>
              <span class="scenario-stars">${starStr}</span>
            </button>
          `;
        })
        .join('');

    this.els.placeCardContent.innerHTML = `
      <div class="place-sheet-head">
        <div class="place-sheet-icon ${isTerminal ? 'is-terminal' : ''}">${icon}</div>
        <div>
          <h2 class="place-sheet-title">${title}</h2>
          <p class="place-sheet-sub">${subtitle}</p>
        </div>
      </div>

      <p class="place-sheet-desc">${descKo}</p>
      <p class="place-sheet-desc-en">${descEn}</p>

      <div class="zone-status-badge ${hasPassedLearning ? 'ready' : 'needed'}">
        ${
          hasPassedLearning
            ? '✅ 핵심 단어 학습 통과 · Core words completed'
            : '🔤 입장 전 핵심 단어 자모 조립 필요 · Word assembly required first'
        }
      </div>

      <div class="scenario-picker">
        <span class="scenario-picker-label">대화 미션 선택 · Choose a scenario</span>
        <div id="sheet-scenario-list" style="display:flex;flex-direction:column;gap:8px;">
          ${renderOptions()}
        </div>
      </div>

      <div class="btn-row">
        ${
          hasPassedLearning
            ? `<button id="btn-enter-learning-again" type="button" class="btn btn-secondary btn-sm">🔤 단어 다시 연습</button>
               <button id="btn-enter-zone" type="button" class="btn ${isTerminal ? 'btn-terminal' : 'btn-primary'}">들어가기 ▶ / Enter</button>`
            : `<button id="btn-enter-zone" type="button" class="btn ${isTerminal ? 'btn-terminal' : 'btn-primary'} btn-full">들어가기 (단어 학습 시작) ▶ / Enter</button>`
        }
      </div>

      <div class="meta-note">출처: ${metaSource}</div>
    `;

    const bindPicker = () => {
      this.els.placeCardContent
        .querySelectorAll('[data-sc-id]')
        .forEach((btn) => {
          btn.addEventListener('click', () => {
            this.selectedSheetScenarioId = btn.dataset.scId;
            this.els.placeCardContent.querySelector(
              '#sheet-scenario-list'
            ).innerHTML = renderOptions();
            bindPicker();
          });
        });
    };
    bindPicker();

    const enterBtn = this.els.placeCardContent.querySelector('#btn-enter-zone');
    enterBtn.addEventListener('click', () => {
      this.closePlaceSheet();
      this.enterZone(zoneId, this.selectedSheetScenarioId, !hasPassedLearning);
    });

    const practiceAgainBtn = this.els.placeCardContent.querySelector(
      '#btn-enter-learning-again'
    );
    if (practiceAgainBtn) {
      practiceAgainBtn.addEventListener('click', () => {
        this.closePlaceSheet();
        this.enterZone(zoneId, this.selectedSheetScenarioId, true);
      });
    }

    this.els.placeCardBackdrop.classList.remove('hidden');
    this.els.placeCard.classList.remove('hidden');
  }

  closePlaceSheet() {
    this.els.placeCard.classList.add('hidden');
    this.els.placeCardBackdrop.classList.add('hidden');
  }

  enterZone(zoneId, scenarioId, requireLearning) {
    this.pendingZone = zoneId;
    this.pendingScenarioId = scenarioId;

    if (requireLearning) {
      const zoneWords = this.data.wordsByZone[zoneId] || [];
      const zoneName = zoneId === 'usquare' ? '유·스퀘어' : '지하철 1호선';
      this.showView('learning');
      this.learningMode.start({ zoneName, words: zoneWords });
    } else {
      this.startDialogueById(scenarioId);
    }
  }

  handleLearningComplete(learnedIds) {
    if (
      this.pendingZone &&
      !this.state.completedLearningZones.includes(this.pendingZone)
    ) {
      this.state.completedLearningZones.push(this.pendingZone);
    }
    for (const id of learnedIds) {
      if (!this.state.learnedWordIds.includes(id)) {
        this.state.learnedWordIds.push(id);
      }
    }
    saveProgress(this.state);
    this.els.statWords.textContent = String(getLearnedWordCount(this.state));

    this.startDialogueById(this.pendingScenarioId);
  }

  startDialogueById(scenarioId) {
    const scenario = this.data.scenarios.find((s) => s.id === scenarioId);
    if (!scenario) {
      this.showView('map');
      return;
    }
    this.showView('dialogue');
    this.dialogueMode.start(scenario);
  }

  handleDialogueComplete({ scenario, stars, cleanTurns, totalTurns }) {
    const prevStars = this.state.completedScenarios[scenario.id] || 0;
    this.state.completedScenarios[scenario.id] = Math.max(prevStars, stars);

    // 시나리오 복습 단어들도 배운 단어 수에 반영
    const allWordMap = this.getAllWordsMap();
    (scenario.reviewWordIds || []).forEach((wId) => {
      if (allWordMap.has(wId) && !this.state.learnedWordIds.includes(wId)) {
        this.state.learnedWordIds.push(wId);
      }
    });

    saveProgress(this.state);

    // 해금 조건 판정
    const newlyUnlocked = evaluateUnlocks(this.state, this.data.scenarios);
    if (newlyUnlocked.length > 0) {
      this.mapView.setRecentlyUnlocked(newlyUnlocked);
    }

    this.renderResultView({
      scenario,
      stars,
      cleanTurns,
      totalTurns,
      newlyUnlocked,
    });
    this.showView('result');

    // 헤더 수치 즉시 갱신
    this.els.statStars.textContent = String(getTotalStars(this.state));
    this.els.statMissions.textContent = String(
      getCompletedMissionCount(this.state)
    );
    this.els.statWords.textContent = String(getLearnedWordCount(this.state));

    if (newlyUnlocked.length > 0) {
      this.showUnlockModal(newlyUnlocked);
    }
  }

  getAllWordsMap() {
    const map = new Map();
    Object.values(this.data.wordsByZone).forEach((arr) =>
      arr.forEach((w) => map.set(w.id, w))
    );
    Object.values(this.data.reviewExtrasByZone).forEach((arr) =>
      arr.forEach((w) => map.set(w.id, w))
    );
    return map;
  }

  renderResultView({ scenario, stars, cleanTurns, totalTurns, newlyUnlocked }) {
    const allWordMap = this.getAllWordsMap();
    const reviewWords = (scenario.reviewWordIds || [])
      .map((id) => allWordMap.get(id))
      .filter(Boolean);

    const starHtml = '⭐'.repeat(stars) + '☆'.repeat(3 - stars);
    const cheerKo =
      stars === 3
        ? '완벽해요! 현지인처럼 자연스럽게 대화했어요!'
        : stars === 2
          ? '참 잘했어요! 조금만 더 연습하면 별 3개예요!'
          : '끝까지 해냈어요! 단어를 복습하고 다시 도전해 봐요!';
    const cheerEn =
      stars === 3
        ? 'Perfect! You handled every turn on the first try!'
        : stars === 2
          ? 'Great job! Just a little more practice for 3 stars.'
          : 'Mission complete! Review the words below and try again.';

    const unlockNotice =
      newlyUnlocked.length > 0
        ? `<div class="feedback-banner success" style="margin-top:12px;">
             🔓 새 장소가 열렸어요: <strong>${newlyUnlocked
               .map((id) => this.data.places.find((p) => p.id === id)?.name || id)
               .join(', ')}</strong>!
           </div>`
        : '';

    this.els.resultContainer.innerHTML = `
      <div class="card result-hero">
        <span class="step-badge dialogue">🎉 미션 완료 · Mission Complete</span>
        <h2 style="margin:10px 0 4px;">${scenario.title}</h2>
        <div class="stars-display" aria-label="별 ${stars}개">${starHtml}</div>
        <p style="margin:4px 0;font-weight:800;">${cheerKo}</p>
        <p class="sub-en" style="margin:0 0 8px;">${cheerEn}</p>
        <div class="meta-note">한 번에 맞힌 대화: ${cleanTurns} / ${totalTurns}턴</div>
        ${unlockNotice}
      </div>

      <div class="card">
        <h3 style="margin:0 0 4px;">📚 새 단어 복습 · New Word Review</h3>
        <p class="sub-en" style="margin:0 0 10px;">카드를 누르면 입모양과 3회 반복 발음을 다시 들을 수 있어요. Tap a card to hear pronunciation.</p>
        <div class="review-grid">
          ${reviewWords
            .map(
              (w) => `
              <button type="button" class="review-word-card" data-review-word="${w.id}">
                <span style="font-size:1.6rem;">${w.emoji || '📘'}</span>
                <span class="review-word-ko">${w.word}</span>
                <span class="review-word-pron">[${w.actualPronunciation || w.word}]</span>
                <span class="review-word-en">${w.meaningEn}</span>
              </button>`
            )
            .join('')}
        </div>
      </div>

      <div class="btn-row">
        <button id="btn-retry-scenario" type="button" class="btn btn-secondary">🔁 다시 대화하기</button>
        <button id="btn-result-map" type="button" class="btn btn-primary">🗺️ 지도로 돌아가기 / Map</button>
      </div>
    `;

    this.els.resultContainer
      .querySelectorAll('[data-review-word]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const w = allWordMap.get(btn.dataset.reviewWord);
          if (w) {
            this.pronunciationPopup.open(w, { buttonLabel: '닫기 / Close' });
          }
        });
      });

    this.els.resultContainer
      .querySelector('#btn-retry-scenario')
      .addEventListener('click', () => this.startDialogueById(scenario.id));

    this.els.resultContainer
      .querySelector('#btn-result-map')
      .addEventListener('click', () => this.showView('map'));
  }

  showUnlockModal(unlockedIds) {
    playTone('unlock');
    const unlockedPlaces = unlockedIds
      .map((id) => this.data.places.find((p) => p.id === id))
      .filter(Boolean);

    this.els.unlockModalBody.innerHTML = `
      <div class="unlock-anim" aria-hidden="true">🔓✨</div>
      <h2 id="unlock-modal-title" style="margin:6px 0;">새 장소가 열렸어요!</h2>
      <p class="sub-en" style="margin:0 0 12px;">New place unlocked on the Gwangju map!</p>
      <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap;margin:12px 0;">
        ${unlockedPlaces
          .map(
            (p) => `
            <div style="padding:10px 16px;border-radius:14px;background:var(--unlock-bg);color:var(--unlock);font-weight:800;">
              ${p.icon} ${p.name} (${p.nameEn})
            </div>`
          )
          .join('')}
      </div>
      <p class="meta-note">이번 버전에서는 해금된 장소가 "준비 중" 카드로 연결됩니다.</p>
      <button id="btn-close-unlock" type="button" class="btn btn-primary btn-full" style="margin-top:14px;">
        확인! / Awesome!
      </button>
    `;

    this.els.unlockModal.classList.remove('hidden');
    this.els.unlockModalBody
      .querySelector('#btn-close-unlock')
      .addEventListener('click', () => {
        this.els.unlockModal.classList.add('hidden');
      });
  }
}

const app = new GwangjuKoreanApp();
app.init();
