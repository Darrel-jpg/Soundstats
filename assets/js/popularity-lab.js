/**
 * SOUNDSTATS — Page 3: Popularity Lab
 */

import {
  AppState,
  formatNumber,
  hasColumn,
  NUMERIC_ANALYTICS_COLS,
} from './data-state.js';
import {
  CHART_PALETTE,
  computeCorrelationMatrix,
  escapeHtml,
  hexToRgba,
  renderPlot,
  showChartNotice,
} from './charts.js';
import { createSearchableMultiSelect } from './filters.js';

let initialized = false;
let boxGenreWidget = null;
let openTrackModalFn = null;

export function configurePopularityLabHooks({ openTrackModal }) {
  openTrackModalFn = openTrackModal;
}

export function initPopularityLab() {
  if (initialized) return;
  initialized = true;

  const xSelect = document.getElementById('pl-scatter-x');
  const ySelect = document.getElementById('pl-scatter-y');
  const colorSelect = document.getElementById('pl-scatter-color');
  const sampleSelect = document.getElementById('pl-scatter-sample');
  const syncBoxBtn = document.getElementById('pl-box-sync-global');

  xSelect.addEventListener('change', () => {
    AppState.pageState.popularityLab.xVar = xSelect.value;
    renderScatterPlot();
  });

  ySelect.addEventListener('change', () => {
    AppState.pageState.popularityLab.yVar = ySelect.value;
    renderScatterPlot();
  });

  colorSelect.addEventListener('change', () => {
    AppState.pageState.popularityLab.colorBy = colorSelect.value;
    renderScatterPlot();
  });

  sampleSelect.addEventListener('change', () => {
    AppState.pageState.popularityLab.sampleLimit = Number(sampleSelect.value);
    renderScatterPlot();
  });

  syncBoxBtn.addEventListener('click', () => {
    const availGenres = AppState.filteredStats.genreStats;
    AppState.pageState.popularityLab.boxGenres = availGenres
      .slice(0, 12)
      .map((g) => g.genreIdx);
    syncBoxGenreWidget();
    renderBoxPlot();
  });
}

export function renderPopularityLab() {
  if (!AppState.loaded) return;
  initPopularityLab();

  const emptyEl = document.getElementById('pl-empty-state');
  const contentEl = document.getElementById('pl-charts-content');

  if (AppState.filteredStats.totalTracks === 0) {
    emptyEl.classList.remove('hidden');
    contentEl.classList.add('hidden');
    return;
  }
  emptyEl.classList.add('hidden');
  contentEl.classList.remove('hidden');

  syncAxisDropdowns();
  syncBoxGenreWidget();
  renderScatterPlot();
  renderCorrelationHeatmap();
  renderBoxPlot();

  AppState.dirtyPages.delete('popularity-lab');
}

function getValidNumericCols() {
  return NUMERIC_ANALYTICS_COLS.filter((c) => hasColumn(c.key));
}

function syncAxisDropdowns() {
  const validCols = getValidNumericCols();
  const plState = AppState.pageState.popularityLab;

  if (validCols.length > 0) {
    if (!validCols.some((c) => c.key === plState.xVar)) {
      plState.xVar = validCols[1]?.key || validCols[0].key;
    }
    if (!validCols.some((c) => c.key === plState.yVar)) {
      plState.yVar = validCols[0].key;
    }
  }

  const xSelect = document.getElementById('pl-scatter-x');
  const ySelect = document.getElementById('pl-scatter-y');
  const colorSelect = document.getElementById('pl-scatter-color');

  xSelect.innerHTML = validCols
    .map((c) => `<option value="${c.key}" ${c.key === plState.xVar ? 'selected' : ''}>${escapeHtml(c.label)}</option>`)
    .join('');

  ySelect.innerHTML = validCols
    .map((c) => `<option value="${c.key}" ${c.key === plState.yVar ? 'selected' : ''}>${escapeHtml(c.label)}</option>`)
    .join('');

  // Ensure valid colorBy option
  const colorOptions = [];
  if (hasColumn('explicit')) colorOptions.push({ val: 'explicit', label: 'Color: Explicit Status' });
  if (hasColumn('track_genre')) colorOptions.push({ val: 'genre', label: 'Color: Genre (Top 7 + Other)' });
  if (hasColumn('popularity')) colorOptions.push({ val: 'popularity_tier', label: 'Color: Popularity Tier' });

  if (!colorOptions.some((o) => o.val === plState.colorBy) && colorOptions.length > 0) {
    plState.colorBy = colorOptions[0].val;
  }

  colorSelect.innerHTML = colorOptions
    .map((o) => `<option value="${o.val}" ${o.val === plState.colorBy ? 'selected' : ''}>${o.label}</option>`)
    .join('');
}

function syncBoxGenreWidget() {
  if (!hasColumn('track_genre')) return;
  const statsList = AppState.filteredStats.genreStats;
  const availSet = new Set(statsList.map((g) => g.genreIdx));
  const plState = AppState.pageState.popularityLab;

  // Keep only genres present in current filtered dataset
  plState.boxGenres = plState.boxGenres.filter((idx) => availSet.has(idx));
  if (plState.boxGenres.length === 0 && statsList.length > 0) {
    // If global filter narrowed genres <= 12, use those; else pick up to 8
    plState.boxGenres = statsList.slice(0, Math.min(8, statsList.length)).map((g) => g.genreIdx);
  }

  const selectedSet = new Set(plState.boxGenres);
  const items = statsList.map((g) => ({
    value: g.genreIdx,
    label: g.genre,
    metaText: formatNumber(g.count),
  }));

  if (!boxGenreWidget) {
    boxGenreWidget = createSearchableMultiSelect({
      container: document.getElementById('pl-box-multiselect'),
      items,
      selectedSet,
      maxSelection: 15,
      emptyLabel: 'Pilih genre (maks 15)',
      pluralLabel: 'genres',
      onChange: (newSet) => {
        AppState.pageState.popularityLab.boxGenres = Array.from(newSet).slice(0, 15);
        renderBoxPlot();
      },
      onLimitHit: () => {
        const note = document.getElementById('pl-box-note');
        if (note) {
          note.textContent = 'Maksimal 15 genre ditampilkan pada Box Plot agar distribusi tetap terbaca.';
        }
      },
    });
  } else {
    boxGenreWidget.setItems(items);
    boxGenreWidget.setSelected(selectedSet);
  }
}

function getColumnMeta(key) {
  return NUMERIC_ANALYTICS_COLS.find((c) => c.key === key) || { key, label: key, unit: '' };
}

async function renderScatterPlot() {
  const plState = AppState.pageState.popularityLab;
  const xKey = plState.xVar;
  const yKey = plState.yVar;

  if (!hasColumn(xKey) || !hasColumn(yKey)) {
    showChartNotice('chart-pl-scatter', 'Variabel numerik untuk sumbu X atau Y tidak tersedia.');
    return;
  }

  const indices = AppState.filteredIndices;
  const totalFiltered = indices.length;
  const limit = plState.sampleLimit;

  // Deterministic stride sampling when totalFiltered exceeds sampleLimit
  let sampledIndices;
  if (limit > 0 && totalFiltered > limit) {
    sampledIndices = [];
    const step = totalFiltered / limit;
    for (let k = 0; k < limit; k++) {
      sampledIndices.push(indices[Math.floor(k * step)]);
    }
  } else {
    sampledIndices = indices;
  }

  const cols = AppState.columns;
  const xArr = cols[xKey];
  const yArr = cols[yKey];
  const trackArr = cols.track_name || [];
  const artistArr = cols.artists || [];
  const genreIdxArr = cols.genre_idx || [];
  const popArr = cols.popularity || [];
  const expArr = cols.explicit || [];

  const hasGenre = hasColumn('track_genre');
  const hasPop = hasColumn('popularity');
  const hasExp = hasColumn('explicit');

  // Build grouped series depending on colorBy
  const groups = new Map();

  let topGenreSet = null;
  if (plState.colorBy === 'genre' && hasGenre) {
    const sortedGenres = [...AppState.filteredStats.genreStats]
      .sort((a, b) => b.count - a.count)
      .slice(0, 7);
    topGenreSet = new Set(sortedGenres.map((g) => g.genreIdx));
  }

  function ensureGroup(name, color) {
    if (!groups.has(name)) {
      groups.set(name, { name, color, x: [], y: [], customdata: [] });
    }
    return groups.get(name);
  }

  const genreColorLookup = new Map();
  if (topGenreSet) {
    let colorSlot = 0;
    for (const gIdx of topGenreSet) {
      genreColorLookup.set(gIdx, CHART_PALETTE[colorSlot % CHART_PALETTE.length]);
      colorSlot += 1;
    }
  }

  for (let i = 0; i < sampledIndices.length; i++) {
    const rowIdx = sampledIndices[i];
    let grp;

    if (plState.colorBy === 'explicit' && hasExp) {
      const isExp = expArr[rowIdx] === 1;
      grp = ensureGroup(isExp ? 'Explicit' : 'Non-Explicit', isExp ? '#E11D48' : '#0284C7');
    } else if (plState.colorBy === 'genre' && hasGenre && topGenreSet) {
      const gIdx = genreIdxArr[rowIdx];
      if (topGenreSet.has(gIdx)) {
        grp = ensureGroup(AppState.genres[gIdx], genreColorLookup.get(gIdx));
      } else {
        grp = ensureGroup('Other genres', '#94A3B8');
      }
    } else if (plState.colorBy === 'popularity_tier' && hasPop) {
      const p = popArr[rowIdx];
      if (p >= 67) grp = ensureGroup('High (67–100)', '#0E8345');
      else if (p >= 34) grp = ensureGroup('Medium (34–66)', '#0284C7');
      else grp = ensureGroup('Low (0–33)', '#D97706');
    } else {
      grp = ensureGroup('Tracks', '#0284C7');
    }

    grp.x.push(xArr[rowIdx]);
    grp.y.push(yArr[rowIdx]);
    grp.customdata.push([
      rowIdx,
      trackArr[rowIdx] || 'Untitled',
      artistArr[rowIdx] || '—',
      hasGenre ? AppState.genres[genreIdxArr[rowIdx]] : '—',
      hasPop ? popArr[rowIdx] : '—',
    ]);
  }

  const xMeta = getColumnMeta(xKey);
  const yMeta = getColumnMeta(yKey);
  const xFmt = xKey === 'popularity' ? '%{x}' : '%{x:.3f}';
  const yFmt = yKey === 'popularity' ? '%{y}' : '%{y:.3f}';

  const traces = Array.from(groups.values()).map((grp) => ({
    type: 'scattergl',
    mode: 'markers',
    name: `${grp.name} (${formatNumber(grp.x.length)})`,
    x: grp.x,
    y: grp.y,
    customdata: grp.customdata,
    marker: {
      color: grp.color,
      size: sampledIndices.length > 15000 ? 4.5 : 6,
      opacity: sampledIndices.length > 15000 ? 0.55 : 0.72,
    },
    hovertemplate:
      '<b>%{customdata[1]}</b><br>' +
      '%{customdata[2]} · %{customdata[3]}<br>' +
      `Pop %{customdata[4]} · ${escapeHtml(xMeta.key)} ${xFmt} · ${escapeHtml(yMeta.key)} ${yFmt}<extra></extra>`,
  }));

  // Binned mean curve across active sample to reveal overall trend clearly
  if (sampledIndices.length >= 40) {
    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < sampledIndices.length; i++) {
      const vx = xArr[sampledIndices[i]];
      if (vx < minX) minX = vx;
      if (vx > maxX) maxX = vx;
    }
    if (maxX > minX) {
      const bins = 14;
      const sums = new Float64Array(bins);
      const cnts = new Int32Array(bins);
      const step = (maxX - minX) / bins;
      for (let i = 0; i < sampledIndices.length; i++) {
        const idx = sampledIndices[i];
        const b = Math.min(bins - 1, Math.floor((xArr[idx] - minX) / step));
        sums[b] += yArr[idx];
        cnts[b] += 1;
      }
      const tx = [];
      const ty = [];
      for (let b = 0; b < bins; b++) {
        if (cnts[b] >= 10) {
          tx.push(minX + (b + 0.5) * step);
          ty.push(sums[b] / cnts[b]);
        }
      }
      if (tx.length >= 3) {
        traces.push({
          type: 'scatter',
          mode: 'lines+markers',
          name: 'Mean Trend',
          x: tx,
          y: ty,
          line: { color: '#14221B', width: 2.5 },
          marker: { color: '#14221B', size: 6 },
          hovertemplate: `Mean ${escapeHtml(yMeta.key)}: <b>${yFmt}</b><extra></extra>`,
        });
      }
    }
  }

  const statusNote = document.getElementById('pl-scatter-status');
  if (statusNote) {
    statusNote.textContent =
      sampledIndices.length < totalFiltered
        ? `${formatNumber(sampledIndices.length)} titik sampel dari ${formatNumber(totalFiltered)} lagu`
        : `${formatNumber(sampledIndices.length)} lagu`;
  }

  const plotEl = await renderPlot('chart-pl-scatter', traces, {
    margin: { t: 20, r: 24, b: 56, l: 64 },
    hovermode: 'closest',
    xaxis: { title: { text: xMeta.label } },
    yaxis: { title: { text: yMeta.label } },
    legend: { orientation: 'h', y: -0.18, x: 0.5, xanchor: 'center' },
  });

  if (plotEl) {
    plotEl.removeAllListeners?.('plotly_click');
    plotEl.on('plotly_click', (data) => {
      const pt = data.points?.[0];
      if (!pt || !pt.customdata) return;
      const rowIdx = pt.customdata[0];
      if (openTrackModalFn) openTrackModalFn(rowIdx);
    });
  }
}

async function renderCorrelationHeatmap() {
  const validCols = getValidNumericCols();
  if (validCols.length < 2) {
    showChartNotice('chart-pl-corr', 'Tidak cukup kolom numerik untuk menghitung korelasi.');
    return;
  }

  const colKeys = validCols.map((c) => c.key);
  const matrix = computeCorrelationMatrix(AppState.filteredIndices, colKeys);

  // Reverse Y rows so diagonal reads top-left to bottom-right naturally
  const yLabels = [...colKeys].reverse();
  const zRows = [...matrix].reverse();
  const n = AppState.filteredIndices.length;

  const trace = {
    type: 'heatmap',
    x: colKeys,
    y: yLabels,
    z: zRows,
    zmin: -1,
    zmax: 1,
    text: zRows.map((row) => row.map((v) => v.toFixed(2))),
    texttemplate: '%{text}',
    textfont: { size: 10 },
    colorscale: [
      [0.0, '#E11D48'],
      [0.25, '#FDA4AF'],
      [0.5, '#FFFFFF'],
      [0.75, '#6EE7B7'],
      [1.0, '#0E8345'],
    ],
    colorbar: {
      title: { text: 'Pearson r', font: { color: '#5B6D63', size: 11 } },
      tickvals: [-1, -0.5, 0, 0.5, 1],
      tickfont: { color: '#5B6D63', size: 10 },
    },
    hovertemplate:
      '%{x} × %{y}<br>Pearson r: <b>%{z:.3f}</b><extra></extra>',
  };

  const plotEl = await renderPlot('chart-pl-corr', [trace], {
    margin: { t: 18, r: 24, b: 86, l: 110 },
    xaxis: { title: { text: '' }, tickangle: -35, dtick: 1 },
    yaxis: { title: { text: '' }, dtick: 1 },
  });

  if (plotEl) {
    plotEl.removeAllListeners?.('plotly_click');
    plotEl.on('plotly_click', (data) => {
      const pt = data.points?.[0];
      if (!pt || !pt.x || !pt.y || pt.x === pt.y) return;
      AppState.pageState.popularityLab.xVar = pt.x;
      AppState.pageState.popularityLab.yVar = pt.y;
      const xSelect = document.getElementById('pl-scatter-x');
      const ySelect = document.getElementById('pl-scatter-y');
      if (xSelect) xSelect.value = pt.x;
      if (ySelect) ySelect.value = pt.y;
      renderScatterPlot();
    });
  }
}

async function renderBoxPlot() {
  if (!hasColumn('track_genre') || !hasColumn('popularity')) {
    showChartNotice('chart-pl-boxplot', 'Kolom track_genre atau popularity tidak tersedia.');
    return;
  }

  const plState = AppState.pageState.popularityLab;
  const selectedGenres = plState.boxGenres;
  if (selectedGenres.length === 0) {
    showChartNotice('chart-pl-boxplot', 'Pilih minimal 1 genre di atas untuk membandingkan distribusi popularity.');
    return;
  }

  const selectedSet = new Set(selectedGenres);
  const buckets = new Map(selectedGenres.map((idx) => [idx, []]));
  const indices = AppState.filteredIndices;
  const genreIdxArr = AppState.columns.genre_idx;
  const popArr = AppState.columns.popularity;

  for (let i = 0; i < indices.length; i++) {
    const rowIdx = indices[i];
    const gIdx = genreIdxArr[rowIdx];
    if (selectedSet.has(gIdx)) {
      buckets.get(gIdx).push(popArr[rowIdx]);
    }
  }

  const genreStatsMap = AppState.filteredStats.genreStatsMap;
  // Sort selected genres by median popularity descending for visual clarity
  const ordered = [...selectedGenres]
    .filter((idx) => (buckets.get(idx)?.length || 0) > 0)
    .sort((a, b) => {
      const ma = genreStatsMap.get(a)?.median.popularity ?? 0;
      const mb = genreStatsMap.get(b)?.median.popularity ?? 0;
      return mb - ma;
    });

  if (ordered.length === 0) {
    showChartNotice('chart-pl-boxplot', 'Tidak ada data pada genre terpilih di bawah filter aktif.');
    return;
  }

  const traces = ordered.map((gIdx, idx) => {
    const color = CHART_PALETTE[idx % CHART_PALETTE.length];
    return {
      type: 'box',
      name: AppState.genres[gIdx],
      y: buckets.get(gIdx),
      fillcolor: hexToRgba(color, 0.22),
      marker: { color, size: 3.5, opacity: 0.55 },
      line: { color, width: 2 },
      boxmean: true,
      hoverinfo: 'y+name',
    };
  });

  await renderPlot('chart-pl-boxplot', traces, {
    margin: { t: 20, r: 20, b: 84, l: 60 },
    showlegend: false,
    xaxis: { title: { text: 'Genre Terpilih (diurutkan berdasarkan median)' }, tickangle: -25 },
    yaxis: { title: { text: 'Skor Popularity (0–100)' }, range: [-2, 102] },
  });

  const note = document.getElementById('pl-box-note');
  if (note) {
    note.textContent = `${ordered.length} genre terpilih`;
  }
}
