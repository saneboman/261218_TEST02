/**
 * 정적 JSON 데이터 로더
 */

async function fetchJson(path) {
  const res = await fetch(path);
  if (!res.ok) {
    throw new Error(`데이터 로드 실패 (${res.status}): ${path}`);
  }
  return res.json();
}

export async function loadAllData() {
  const [placesData, stationsData, wordsData, scenariosData, phoneticsData] =
    await Promise.all([
      fetchJson('./data/places.json'),
      fetchJson('./data/stations.json'),
      fetchJson('./data/words.json'),
      fetchJson('./data/scenarios.json'),
      fetchJson('./data/phonetics.json'),
    ]);

  return {
    placesMeta: placesData.meta,
    places: placesData.places,
    stationsMeta: stationsData.meta,
    stations: stationsData.stations,
    wordsMeta: wordsData.meta,
    wordsByZone: wordsData.zones,
    reviewExtrasByZone: wordsData.reviewExtras,
    scenariosMeta: scenariosData.meta,
    scenarios: scenariosData.scenarios,
    phonetics: phoneticsData,
  };
}
