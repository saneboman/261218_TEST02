import {
  MAP_CONFIG,
  UNLOCK_RULES,
  computeGeoBounds,
  hasValidCoords,
  projectLatLng,
} from './config.js';
import { getTotalStars } from './storage.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, text = '') {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text) node.textContent = text;
  return node;
}

export class GwangjuMapView {
  constructor({ hostEl, stageEl, onSelectItem }) {
    this.hostEl = hostEl;
    this.stageEl = stageEl;
    this.onSelectItem = onSelectItem;

    this.zoom = MAP_CONFIG.defaultZoom;
    this.panX = 0;
    this.panY = 0;
    this.isDragging = false;
    this.lastPointer = null;
    this.pointers = new Map();
    this.lastPinchDist = null;
    this.recentlyUnlockedIds = new Set();

    this.bindInteractions();
  }

  setRecentlyUnlocked(ids = []) {
    this.recentlyUnlockedIds = new Set(ids);
  }

  resetView() {
    this.zoom = MAP_CONFIG.defaultZoom;
    this.panX = 0;
    this.panY = 0;
    this.applyTransform();
  }

  zoomBy(factor) {
    const next = Math.min(
      MAP_CONFIG.maxZoom,
      Math.max(MAP_CONFIG.minZoom, this.zoom * factor)
    );
    this.zoom = Number(next.toFixed(3));
    this.applyTransform();
  }

  applyTransform() {
    if (!this.viewportGroup) return;
    const cx = MAP_CONFIG.viewBoxWidth / 2;
    const cy = MAP_CONFIG.viewBoxHeight / 2;
    // 중심 기준 확대/축소 + 평행이동
    const tx = cx * (1 - this.zoom) + this.panX;
    const ty = cy * (1 - this.zoom) + this.panY;
    this.viewportGroup.setAttribute(
      'transform',
      `translate(${tx.toFixed(1)} ${ty.toFixed(1)}) scale(${this.zoom})`
    );
  }

  bindInteractions() {
    this.hostEl.addEventListener('pointerdown', (e) => {
      // 노드 버튼 클릭을 방해하지 않으면서 드래그/핀치 추적
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) {
        this.isDragging = true;
        this.lastPointer = { x: e.clientX, y: e.clientY };
      } else if (this.pointers.size === 2) {
        this.isDragging = false;
        this.lastPinchDist = this.getPinchDistance();
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.pointers.size === 2) {
        const dist = this.getPinchDistance();
        if (this.lastPinchDist && dist > 10) {
          this.zoomBy(dist / this.lastPinchDist);
        }
        this.lastPinchDist = dist;
        return;
      }

      if (this.isDragging && this.lastPointer) {
        const rect = this.hostEl.getBoundingClientRect();
        const scaleRatioX = MAP_CONFIG.viewBoxWidth / Math.max(rect.width, 1);
        const scaleRatioY = MAP_CONFIG.viewBoxHeight / Math.max(rect.height, 1);
        const dx = (e.clientX - this.lastPointer.x) * scaleRatioX;
        const dy = (e.clientY - this.lastPointer.y) * scaleRatioY;
        this.panX = Math.max(-360, Math.min(360, this.panX + dx));
        this.panY = Math.max(-260, Math.min(260, this.panY + dy));
        this.lastPointer = { x: e.clientX, y: e.clientY };
        this.applyTransform();
      }
    });

    const releasePointer = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.lastPinchDist = null;
      if (this.pointers.size === 0) {
        this.isDragging = false;
        this.lastPointer = null;
      }
    };
    window.addEventListener('pointerup', releasePointer);
    window.addEventListener('pointercancel', releasePointer);

    this.hostEl.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoomBy(e.deltaY < 0 ? 1.12 : 0.89);
      },
      { passive: false }
    );
  }

  getPinchDistance() {
    const pts = [...this.pointers.values()];
    if (pts.length < 2) return null;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  render(data, state) {
    const { stations, places, stationsMeta } = data;
    const allGeoItems = [...stations, ...places.filter(hasValidCoords)];
    const bounds = computeGeoBounds(allGeoItems);

    const svg = el('svg', {
      viewBox: `0 0 ${MAP_CONFIG.viewBoxWidth} ${MAP_CONFIG.viewBoxHeight}`,
      role: 'img',
      'aria-label': '광주 한국어 탐험 단순화 도식 지도',
    });

    // 단색 배경 (불필요한 건물/작은 도로 없음)
    svg.appendChild(
      el('rect', {
        x: 0,
        y: 0,
        width: MAP_CONFIG.viewBoxWidth,
        height: MAP_CONFIG.viewBoxHeight,
        fill: '#edf3f1',
      })
    );

    // 방위표 (N)
    const compass = el('g', { transform: 'translate(38, 42)', opacity: '0.65' });
    compass.appendChild(el('circle', { cx: 0, cy: 0, r: 16, fill: '#ffffff', stroke: '#b8c9c4', 'stroke-width': 1.5 }));
    compass.appendChild(
      el('text', {
        x: 0,
        y: 5,
        'text-anchor': 'middle',
        'font-size': 13,
        'font-weight': 800,
        fill: '#455a56',
      }, 'N')
    );
    svg.appendChild(compass);

    const viewport = el('g', { id: 'map-viewport' });
    this.viewportGroup = viewport;
    svg.appendChild(viewport);

    // 1) 지하철 1호선 굵은 노선 (유·스퀘어와는 연결하지 않음)
    const projectedStations = stations.map((st) => ({
      ...st,
      point: projectLatLng(st.lat, st.lng, bounds),
    }));

    const linePoints = projectedStations
      .map((s) => `${s.point.x},${s.point.y}`)
      .join(' ');

    viewport.appendChild(
      el('polyline', {
        points: linePoints,
        fill: 'none',
        stroke: '#ffffff',
        'stroke-width': 16,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      })
    );

    viewport.appendChild(
      el('polyline', {
        points: linePoints,
        fill: 'none',
        stroke: stationsMeta.lineColor || '#00897b',
        'stroke-width': 10,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      })
    );

    // 지하철 노선 라벨
    const midStation = projectedStations[1];
    if (midStation) {
      viewport.appendChild(
        el(
          'text',
          {
            x: midStation.point.x - 10,
            y: midStation.point.y + 42,
            'text-anchor': 'middle',
            'font-size': 13,
            'font-weight': 800,
            fill: '#00695c',
          },
          '광주 도시철도 1호선 · Line 1'
        )
      );
    }

    // 2) 잠금/해금 장소 중 실제 좌표가 확인된 장소들 (배경 레이어에 먼저 표시)
    const geoPlaces = places.filter(hasValidCoords);
    for (const place of geoPlaces) {
      if (place.id === 'usquare') continue;
      const pt = projectLatLng(place.lat, place.lng, bounds);
      const dx = place.labelOffset?.dx || 0;
      const dy = place.labelOffset?.dy || 0;
      const isUnlocked =
        place.initiallyUnlocked || state.unlockedPlaceIds.includes(place.id);
      const justUnlocked = this.recentlyUnlockedIds.has(place.id);

      const g = this.createFacilityNode({
        x: pt.x + dx,
        y: pt.y + dy,
        place,
        isUnlocked,
        justUnlocked,
      });
      viewport.appendChild(g);
    }

    // 3) 지하철 1호선 주요 역 점 + 큰 한글 라벨
    projectedStations.forEach((st, idx) => {
      const g = el('g', {
        class: 'map-node map-station',
        tabindex: '0',
        role: 'button',
        'aria-label': `${st.officialName} (${st.nameEn}) 열림`,
        'data-station-id': st.id,
      });

      g.appendChild(
        el('circle', {
          class: 'node-halo',
          cx: st.point.x,
          cy: st.point.y,
          r: 24,
          fill: '#00897b',
          opacity: 0.14,
        })
      );

      g.appendChild(
        el('circle', {
          class: 'node-circle',
          cx: st.point.x,
          cy: st.point.y,
          r: 13,
          fill: '#ffffff',
          stroke: '#00897b',
          'stroke-width': 5,
        })
      );

      // 역 라벨 겹침 방지 교차 배치
      const labelAbove = idx % 2 === 0;
      const labelY = labelAbove ? st.point.y - 24 : st.point.y + 34;

      const labelBgW = Math.max(76, st.name.length * 16 + 18);
      g.appendChild(
        el('rect', {
          x: st.point.x - labelBgW / 2,
          y: labelY - 17,
          width: labelBgW,
          height: 24,
          rx: 12,
          fill: '#ffffff',
          stroke: '#b2dfdb',
          'stroke-width': 1.5,
        })
      );

      g.appendChild(
        el(
          'text',
          {
            x: st.point.x,
            y: labelY,
            'text-anchor': 'middle',
            'font-size': 15,
            'font-weight': 800,
            fill: '#004d40',
          },
          st.name
        )
      );

      const activate = () => this.onSelectItem({ kind: 'station', item: st });
      g.addEventListener('click', activate);
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          activate();
        }
      });
      viewport.appendChild(g);
    });

    // 4) 유·스퀘어 (광주종합버스터미널) — 별도 아이콘 (지하철과 선 연결 없음)
    const usquare = places.find((p) => p.id === 'usquare');
    if (usquare && hasValidCoords(usquare)) {
      const pt = projectLatLng(usquare.lat, usquare.lng, bounds);
      const g = el('g', {
        class: 'map-node map-terminal',
        tabindex: '0',
        role: 'button',
        'aria-label': `${usquare.name} (${usquare.nameEn}) 열림`,
        'data-place-id': usquare.id,
      });

      g.appendChild(
        el('circle', {
          class: 'node-halo',
          cx: pt.x,
          cy: pt.y,
          r: 34,
          fill: '#e65100',
          opacity: 0.16,
        })
      );

      g.appendChild(
        el('rect', {
          x: pt.x - 22,
          y: pt.y - 22,
          width: 44,
          height: 44,
          rx: 14,
          fill: '#e65100',
          stroke: '#ffffff',
          'stroke-width': 3.5,
        })
      );

      g.appendChild(
        el(
          'text',
          {
            x: pt.x,
            y: pt.y + 8,
            'text-anchor': 'middle',
            'font-size': 22,
          },
          usquare.icon
        )
      );

      g.appendChild(
        el('rect', {
          x: pt.x - 56,
          y: pt.y + 26,
          width: 112,
          height: 28,
          rx: 14,
          fill: '#e65100',
        })
      );

      g.appendChild(
        el(
          'text',
          {
            x: pt.x,
            y: pt.y + 45,
            'text-anchor': 'middle',
            'font-size': 15,
            'font-weight': 800,
            fill: '#ffffff',
          },
          usquare.name
        )
      );

      const activate = () => this.onSelectItem({ kind: 'place', item: usquare });
      g.addEventListener('click', activate);
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          activate();
        }
      });
      viewport.appendChild(g);
    }

    // 5) 좌표 미확정("TODO: 확인 필요") 잠금 장소 전용 구역 (임의 좌표 생성 금지 준수)
    const tbdPlaces = places.filter((p) => !hasValidCoords(p));
    if (tbdPlaces.length > 0) {
      const trayX = 48;
      const trayY = MAP_CONFIG.viewBoxHeight - 108;
      const trayW = Math.max(250, tbdPlaces.length * 130 + 36);
      const tray = el('g', { id: 'tbd-places-tray' });

      tray.appendChild(
        el('rect', {
          x: trayX,
          y: trayY,
          width: trayW,
          height: 82,
          rx: 16,
          fill: 'rgba(255,255,255,0.82)',
          stroke: '#cfd8dc',
          'stroke-dasharray': '6 4',
          'stroke-width': 1.5,
        })
      );

      tray.appendChild(
        el(
          'text',
          {
            x: trayX + 14,
            y: trayY + 20,
            'font-size': 11,
            'font-weight': 700,
            fill: '#607d8b',
          },
          '곧 열려요 (위치 확정 예정 · Location TBD)'
        )
      );

      tbdPlaces.forEach((place, i) => {
        const isUnlocked = state.unlockedPlaceIds.includes(place.id);
        const justUnlocked = this.recentlyUnlockedIds.has(place.id);
        const node = this.createFacilityNode({
          x: trayX + 74 + i * 124,
          y: trayY + 52,
          place,
          isUnlocked,
          justUnlocked,
          compact: true,
        });
        tray.appendChild(node);
      });

      viewport.appendChild(tray);
    }

    this.hostEl.innerHTML = '';
    this.hostEl.appendChild(svg);
    this.applyTransform();
  }

  createFacilityNode({ x, y, place, isUnlocked, justUnlocked, compact = false }) {
    const g = el('g', {
      class: `map-node ${isUnlocked ? 'is-unlocked-soon' : 'is-locked'} ${
        justUnlocked ? 'is-just-unlocked' : ''
      }`,
      tabindex: '0',
      role: 'button',
      'aria-label': isUnlocked
        ? `${place.name} (${place.nameEn}) 해금됨 · 준비 중`
        : `${place.name} (${place.nameEn}) 잠김 · 곧 열려요`,
      'data-place-id': place.id,
    });

    const fill = isUnlocked ? '#f3e5f5' : '#eceff1';
    const stroke = isUnlocked ? '#8e24aa' : '#90a4ae';
    const badge = isUnlocked ? place.icon : '🔒';

    g.appendChild(
      el('circle', {
        class: 'node-circle',
        cx: x,
        cy: y,
        r: compact ? 15 : 17,
        fill,
        stroke,
        'stroke-width': 2.5,
      })
    );

    g.appendChild(
      el(
        'text',
        {
          x,
          y: y + 6,
          'text-anchor': 'middle',
          'font-size': compact ? 14 : 15,
        },
        badge
      )
    );

    const textY = compact ? y + 26 : y + 31;
    g.appendChild(
      el(
        'text',
        {
          x,
          y: textY,
          'text-anchor': 'middle',
          'font-size': 13,
          'font-weight': 800,
          fill: isUnlocked ? '#6a1b9a' : '#546e7a',
        },
        place.name
      )
    );

    if (!compact) {
      g.appendChild(
        el(
          'text',
          {
            x,
            y: textY + 13,
            'text-anchor': 'middle',
            'font-size': 10,
            'font-weight': 700,
            fill: isUnlocked ? '#8e24aa' : '#78909c',
          },
          isUnlocked ? '열림 · 준비 중' : '곧 열려요'
        )
      );
    }

    const activate = () => this.onSelectItem({ kind: 'place', item: place });
    g.addEventListener('click', activate);
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate();
      }
    });

    return g;
  }
}

export function renderUnlockChip(chipEl, state) {
  const totalStars = getTotalStars(state);
  const nextRule = UNLOCK_RULES.find(
    (r) => !state.unlockedPlaceIds.includes(r.placeId)
  );
  if (!nextRule) {
    chipEl.textContent = '🎉 모든 잠금 장소 해금 완료! · All places unlocked!';
    return;
  }
  const remain = Math.max(0, nextRule.requiredStars - totalStars);
  if (remain === 0) {
    chipEl.textContent = `🔓 미션 1개 완료 시 "${nextRule.labelKo}" 해금!`;
  } else {
    chipEl.textContent = `🔒 다음 해금: ${nextRule.labelKo} (⭐ ${totalStars}/${nextRule.requiredStars})`;
  }
}
