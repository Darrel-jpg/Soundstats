/**
 * SOUNDSTATS — Page 1: Discover (Overview)
 */

import {
  AppState,
  formatDurationMs,
  formatNumber,
  hasColumn,
  recomputeGlobalFilter,
} from './data-state.js';
import { CHART_PALETTE, hexToRgba, renderPlot, showChartNotice } from './charts.js';
import { toggleGlobalExplicit, toggleGlobalGenre } from './filters.js';

let initialized = false;

export function initDiscover() {
  if (initialized) return;
  initialized = true;

  const genreSort = document.getElementById('discover-genre-sort');
  const genreTopN = document.getElementById('discover-genre-topn');
  const popBins = document.getElementById('discover-pop-bins');
  const popMetricBtns = document.getElementById('discover-pop-metric');
  const popRankSort = document.getElementById('discover-pop-rank-sort');
  const popRankTopN = document.getElementById('discover-pop-rank-topn');

  genreSort.addEventListener('change', () => {
    AppState.pageState.discover.genreSort = genreSort.value;
    renderGenreDistribution();
  });

  genreTopN.addEventListener('change', () => {
    AppState.pageState.discover.genreTopN = Number(genreTopN.value);
    renderGenreDistribution();
  });

  popBins.addEventListener('change', () => {
    AppState.pageState.discover.popBinSize = Number(popBins.value);
    renderPopularityHistogram();
  });

  popMetricBtns.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-metric]');
    if (!btn) return;
    AppState.pageState.discover.popMetric = btn.dataset.metric;
    for (const b of popMetricBtns.querySelectorAll('button')) {
      b.classList.toggle('is-active', b === btn);
    }
    renderPopularityByGenre();
  });

  popRankSort.addEventListener('change', () => {
    AppState.pageState.discover.popRankSort = popRankSort.value;
    renderPopularityByGenre();
  });

  popRankTopN.addEventListener('change', () => {
    AppState.pageState.discover.popRankTopN = Number(popRankTopN.value);
    renderPopularityByGenre();
  });
}

export function renderDiscover() {
  if (!AppState.loaded) return;
  initDiscover();

  const stats = AppState.filteredStats;
  const base = AppState.baselineStats;

  const emptyBanner = document.getElementById('discover-empty-state');
  const contentWrap = document.getElementById('discover-charts-content');
  if (stats.totalTracks === 0) {
    emptyBanner.classList.remove('hidden');
    contentWrap.classList.add('hidden');
    updateKpis(stats, base);
    return;
  }
  emptyBanner.classList.add('hidden');
  contentWrap.classList.remove('hidden');

  updateKpis(stats, base);
  renderGenreDistribution();
  renderPopularityHistogram();
  renderPopularityByGenre();
  renderExplicitDonut();

  AppState.dirtyPages.delete('discover');
}

function updateKpis(stats) {
  document.getElementById('kpi-total-tracks').textContent = formatNumber(stats.totalTracks);
  document.getElementById('kpi-tracks-sub').textContent = hasColumn('track_id')
    ? `${formatNumber(stats.uniqueTrackIds)} unik`
    : 'Total lagu';

  document.getElementById('kpi-total-genres').textContent = hasColumn('track_genre')
    ? formatNumber(stats.totalGenres)
    : 'N/A';
  document.getElementById('kpi-genres-sub').textContent = hasColumn('track_genre')
    ? `dari ${formatNumber(AppState.genres.length)}`
    : '—';

  document.getElementById('kpi-avg-popularity').textContent = hasColumn('popularity')
    ? stats.avgPopularity.toFixed(2)
    : 'N/A';
  document.getElementById('kpi-pop-sub').textContent = hasColumn('popularity')
    ? `Median ${stats.medianPopularity.toFixed(1)}`
    : '—';

  const hasDur = hasColumn('duration_ms') || hasColumn('duration_minutes');
  document.getElementById('kpi-avg-duration').textContent = hasDur
    ? formatDurationMs(stats.avgDurationMs)
    : 'N/A';
  document.getElementById('kpi-dur-sub').textContent = hasDur
    ? `${stats.avgDurationMinutes.toFixed(2)} min`
    : '—';

  document.getElementById('kpi-explicit-pct').textContent = hasColumn('explicit')
    ? `${stats.explicitPct.toFixed(2)}%`
    : 'N/A';
  document.getElementById('kpi-explicit-sub').textContent = hasColumn('explicit')
    ? `${formatNumber(stats.explicitCount)} lagu`
    : '—';
}

async function renderGenreDistribution() {
  if (!hasColumn('track_genre')) {
    showChartNotice('chart-discover-genre-dist', 'Kolom track_genre tidak tersedia pada dataset.');
    return;
  }

  const { genreSort, genreTopN } = AppState.pageState.discover;
  let items = [...AppState.filteredStats.genreStats];

  items.sort((a, b) => {
    if (genreSort === 'desc') return b.count - a.count || a.genre.localeCompare(b.genre);
    if (genreSort === 'asc') return a.count - b.count || a.genre.localeCompare(b.genre);
    if (genreSort === 'alpha_asc') return a.genre.localeCompare(b.genre);
    return b.genre.localeCompare(a.genre);
  });

  if (genreTopN > 0 && items.length > genreTopN) {
    items = items.slice(0, genreTopN);
  }

  // Reverse for horizontal bar chart so #1 sits at the top
  const plotItems = [...items].reverse();
  const selectedSet = AppState.globalFilters.selectedGenres;
  const totalTracks = AppState.filteredStats.totalTracks || 1;
  const maxCount = Math.max(1, ...plotItems.map((it) => it.count));

  const colors = plotItems.map((it, idx) => {
    const baseHex = CHART_PALETTE[(plotItems.length - 1 - idx) % CHART_PALETTE.length];
    if (selectedSet.size === 0 || selectedSet.has(it.genreIdx)) {
      return baseHex;
    }
    return hexToRgba(baseHex, 0.25);
  });

  const trace = {
    type: 'bar',
    orientation: 'h',
    x: plotItems.map((it) => it.count),
    y: plotItems.map((it) => it.genre),
    text: plotItems.map((it) => formatNumber(it.count)),
    textposition: 'outside',
    textfont: { size: 11, color: '#5B6D63' },
    cliponaxis: false,
    customdata: plotItems.map((it) => [
      it.genreIdx,
      ((it.count / totalTracks) * 100).toFixed(2),
      it.mean.popularity?.toFixed(1) ?? '—',
    ]),
    marker: { color: colors, line: { width: 0 } },
    hovertemplate:
      '<b>%{y}</b><br>%{x:,} lagu (%{customdata[1]}%) · Avg pop %{customdata[2]}<extra></extra>',
  };

  // Explicit height inside layout + container prevents Plotly.react sizing bugs on Top N change
  const chartHeight = Math.max(360, plotItems.length * 25 + 68);
  const container = document.getElementById('chart-discover-genre-dist');
  container.style.height = `${chartHeight}px`;

  const plotEl = await renderPlot('chart-discover-genre-dist', [trace], {
    height: chartHeight,
    margin: { t: 10, r: 54, b: 40, l: 120 },
    xaxis: { title: { text: 'Tracks' }, range: [0, maxCount * 1.15] },
    yaxis: { title: { text: '' }, dtick: 1, autorange: true },
  });

  if (plotEl) {
    plotEl.removeAllListeners?.('plotly_click');
    plotEl.on('plotly_click', (data) => {
      const pt = data.points?.[0];
      if (!pt || !pt.customdata) return;
      toggleGlobalGenre(pt.customdata[0]);
    });
  }
}

function getBinTierColor(binMidpoint) {
  if (binMidpoint >= 80) return '#0E8345'; // Peak Hits: Deep Emerald
  if (binMidpoint >= 65) return '#16A34A'; // High: Emerald
  if (binMidpoint >= 50) return '#0D9488'; // Upper-Mid: Teal
  if (binMidpoint >= 35) return '#0284C7'; // Mid: Sky Blue
  if (binMidpoint >= 20) return '#6366F1'; // Lower-Mid: Indigo
  if (binMidpoint >= 5) return '#8B5CF6';  // Low: Soft Violet
  return '#94A3B8';                        // Zero/Minimal: Slate
}

async function renderPopularityHistogram() {
  if (!hasColumn('popularity')) {
    showChartNotice('chart-discover-pop-hist', 'Kolom popularity tidak tersedia pada dataset.');
    return;
  }

  const binSize = AppState.pageState.discover.popBinSize || 5;
  const indices = AppState.filteredIndices;
  const popArr = AppState.columns.popularity;
  const total = indices.length || 1;

  const numBins = Math.ceil(101 / binSize);
  const counts = new Int32Array(numBins);
  let zeroCount = 0;

  for (let i = 0; i < indices.length; i++) {
    const p = popArr[indices[i]];
    if (p === 0) zeroCount += 1;
    const binIdx = Math.min(numBins - 1, Math.floor(Math.max(0, p) / binSize));
    counts[binIdx] += 1;
  }

  const xLabels = [];
  const yCounts = [];
  const barColors = [];
  const customData = [];

  for (let b = 0; b < numBins; b++) {
    const start = b * binSize;
    const end = Math.min(100, start + binSize - 1);
    xLabels.push(`${start}–${end}`);
    yCounts.push(counts[b]);
    barColors.push(getBinTierColor((start + end) / 2));
    customData.push([((counts[b] / total) * 100).toFixed(2), start, end]);
  }

  const trace = {
    type: 'bar',
    x: xLabels,
    y: yCounts,
    customdata: customData,
    marker: {
      color: barColors,
      line: { color: '#FFFFFF', width: 1 },
    },
    hovertemplate:
      'Popularity <b>%{x}</b><br>%{y:,} lagu (%{customdata[0]}%)<extra></extra>',
  };

  const plotEl = await renderPlot('chart-discover-pop-hist', [trace], {
    height: 360,
    margin: { t: 12, r: 16, b: 48, l: 56 },
    bargap: 0.14,
    xaxis: { title: { text: `Popularity (bin ${binSize})` }, tickangle: numBins > 12 ? -35 : 0 },
    yaxis: { title: { text: 'Tracks' } },
  });

  if (plotEl) {
    plotEl.removeAllListeners?.('plotly_click');
    plotEl.on('plotly_click', (data) => {
      const pt = data.points?.[0];
      if (!pt || !pt.customdata) return;
      const [, start, end] = pt.customdata;
      const gf = AppState.globalFilters;
      if (gf.popularityMin === start && gf.popularityMax === end) {
        const popBounds = AppState.bounds.popularity || { min: 0, max: 100 };
        gf.popularityMin = Math.floor(popBounds.min);
        gf.popularityMax = Math.ceil(popBounds.max);
      } else {
        gf.popularityMin = start;
        gf.popularityMax = end;
      }
      recomputeGlobalFilter();
    });
  }

  const footer = document.getElementById('discover-pop-hist-note');
  if (footer) {
    const zeroPct = ((zeroCount / total) * 100).toFixed(1);
    footer.textContent = `Mean ${AppState.filteredStats.avgPopularity.toFixed(1)} · Median ${AppState.filteredStats.medianPopularity.toFixed(1)} · Skor 0: ${zeroPct}% · Klik bar untuk filter rentang`;
  }
}

function getPopularityScoreColor(score) {
  if (score >= 60) return '#0E8345';
  if (score >= 48) return '#0D9488';
  if (score >= 35) return '#0284C7';
  if (score >= 22) return '#D97706';
  return '#E11D48';
}

async function renderPopularityByGenre() {
  if (!hasColumn('track_genre') || !hasColumn('popularity')) {
    showChartNotice('chart-discover-pop-genre', 'Kolom track_genre atau popularity tidak tersedia.');
    return;
  }

  const { popMetric, popRankSort, popRankTopN } = AppState.pageState.discover;
  let items = [...AppState.filteredStats.genreStats];

  items.sort((a, b) => {
    const va = a[popMetric].popularity;
    const vb = b[popMetric].popularity;
    return popRankSort === 'desc' ? vb - va : va - vb;
  });

  if (popRankTopN > 0 && items.length > popRankTopN) {
    items = items.slice(0, popRankTopN);
  }

  const plotItems = [...items].reverse();
  const metricLabel = popMetric === 'median' ? 'Median Popularity' : 'Mean Popularity';
  const values = plotItems.map((it) => Number(it[popMetric].popularity.toFixed(2)));

  const trace = {
    type: 'bar',
    orientation: 'h',
    x: values,
    y: plotItems.map((it) => it.genre),
    text: values.map((v) => v.toFixed(1)),
    textposition: 'outside',
    textfont: { size: 11, color: '#5B6D63' },
    cliponaxis: false,
    customdata: plotItems.map((it) => [
      it.genreIdx,
      it.count,
      it.mean.popularity.toFixed(2),
      it.median.popularity.toFixed(1),
    ]),
    marker: {
      color: values.map((v) => getPopularityScoreColor(v)),
    },
    hovertemplate:
      `<b>%{y}</b><br>${metricLabel}: <b>%{x}</b><br>` +
      'Mean %{customdata[2]} · Med %{customdata[3]} · %{customdata[1]:,} lagu<extra></extra>',
  };

  const chartHeight = Math.max(360, plotItems.length * 25 + 68);
  const container = document.getElementById('chart-discover-pop-genre');
  container.style.height = `${chartHeight}px`;

  const plotEl = await renderPlot('chart-discover-pop-genre', [trace], {
    height: chartHeight,
    margin: { t: 10, r: 46, b: 40, l: 120 },
    xaxis: { title: { text: `${metricLabel}` }, range: [0, 106] },
    yaxis: { title: { text: '' }, dtick: 1, autorange: true },
  });

  const metricNote = document.getElementById('discover-pop-metric-note');
  if (metricNote) {
    metricNote.textContent = popMetric === 'median' ? 'Median' : 'Mean';
  }

  if (plotEl) {
    plotEl.removeAllListeners?.('plotly_click');
    plotEl.on('plotly_click', (data) => {
      const pt = data.points?.[0];
      if (!pt || !pt.customdata) return;
      toggleGlobalGenre(pt.customdata[0]);
    });
  }
}

async function renderExplicitDonut() {
  if (!hasColumn('explicit')) {
    showChartNotice('chart-discover-explicit-donut', 'Kolom explicit tidak tersedia pada dataset.');
    return;
  }

  const stats = AppState.filteredStats;
  const nonExp = stats.nonExplicitCount;
  const exp = stats.explicitCount;

  const trace = {
    type: 'pie',
    hole: 0.6,
    labels: ['Clean', 'Explicit'],
    values: [nonExp, exp],
    customdata: ['non_explicit', 'explicit'],
    marker: {
      colors: ['#0D9488', '#F59E0B'],
      line: { color: '#FFFFFF', width: 3 },
    },
    textinfo: 'percent',
    textposition: 'inside',
    textfont: { color: '#FFFFFF', size: 12, weight: 700 },
    hovertemplate:
      '<b>%{label}</b><br>%{value:,} lagu (%{percent})<extra></extra>',
  };

  const plotEl = await renderPlot('chart-discover-explicit-donut', [trace], {
    height: 360,
    margin: { t: 24, r: 20, b: 48, l: 20 },
    showlegend: true,
    legend: { orientation: 'h', y: -0.06, x: 0.5, xanchor: 'center' },
    annotations: [
      {
        text: `<b>${formatNumber(stats.totalTracks)}</b><br><span style="font-size:11px;color:#5B6D63">tracks</span>`,
        x: 0.5,
        y: 0.5,
        xref: 'paper',
        yref: 'paper',
        showarrow: false,
        font: { size: 16, color: '#14221B' },
      },
    ],
  });

  if (plotEl) {
    plotEl.removeAllListeners?.('plotly_click');
    plotEl.on('plotly_click', (data) => {
      const pt = data.points?.[0];
      if (!pt) return;
      const mode = pt.label === 'Explicit' ? 'explicit' : 'non_explicit';
      toggleGlobalExplicit(mode);
    });
  }
}
