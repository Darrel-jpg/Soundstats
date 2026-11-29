/**
 * SOUNDSTATS — Central Application State & Analytical Store
 * Single source of truth for loaded dataset, global filters, page state,
 * cached filtered indices, and derived aggregations.
 */

export const AUDIO_FEATURES_UNIT = [
  'danceability',
  'energy',
  'valence',
  'acousticness',
  'instrumentalness',
  'speechiness',
  'liveness',
];

export const NUMERIC_ANALYTICS_COLS = [
  { key: 'popularity', label: 'Popularity (0–100)', unit: 'score' },
  { key: 'danceability', label: 'Danceability (0–1)', unit: 'index' },
  { key: 'energy', label: 'Energy (0–1)', unit: 'index' },
  { key: 'valence', label: 'Valence (0–1)', unit: 'index' },
  { key: 'acousticness', label: 'Acousticness (0–1)', unit: 'index' },
  { key: 'instrumentalness', label: 'Instrumentalness (0–1)', unit: 'index' },
  { key: 'speechiness', label: 'Speechiness (0–1)', unit: 'index' },
  { key: 'liveness', label: 'Liveness (0–1)', unit: 'index' },
  { key: 'loudness', label: 'Loudness (dBFS)', unit: 'dBFS' },
  { key: 'tempo', label: 'Tempo (BPM)', unit: 'BPM' },
  { key: 'duration_minutes', label: 'Duration (min)', unit: 'min' },
];

export const KEY_LABELS = [
  'C',
  'C#/Db',
  'D',
  'D#/Eb',
  'E',
  'F',
  'F#/Gb',
  'G',
  'G#/Ab',
  'A',
  'A#/Bb',
  'B',
];

const listeners = new Set();

export const AppState = {
  loaded: false,
  sourceType: null, // 'processed_json' | 'processed_csv' | 'uploaded_csv'
  sourceLabel: '',
  summaryMeta: null, // from dataset_summary.json if available

  rowCount: 0,
  genres: [], // sorted string list
  genreToIdx: new Map(),
  availableColumns: new Set(),
  columns: null, // columnar typed/regular arrays
  searchCache: {
    trackNameLower: [],
    artistsLower: [],
  },
  bounds: {}, // actual min/max per numeric column

  activePage: 'discover', // 'discover' | 'genre-explorer' | 'popularity-lab' | 'track-explorer'
  dirtyPages: new Set(['discover', 'genre-explorer', 'popularity-lab', 'track-explorer']),

  globalFilters: {
    selectedGenres: new Set(), // genre indices; empty = All genres
    popularityMin: 0,
    popularityMax: 100,
    explicitMode: 'all', // 'all' | 'non_explicit' | 'explicit'
  },

  filteredIndices: new Int32Array(0),
  baselineStats: null,
  filteredStats: null,

  pageState: {
    discover: {
      genreSort: 'desc', // 'desc' | 'asc' | 'alpha_asc' | 'alpha_desc'
      genreTopN: 20, // 15 | 25 | 40 | 0 (all)
      popMetric: 'median', // 'median' | 'mean'
      popRankSort: 'desc', // 'desc' | 'asc'
      popRankTopN: 20, // 15 | 25 | 0 (all)
      popBinSize: 5,
    },
    genreExplorer: {
      heatmapMetric: 'mean', // 'mean' | 'median'
      heatmapTopN: 25,
      heatmapSortFeature: 'energy',
      heatmapFeatures: [...AUDIO_FEATURES_UNIT],
      radarGenres: [], // max 3 genre indices
      radarMetric: 'mean',
      barFeature: 'danceability',
      barMetric: 'mean',
      barSort: 'desc',
      barTopN: 20,
      detailGenreIdx: null,
    },
    popularityLab: {
      xVar: 'danceability',
      yVar: 'popularity',
      colorBy: 'explicit', // 'explicit' | 'genre' | 'popularity_tier'
      sampleLimit: 25000, // 10000 | 25000 | 0 (all)
      boxGenres: [], // array of genre indices
    },
    trackExplorer: {
      search: '',
      tempoMin: 0,
      tempoMax: 250,
      durationMin: 0,
      durationMax: 90,
      energyMin: 0,
      energyMax: 1,
      danceabilityMin: 0,
      danceabilityMax: 1,
      sortBy: 'popularity',
      sortDir: 'desc',
      page: 1,
      pageSize: 25,
    },
  },
};

export function subscribeState(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emitStateChange(reason = 'update') {
  for (const fn of listeners) {
    fn(reason, AppState);
  }
}

export function markAllPagesDirty() {
  AppState.dirtyPages.add('discover');
  AppState.dirtyPages.add('genre-explorer');
  AppState.dirtyPages.add('popularity-lab');
  AppState.dirtyPages.add('track-explorer');
}

export function hasColumn(colName) {
  return AppState.availableColumns.has(colName);
}

export function formatDurationMs(ms) {
  if (ms == null || Number.isNaN(ms)) return '—';
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatNumber(val, decimals = 0) {
  if (val == null || Number.isNaN(val)) return '—';
  return Number(val).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function computeMedian(values) {
  if (!values || values.length === 0) return 0;
  const sorted = Float64Array.from(values).sort();
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function computeDatasetBounds(columns, rowCount, availableColumns) {
  const bounds = {};
  const numericKeys = [
    'popularity',
    'duration_ms',
    'duration_minutes',
    'danceability',
    'energy',
    'loudness',
    'speechiness',
    'acousticness',
    'instrumentalness',
    'liveness',
    'valence',
    'tempo',
  ];

  for (const key of numericKeys) {
    if (!availableColumns.has(key) || !columns[key]) continue;
    const arr = columns[key];
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < rowCount; i++) {
      const v = arr[i];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    bounds[key] = {
      min: Number.isFinite(min) ? min : 0,
      max: Number.isFinite(max) ? max : 1,
    };
  }
  return bounds;
}

export function computeStatsForIndices(indices) {
  const n = indices.length;
  const cols = AppState.columns;
  const genreCount = AppState.genres.length;

  const hasPop = hasColumn('popularity');
  const hasDurMs = hasColumn('duration_ms');
  const hasDurMin = hasColumn('duration_minutes');
  const hasExp = hasColumn('explicit');
  const hasGenre = hasColumn('track_genre');
  const hasTrackId = hasColumn('track_id');

  const aggCols = [...AUDIO_FEATURES_UNIT, 'popularity', 'loudness', 'tempo', 'duration_minutes']
    .filter((c) => hasColumn(c));

  const genreBuckets = Array.from({ length: genreCount }, () => []);
  const popValues = hasPop ? new Float64Array(n) : null;
  const uniqueIds = hasTrackId ? new Set() : null;

  let popSum = 0;
  let durMsSum = 0;
  let durMinSum = 0;
  let expCount = 0;

  for (let k = 0; k < n; k++) {
    const i = indices[k];
    if (hasTrackId) uniqueIds.add(cols.track_id[i]);
    if (hasPop) {
      const p = cols.popularity[i];
      popValues[k] = p;
      popSum += p;
    }
    if (hasDurMs) durMsSum += cols.duration_ms[i];
    if (hasDurMin) durMinSum += cols.duration_minutes[i];
    if (hasExp && cols.explicit[i] === 1) expCount += 1;
    if (hasGenre) {
      const gIdx = cols.genre_idx[i];
      if (gIdx >= 0 && gIdx < genreCount) {
        genreBuckets[gIdx].push(i);
      }
    }
  }

  let activeGenres = 0;
  const genreStats = [];

  for (let gIdx = 0; gIdx < genreCount; gIdx++) {
    const bucket = genreBuckets[gIdx];
    const count = bucket.length;
    if (count === 0) continue;
    activeGenres += 1;

    let gExp = 0;
    if (hasExp) {
      for (let b = 0; b < count; b++) {
        if (cols.explicit[bucket[b]] === 1) gExp += 1;
      }
    }

    const mean = {};
    const median = {};
    const scratch = new Float64Array(count);

    for (const col of aggCols) {
      const arr = cols[col];
      let sum = 0;
      for (let b = 0; b < count; b++) {
        const val = arr[bucket[b]];
        scratch[b] = val;
        sum += val;
      }
      mean[col] = sum / count;
      scratch.sort();
      const mid = Math.floor(count / 2);
      median[col] = count % 2 === 0 ? (scratch[mid - 1] + scratch[mid]) / 2 : scratch[mid];
    }

    genreStats.push({
      genreIdx: gIdx,
      genre: AppState.genres[gIdx],
      count,
      explicitPct: hasExp ? (gExp / count) * 100 : 0,
      mean,
      median,
    });
  }

  return {
    totalTracks: n,
    uniqueTrackIds: hasTrackId ? uniqueIds.size : n,
    totalGenres: hasGenre ? activeGenres : 0,
    avgPopularity: n > 0 && hasPop ? popSum / n : 0,
    medianPopularity: n > 0 && hasPop ? computeMedian(popValues) : 0,
    avgDurationMs: n > 0 && hasDurMs ? durMsSum / n : (n > 0 && hasDurMin ? (durMinSum / n) * 60000 : 0),
    avgDurationMinutes: n > 0 && hasDurMin ? durMinSum / n : (n > 0 && hasDurMs ? (durMsSum / n) / 60000 : 0),
    explicitCount: expCount,
    nonExplicitCount: n - expCount,
    explicitPct: n > 0 && hasExp ? (expCount / n) * 100 : 0,
    genreStats,
    genreStatsMap: new Map(genreStats.map((g) => [g.genreIdx, g])),
  };
}

function pickInitialContrastGenres() {
  const preferred = ['acoustic', 'edm', 'classical', 'hip-hop', 'rock', 'jazz', 'pop', 'metal'];
  const picked = [];
  for (const name of preferred) {
    const idx = AppState.genreToIdx.get(name);
    if (idx !== undefined && !picked.includes(idx)) {
      picked.push(idx);
    }
    if (picked.length === 3) break;
  }
  for (let i = 0; i < AppState.genres.length && picked.length < 3; i++) {
    if (!picked.includes(i)) picked.push(i);
  }
  return picked;
}

function pickInitialBoxGenres() {
  const preferred = ['pop', 'hip-hop', 'k-pop', 'rock', 'edm', 'acoustic', 'jazz', 'classical'];
  const picked = [];
  for (const name of preferred) {
    const idx = AppState.genreToIdx.get(name);
    if (idx !== undefined && !picked.includes(idx)) {
      picked.push(idx);
    }
  }
  for (let i = 0; i < AppState.genres.length && picked.length < 8; i++) {
    if (!picked.includes(i)) picked.push(i);
  }
  return picked.slice(0, 8);
}

export function setDataset(dataset, sourceType, sourceLabel, summaryMeta = null) {
  AppState.loaded = true;
  AppState.sourceType = sourceType;
  AppState.sourceLabel = sourceLabel;
  AppState.summaryMeta = summaryMeta;

  AppState.rowCount = dataset.rowCount;
  AppState.genres = dataset.genres;
  AppState.genreToIdx = new Map(dataset.genres.map((g, idx) => [g, idx]));
  AppState.availableColumns = new Set(dataset.availableColumns);
  AppState.columns = dataset.columns;

  // Precompute lowercase search buffers once per dataset load
  const trackLower = new Array(dataset.rowCount);
  const artistLower = new Array(dataset.rowCount);
  const tArr = dataset.columns.track_name || [];
  const aArr = dataset.columns.artists || [];
  for (let i = 0; i < dataset.rowCount; i++) {
    trackLower[i] = tArr[i] ? String(tArr[i]).toLowerCase() : '';
    artistLower[i] = aArr[i] ? String(aArr[i]).toLowerCase() : '';
  }
  AppState.searchCache = {
    trackNameLower: trackLower,
    artistsLower: artistLower,
  };

  AppState.bounds = computeDatasetBounds(dataset.columns, dataset.rowCount, AppState.availableColumns);

  // Initialize Global Filters from actual bounds
  const popBounds = AppState.bounds.popularity || { min: 0, max: 100 };
  AppState.globalFilters = {
    selectedGenres: new Set(),
    popularityMin: Math.floor(popBounds.min),
    popularityMax: Math.ceil(popBounds.max),
    explicitMode: 'all',
  };

  // Initialize Track Explorer local bounds from actual dataset
  const tempoB = AppState.bounds.tempo || { min: 0, max: 250 };
  const durB = AppState.bounds.duration_minutes || { min: 0, max: 90 };
  AppState.pageState.trackExplorer = {
    ...AppState.pageState.trackExplorer,
    search: '',
    tempoMin: Math.floor(tempoB.min),
    tempoMax: Math.ceil(tempoB.max),
    durationMin: Number(durB.min.toFixed(1)),
    durationMax: Number(Math.ceil(durB.max * 10) / 10),
    energyMin: 0,
    energyMax: 1,
    danceabilityMin: 0,
    danceabilityMax: 1,
    page: 1,
  };

  // Pick smart defaults for Genre Explorer & Popularity Lab
  const contrast3 = pickInitialContrastGenres();
  AppState.pageState.genreExplorer.radarGenres = contrast3;
  AppState.pageState.genreExplorer.detailGenreIdx = contrast3.length > 0 ? contrast3[0] : null;
  AppState.pageState.genreExplorer.heatmapFeatures = AUDIO_FEATURES_UNIT.filter((c) => hasColumn(c));

  if (!hasColumn(AppState.pageState.genreExplorer.barFeature)) {
    AppState.pageState.genreExplorer.barFeature =
      AUDIO_FEATURES_UNIT.find((c) => hasColumn(c)) || 'popularity';
  }

  const validNumCols = NUMERIC_ANALYTICS_COLS.filter((c) => hasColumn(c.key)).map((c) => c.key);
  if (!validNumCols.includes(AppState.pageState.popularityLab.xVar)) {
    AppState.pageState.popularityLab.xVar = validNumCols[1] || validNumCols[0] || 'popularity';
  }
  if (!validNumCols.includes(AppState.pageState.popularityLab.yVar)) {
    AppState.pageState.popularityLab.yVar = validNumCols[0] || 'popularity';
  }
  AppState.pageState.popularityLab.boxGenres = pickInitialBoxGenres();

  // Compute full baseline stats once
  const allIndices = new Int32Array(dataset.rowCount);
  for (let i = 0; i < dataset.rowCount; i++) allIndices[i] = i;
  AppState.filteredIndices = allIndices;
  AppState.baselineStats = computeStatsForIndices(allIndices);
  AppState.filteredStats = AppState.baselineStats;

  markAllPagesDirty();
  emitStateChange('dataset_loaded');
}

export function recomputeGlobalFilter() {
  if (!AppState.loaded) return;

  const n = AppState.rowCount;
  const cols = AppState.columns;
  const gf = AppState.globalFilters;

  const hasGenreFilter = hasColumn('track_genre') && gf.selectedGenres.size > 0;
  const hasPop = hasColumn('popularity');
  const popBounds = AppState.bounds.popularity || { min: 0, max: 100 };
  const hasPopFilter =
    hasPop &&
    (gf.popularityMin > Math.floor(popBounds.min) || gf.popularityMax < Math.ceil(popBounds.max));
  const hasExpFilter = hasColumn('explicit') && gf.explicitMode !== 'all';
  const targetExp = gf.explicitMode === 'explicit' ? 1 : 0;

  if (!hasGenreFilter && !hasPopFilter && !hasExpFilter) {
    const allIndices = new Int32Array(n);
    for (let i = 0; i < n; i++) allIndices[i] = i;
    AppState.filteredIndices = allIndices;
    AppState.filteredStats = AppState.baselineStats;
  } else {
    const matches = [];
    const genreArr = cols.genre_idx;
    const popArr = cols.popularity;
    const expArr = cols.explicit;

    for (let i = 0; i < n; i++) {
      if (hasGenreFilter && !gf.selectedGenres.has(genreArr[i])) continue;
      if (hasPopFilter) {
        const p = popArr[i];
        if (p < gf.popularityMin || p > gf.popularityMax) continue;
      }
      if (hasExpFilter && expArr[i] !== targetExp) continue;
      matches.push(i);
    }
    AppState.filteredIndices = Int32Array.from(matches);
    AppState.filteredStats = computeStatsForIndices(AppState.filteredIndices);
  }

  // Reset Track Explorer pagination to page 1 when global filters change
  AppState.pageState.trackExplorer.page = 1;
  markAllPagesDirty();
  emitStateChange('global_filter_changed');
}

export function isGlobalFilterActive() {
  const gf = AppState.globalFilters;
  const popBounds = AppState.bounds.popularity || { min: 0, max: 100 };
  return (
    gf.selectedGenres.size > 0 ||
    gf.explicitMode !== 'all' ||
    gf.popularityMin > Math.floor(popBounds.min) ||
    gf.popularityMax < Math.ceil(popBounds.max)
  );
}

export function resetGlobalFilters() {
  const popBounds = AppState.bounds.popularity || { min: 0, max: 100 };
  AppState.globalFilters.selectedGenres.clear();
  AppState.globalFilters.popularityMin = Math.floor(popBounds.min);
  AppState.globalFilters.popularityMax = Math.ceil(popBounds.max);
  AppState.globalFilters.explicitMode = 'all';
  recomputeGlobalFilter();
}

export function getTrackRecord(rowIdx) {
  const cols = AppState.columns;
  const gIdx = hasColumn('genre_idx') || hasColumn('track_genre') ? cols.genre_idx[rowIdx] : -1;
  return {
    rowIdx,
    source_row_index: cols.source_row_index ? cols.source_row_index[rowIdx] : rowIdx,
    track_id: hasColumn('track_id') ? cols.track_id[rowIdx] : '—',
    track_name: hasColumn('track_name') ? cols.track_name[rowIdx] : 'Untitled',
    artists: hasColumn('artists') ? cols.artists[rowIdx] : 'Unknown Artist',
    album_name: hasColumn('album_name') ? cols.album_name[rowIdx] : '—',
    genreIdx: gIdx,
    track_genre: gIdx >= 0 ? AppState.genres[gIdx] : '—',
    popularity: hasColumn('popularity') ? cols.popularity[rowIdx] : null,
    duration_ms: hasColumn('duration_ms') ? cols.duration_ms[rowIdx] : null,
    duration_minutes: hasColumn('duration_minutes') ? cols.duration_minutes[rowIdx] : null,
    explicit: hasColumn('explicit') ? cols.explicit[rowIdx] === 1 : null,
    danceability: hasColumn('danceability') ? cols.danceability[rowIdx] : null,
    energy: hasColumn('energy') ? cols.energy[rowIdx] : null,
    key: hasColumn('key') ? cols.key[rowIdx] : null,
    loudness: hasColumn('loudness') ? cols.loudness[rowIdx] : null,
    mode: hasColumn('mode') ? cols.mode[rowIdx] : null,
    speechiness: hasColumn('speechiness') ? cols.speechiness[rowIdx] : null,
    acousticness: hasColumn('acousticness') ? cols.acousticness[rowIdx] : null,
    instrumentalness: hasColumn('instrumentalness') ? cols.instrumentalness[rowIdx] : null,
    liveness: hasColumn('liveness') ? cols.liveness[rowIdx] : null,
    valence: hasColumn('valence') ? cols.valence[rowIdx] : null,
    tempo: hasColumn('tempo') ? cols.tempo[rowIdx] : null,
    time_signature: hasColumn('time_signature') ? cols.time_signature[rowIdx] : null,
  };
}
