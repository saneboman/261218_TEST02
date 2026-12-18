/**
 * 게임 전역 설정 및 해금 규칙 상수
 * 해금 조건(별 개수 등)은 이 파일 한 곳에서 쉽게 조정할 수 있습니다.
 */

export const STORAGE_KEY = 'gwangju_korean_quest_v1';

export const MAP_CONFIG = {
  viewBoxWidth: 900,
  viewBoxHeight: 560,
  paddingLeft: 86,
  paddingRight: 86,
  paddingTop: 84,
  paddingBottom: 112,
  minZoom: 0.9,
  maxZoom: 2.6,
  defaultZoom: 1.0,
};

/**
 * 잠금 장소 해금 규칙
 * 열린 구역(유·스퀘어, 지하철 1호선)의 총 획득 별(totalStars)이
 * requiredStars 이상이고, 최소 1개 구역의 학습+대화를 완료하면 순서대로 해금됩니다.
 */
export const UNLOCK_RULES = [
  { placeId: 'convenience', requiredStars: 2, labelKo: '편의점', labelEn: 'Convenience Store' },
  { placeId: 'cafe', requiredStars: 4, labelKo: '카페', labelEn: 'Cafe' },
  { placeId: 'restaurant', requiredStars: 6, labelKo: '식당', labelEn: 'Restaurant' },
  { placeId: 'market', requiredStars: 8, labelKo: '시장', labelEn: 'Traditional Market' },
  { placeId: 'hospital', requiredStars: 10, labelKo: '병원/약국', labelEn: 'Hospital / Pharmacy' },
  { placeId: 'community', requiredStars: 12, labelKo: '주민센터', labelEn: 'Community Center' },
];

export const SPEECH_CONFIG = {
  lang: 'ko-KR',
  slowRate: 0.62,
  normalRate: 0.95,
  repeatGapMs: 520,
};

/**
 * 숫자 위경도 여부 확인 ("TODO: 확인 필요" 문자열과 구분)
 */
export function hasValidCoords(item) {
  return (
    typeof item?.lat === 'number' &&
    Number.isFinite(item.lat) &&
    typeof item?.lng === 'number' &&
    Number.isFinite(item.lng)
  );
}

/**
 * 실제 위경도(lat, lng)를 단순 선형 투영으로 SVG 좌표(x, y)로 변환
 * - 동쪽(lng 증가) -> x 증가
 * - 북쪽(lat 증가) -> y 감소 (SVG y축은 아래로 증가)
 * - 광주 위도(~35.15도)의 경도 축척 보정(cos(35.15°)) 적용
 */
export function computeGeoBounds(items) {
  const valid = items.filter(hasValidCoords);
  if (valid.length === 0) {
    return { minLat: 35.13, maxLat: 35.17, minLng: 126.78, maxLng: 126.93 };
  }
  const lats = valid.map((i) => i.lat);
  const lngs = valid.map((i) => i.lng);
  return {
    minLat: Math.min(...lats),
    maxLat: Math.max(...lats),
    minLng: Math.min(...lngs),
    maxLng: Math.max(...lngs),
  };
}

export function projectLatLng(lat, lng, bounds) {
  const {
    viewBoxWidth,
    viewBoxHeight,
    paddingLeft,
    paddingRight,
    paddingTop,
    paddingBottom,
  } = MAP_CONFIG;

  const usableW = viewBoxWidth - paddingLeft - paddingRight;
  const usableH = viewBoxHeight - paddingTop - paddingBottom;

  const midLatRad = (((bounds.minLat + bounds.maxLat) / 2) * Math.PI) / 180;
  const lngScale = Math.cos(midLatRad);

  const geoW = Math.max((bounds.maxLng - bounds.minLng) * lngScale, 0.001);
  const geoH = Math.max(bounds.maxLat - bounds.minLat, 0.001);

  // 도식 지도가 세로로 과도하게 납작해지지 않도록 균형 잡힌 선형 투영 비율 계산
  const scaleX = usableW / geoW;
  const scaleY = usableH / geoH;
  const scale = Math.min(scaleX, scaleY * 1.0);

  const drawnW = geoW * scale;
  const drawnH = geoH * scale;
  const offsetX = paddingLeft + (usableW - drawnW) / 2;
  const offsetY = paddingTop + (usableH - drawnH) / 2;

  const x = offsetX + (lng - bounds.minLng) * lngScale * scale;
  const y = offsetY + (bounds.maxLat - lat) * scale;

  return {
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
  };
}
