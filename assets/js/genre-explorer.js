/**
 * SOUNDSTATS — Page 2: Genre Explorer
 */

import {
  AppState,
  AUDIO_FEATURES_UNIT,
  formatDurationMs,
  formatNumber,
  hasColumn,
} from './data-state.js';
import {
  CHART_PALETTE,
  escapeHtml,
  renderPlot,
  renderRadarChart,
  showChartNotice,
} from './charts.js';
import { createSearchableMultiSelect, setGlobalGenreOnly } from './filters.js';

let initialized = false;
let radarGenreWidget = null;
let openTrackModalFn = null;
let navigateToPageFn = null;

export function configureGenreExplorerHooks({ openTrackModal, navigateToPage }) {
  openTrackModalFn = openTrackModal;
  navigateToPageFn = navigateToPage;
}

export function initGenreExplorer() {
  if (initialized) return;
  initialized = true;

  // Heatmap controls
  const hmMetric = document.getElementById('ge-heatmap-metric');
  const hmSortFeature = document.getElementById('ge-heatmap-sort-feature');
  const hmTopN = document.getElementById('ge-heatmap-topn');
  const hmFeatureChecks = document.getElementById('ge-heatmap-feature-checks');

  hmMetric.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-metric]');
    if (!btn) return;
    AppState.pageState.genreExplorer.heatmapMetric = btn.dataset.metric;
    for (const b of hmMetric.querySelectorAll('button')) {
      b.classList.toggle('is-active', b === btn);
    }
    renderHeatmap();
  });

  hmSortFeature.addEventListener('change', () => {
    AppState.pageState.genreExplorer.heatmapSortFeature = hmSortFeature.value;
    renderHeatmap();
  });

  hmTopN.addEventListener('change', () => {
    AppState.pageState.genreExplorer.heatmapTopN = Number(hmTopN.value);
    renderHeatmap();
  });

  hmFeatureChecks.addEventListener('change', () => {
    const checked = Array.from(
      hmFeatureChecks.querySelectorAll('input[type="checkbox"]:checked')
    ).map((el) => el.value);
    if (checked.length === 0) {
      // Keep at least 1 feature selected
      const first = hmFeatureChecks.querySelector('input[type="checkbox"]');
      if (first) first.checked = true;
      return;
    }
    AppState.pageState.genreExplorer.heatmapFeatures = checked;
    renderHeatmap();
  });

  // Radar controls
  const radarMetric = document.getElementById('ge-radar-metric');
  radarMetric.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-metric]');
    if (!btn) return;
    AppState.pageState.genreExplorer.radarMetric = btn.dataset.metric;
    for (const b of radarMetric.querySelectorAll('button')) {
      b.classList.toggle('is-active', b === btn);
    }
    renderGenreRadar();
  });

  // Feature Bar controls
  const barFeature = document.getElementById('ge-bar-feature');
  const barMetric = document.getElementById('ge-bar-metric');
  const barSort = document.getElementById('ge-bar-sort');
  const barTopN = document.getElementById('ge-bar-topn');

  barFeature.addEventListener('change', () => {
    AppState.pageState.genreExplorer.barFeature = barFeature.value;
    renderFeatureBar();
  });

  barMetric.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-metric]');
    if (!btn) return;
    AppState.pageState.genreExplorer.barMetric = btn.dataset.metric;
    for (const b of barMetric.querySelectorAll('button')) {
      b.classList.toggle('is-active', b === btn);
    }
    renderFeatureBar();
  });

  barSort.addEventListener('change', () => {
    AppState.pageState.genreExplorer.barSort = barSort.value;
    renderFeatureBar();
  });

  barTopN.addEventListener('change', () => {
    AppState.pageState.genreExplorer.barTopN = Number(barTopN.value);
    renderFeatureBar();
  });

  // Detail panel genre select + buttons
  const detailSelect = document.getElementById('ge-detail-genre-select');
  detailSelect.addEventListener('change', () => {
    AppState.pageState.genreExplorer.detailGenreIdx = Number(detailSelect.value);
    renderGenreDetailPanel();
  });

  document.getElementById('ge-detail-add-radar').addEventListener('click', () => {
    const idx = AppState.pageState.genreExplorer.detailGenreIdx;
    if (idx == null) return;
    const radarGenres = AppState.pageState.genreExplorer.radarGenres;
    if (radarGenres.includes(idx)) return;
    if (radarGenres.length >= 3) {
      radarGenres.shift(); // Replace oldest if already at 3 so quick compare works smoothly
    }
    radarGenres.push(idx);
    syncRadarSelector();
    renderGenreRadar();
  });

  document.getElementById('ge-detail-open-tracks').addEventListener('click', () => {
    const idx = AppState.pageState.genreExplorer.detailGenreIdx;
    if (idx == null) return;
    setGlobalGenreOnly(idx);
    if (navigateToPageFn) navigateToPageFn('track-explorer');
  });
}

export function renderGenreExplorer() {
  if (!AppState.loaded) return;
  initGenreExplorer();

  const emptyEl = document.getElementById('ge-empty-state');
  const contentEl = document.getElementById('ge-charts-content');

  if (AppState.filteredStats.totalTracks === 0 || !hasColumn('track_genre')) {
    emptyEl.classList.remove('hidden');
    contentEl.classList.add('hidden');
    return;
  }
  emptyEl.classList.add('hidden');
  contentEl.classList.remove('hidden');

  syncGenreControls();
  renderHeatmap();
  renderGenreRadar();
  renderFeatureBar();
  renderGenreDetailPanel();

  AppState.dirtyPages.delete('genre-explorer');
}

function syncGenreControls() {
  const statsList = AppState.filteredStats.genreStats;
  const availableGenreSet = new Set(statsList.map((g) => g.genreIdx));

  // Ensure detailGenreIdx is valid inside current filtered genres
  const geState = AppState.pageState.genreExplorer;
  if (geState.detailGenreIdx == null || !availableGenreSet.has(geState.detailGenreIdx)) {
    geState.detailGenreIdx = statsList[0]?.genreIdx ?? null;
  }

  // Ensure radarGenres are valid (keep up to 3)
  geState.radarGenres = geState.radarGenres.filter((idx) => availableGenreSet.has(idx)).slice(0, 3);
  if (geState.radarGenres.length === 0 && statsList.length > 0) {
    geState.radarGenres = statsList.slice(0, Math.min(3, statsList.length)).map((g) => g.genreIdx);
  }

  // Populate heatmap feature checkboxes once or when columns change
  const hmFeatureChecks = document.getElementById('ge-heatmap-feature-checks');
  const availUnitFeatures = AUDIO_FEATURES_UNIT.filter((f) => hasColumn(f));
  hmFeatureChecks.innerHTML = availUnitFeatures
    .map((feat) => {
      const checked = geState.heatmapFeatures.includes(feat) ? 'checked' : '';
      return `<label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;cursor:pointer;padding:3px 8px;background:var(--bg-input);border:1px solid var(--border-color);border-radius:6px;">
        <input type="checkbox" value="${feat}" ${checked} style="accent-color:var(--accent-primary);" />
        <span>${feat}</span>
      </label>`;
    })
    .join('');

  // Populate sort feature dropdown
  const hmSortFeature = document.getElementById('ge-heatmap-sort-feature');
  const sortCandidates = [...availUnitFeatures, ...(hasColumn('popularity') ? ['popularity'] : [])];
  hmSortFeature.innerHTML = sortCandidates
    .map((f) => `<option value="${f}" ${f === geState.heatmapSortFeature ? 'selected' : ''}>Urutkan: ${f}</option>`)
    .join('');

  // Populate Bar feature dropdown
  const barFeature = document.getElementById('ge-bar-feature');
  const barCandidates = [
    ...availUnitFeatures,
    ...['popularity', 'loudness', 'tempo', 'duration_minutes'].filter((f) => hasColumn(f)),
  ];
  barFeature.innerHTML = barCandidates
    .map((f) => `<option value="${f}" ${f === geState.barFeature ? 'selected' : ''}>${f}</option>`)
    .join('');

  // Populate Detail Genre Select
  const detailSelect = document.getElementById('ge-detail-genre-select');
  detailSelect.innerHTML = statsList
    .map(
      (g) =>
        `<option value="${g.genreIdx}" ${g.genreIdx === geState.detailGenreIdx ? 'selected' : ''}>${escapeHtml(g.genre)} (${formatNumber(g.count)})</option>`
    )
    .join('');

  syncRadarSelector();
}

function syncRadarSelector() {
  const geState = AppState.pageState.genreExplorer;
  const statsList = AppState.filteredStats.genreStats;
  const selectedSet = new Set(geState.radarGenres);
  const noticeEl = document.getElementById('ge-radar-limit-note');

  const items = statsList.map((g) => ({
    value: g.genreIdx,
    label: g.genre,
    metaText: formatNumber(g.count),
  }));

  if (!radarGenreWidget) {
    radarGenreWidget = createSearchableMultiSelect({
      container: document.getElementById('ge-radar-multiselect'),
      items,
      selectedSet,
      maxSelection: 3,
      emptyLabel: 'Pilih maks. 3 genre',
      pluralLabel: 'genre',
      onChange: (newSet) => {
        AppState.pageState.genreExplorer.radarGenres = Array.from(newSet).slice(0, 3);
        noticeEl.textContent = 'Maksimal 3 genre pada Radar Chart agar perbandingan tetap jelas.';
        noticeEl.style.color = 'var(--text-secondary)';
        renderRadarChips();
        renderGenreRadar();
      },
      onLimitHit: (max) => {
        noticeEl.textContent = `Batas tercapai: maksimal ${max} genre dapat dibandingkan sekaligus pada Radar Chart.`;
        noticeEl.style.color = 'var(--status-warn)';
      },
    });
  } else {
    radarGenreWidget.setItems(items);
    radarGenreWidget.setSelected(selectedSet);
  }

  renderRadarChips();
}

function renderRadarChips() {
  const chipsEl = document.getElementById('ge-radar-chips');
  const geState = AppState.pageState.genreExplorer;
  chipsEl.innerHTML = geState.radarGenres
    .map((idx, i) => {
      const color = CHART_PALETTE[i % CHART_PALETTE.length];
      return `<span class="chip" style="border-color:${color};color:var(--text-primary);">
        <span style="width:8px;height:8px;border-radius:50%;background:${color};display:inline-block;"></span>
        ${escapeHtml(AppState.genres[idx])}
        <button type="button" class="chip-remove" data-remove-genre="${idx}" aria-label="Hapus ${escapeHtml(AppState.genres[idx])}">&times;</button>
      </span>`;
    })
    .join('');

  chipsEl.querySelectorAll('button[data-remove-genre]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetIdx = Number(btn.dataset.removeGenre);
      geState.radarGenres = geState.radarGenres.filter((x) => x !== targetIdx);
      syncRadarSelector();
      renderGenreRadar();
    });
  });
}

async function renderHeatmap() {
  const geState = AppState.pageState.genreExplorer;
  const features = geState.heatmapFeatures.filter((f) => hasColumn(f));
  if (features.length === 0) {
    showChartNotice('chart-genre-heatmap', 'Tidak ada fitur audio numerik yang dipilih.');
    return;
  }

  const metric = geState.heatmapMetric;
  const sortFeat = hasColumn(geState.heatmapSortFeature) ? geState.heatmapSortFeature : features[0];
  let items = [...AppState.filteredStats.genreStats];

  items.sort((a, b) => (b[metric][sortFeat] ?? 0) - (a[metric][sortFeat] ?? 0));
  if (geState.heatmapTopN > 0 && items.length > geState.heatmapTopN) {
    items = items.slice(0, geState.heatmapTopN);
  }

  // Reverse so highest appears at top row of heatmap
  const rows = [...items].reverse();
  const zMatrix = rows.map((g) => features.map((f) => Number((g[metric][f] ?? 0).toFixed(3))));

  const trace = {
    type: 'heatmap',
    x: features,
    y: rows.map((g) => g.genre),
    z: zMatrix,
    zmin: 0,
    zmax: 1,
    text: zMatrix.map((row) => row.map((v) => v.toFixed(2))),
    texttemplate: '%{text}',
    textfont: { size: 10 },
    customdata: rows.map((g) => features.map(() => [g.genreIdx, g.count])),
    colorscale: [
      [0.0, '#F8FAFC'],
      [0.25, '#A7F3D0'],
      [0.5, '#14B8A6'],
      [0.75, '#0284C7'],
      [1.0, '#3730A3'],
    ],
    colorbar: {
      title: { text: `${metric === 'mean' ? 'Mean' : 'Median'} (0–1)`, font: { color: '#5B6D63', size: 11 } },
      tickfont: { color: '#5B6D63', size: 10 },
      outlinecolor: '#D5E2DA',
    },
    hovertemplate:
      '<b>%{y}</b> · %{x}<br>' +
      `${metric === 'mean' ? 'Mean' : 'Median'}: <b>%{z:.3f}</b> (n=%{customdata[1]:,})<extra></extra>`,
  };

  const chartHeight = Math.max(400, rows.length * 25 + 80);
  const container = document.getElementById('chart-genre-heatmap');
  container.style.height = `${chartHeight}px`;

  const plotEl = await renderPlot('chart-genre-heatmap', [trace], {
    height: chartHeight,
    margin: { t: 12, r: 24, b: 56, l: 120 },
    xaxis: { title: { text: '' }, side: 'bottom', autorange: true },
    yaxis: { title: { text: '' }, dtick: 1, autorange: true },
  });

  if (plotEl) {
    plotEl.removeAllListeners?.('plotly_click');
    plotEl.on('plotly_click', (data) => {
      const pt = data.points?.[0];
      if (!pt || !pt.customdata) return;
      selectGenreForDetail(pt.customdata[0]);
    });
  }
}

async function renderGenreRadar() {
  const geState = AppState.pageState.genreExplorer;
  const features = AUDIO_FEATURES_UNIT.filter((f) => hasColumn(f));

  if (features.length < 3) {
    showChartNotice('chart-genre-radar', 'Minimal 3 fitur audio skala 0–1 dibutuhkan untuk Radar Chart.');
    return;
  }

  if (geState.radarGenres.length === 0) {
    showChartNotice('chart-genre-radar', 'Pilih 1 hingga 3 genre di atas untuk membandingkan profil audio.');
    return;
  }

  const metric = geState.radarMetric;
  const genreMap = AppState.filteredStats.genreStatsMap;
  const seriesList = geState.radarGenres
    .map((gIdx, idx) => {
      const stat = genreMap.get(gIdx);
      if (!stat) return null;
      return {
        name: `${stat.genre} (${metric})`,
        color: CHART_PALETTE[idx % CHART_PALETTE.length],
        values: features.map((f) => Number((stat[metric][f] ?? 0).toFixed(4))),
      };
    })
    .filter(Boolean);

  if (seriesList.length === 0) {
    showChartNotice('chart-genre-radar', 'Genre terpilih tidak memiliki lagu pada filter aktif.');
    return;
  }

  await renderRadarChart('chart-genre-radar', seriesList, features);
}

async function renderFeatureBar() {
  const geState = AppState.pageState.genreExplorer;
  const feature = geState.barFeature;
  if (!hasColumn(feature)) {
    showChartNotice('chart-genre-feature-bar', `Fitur ${feature} tidak tersedia.`);
    return;
  }

  const metric = geState.barMetric;
  let items = [...AppState.filteredStats.genreStats];
  items.sort((a, b) => {
    const va = a[metric][feature] ?? 0;
    const vb = b[metric][feature] ?? 0;
    return geState.barSort === 'desc' ? vb - va : va - vb;
  });

  if (geState.barTopN > 0 && items.length > geState.barTopN) {
    items = items.slice(0, geState.barTopN);
  }

  const plotItems = [...items].reverse();
  const detailIdx = geState.detailGenreIdx;
  const values = plotItems.map((g) => Number((g[metric][feature] ?? 0).toFixed(4)));
  const minVal = Math.min(0, ...values);
  const maxVal = Math.max(0, ...values);
  const decimals = feature === 'tempo' || feature === 'popularity' || feature === 'loudness' ? 1 : 2;

  const trace = {
    type: 'bar',
    orientation: 'h',
    x: values,
    y: plotItems.map((g) => g.genre),
    text: values.map((v) => v.toFixed(decimals)),
    textposition: 'outside',
    textfont: { size: 11, color: '#5B6D63' },
    cliponaxis: false,
    customdata: plotItems.map((g) => [g.genreIdx, g.count]),
    marker: {
      color: plotItems.map((g, idx) => CHART_PALETTE[(plotItems.length - 1 - idx) % CHART_PALETTE.length]),
      line: {
        color: plotItems.map((g) => (g.genreIdx === detailIdx ? '#14221B' : 'rgba(0,0,0,0)')),
        width: plotItems.map((g) => (g.genreIdx === detailIdx ? 2 : 0)),
      },
    },
    hovertemplate:
      `<b>%{y}</b><br>${feature}: <b>%{x}</b> (n=%{customdata[1]:,})<extra></extra>`,
  };

  const chartHeight = Math.max(360, plotItems.length * 25 + 68);
  const container = document.getElementById('chart-genre-feature-bar');
  container.style.height = `${chartHeight}px`;

  const span = maxVal - minVal || 1;
  const plotEl = await renderPlot('chart-genre-feature-bar', [trace], {
    height: chartHeight,
    margin: { t: 10, r: 50, b: 42, l: 120 },
    xaxis: {
      title: { text: `${feature} (${metric})` },
      range: minVal < 0 ? [minVal - span * 0.16, Math.max(0, maxVal + span * 0.08)] : [0, maxVal * 1.16],
    },
    yaxis: { title: { text: '' }, dtick: 1, autorange: true },
  });

  if (plotEl) {
    plotEl.removeAllListeners?.('plotly_click');
    plotEl.on('plotly_click', (data) => {
      const pt = data.points?.[0];
      if (!pt || !pt.customdata) return;
      selectGenreForDetail(pt.customdata[0]);
    });
  }
}

function selectGenreForDetail(genreIdx) {
  AppState.pageState.genreExplorer.detailGenreIdx = genreIdx;
  const select = document.getElementById('ge-detail-genre-select');
  if (select) select.value = String(genreIdx);
  renderGenreDetailPanel();
  renderFeatureBar(); // Refresh highlight bar
}

function renderGenreDetailPanel() {
  const geState = AppState.pageState.genreExplorer;
  const genreIdx = geState.detailGenreIdx;
  const stat = AppState.filteredStats.genreStatsMap.get(genreIdx);

  const statsRow = document.getElementById('ge-detail-stats');
  const tracksListEl = document.getElementById('ge-detail-top-tracks');

  if (!stat) {
    statsRow.innerHTML = '<p style="color:var(--text-secondary);">Pilih genre untuk melihat ringkasan detail.</p>';
    tracksListEl.innerHTML = '';
    return;
  }

  const avgPop = stat.mean.popularity != null ? stat.mean.popularity.toFixed(1) : '—';
  const medPop = stat.median.popularity != null ? stat.median.popularity.toFixed(1) : '—';
  const avgTempo = stat.mean.tempo != null ? `${stat.mean.tempo.toFixed(1)} BPM` : '—';
  const avgLoud = stat.mean.loudness != null ? `${stat.mean.loudness.toFixed(2)} dBFS` : '—';
  const avgDur =
    stat.mean.duration_minutes != null ? formatDurationMs(stat.mean.duration_minutes * 60000) : '—';

  statsRow.innerHTML = `
    <div class="detail-stat-box">
      <div class="detail-stat-label">Tracks (Filtered)</div>
      <div class="detail-stat-value num-tabular">${formatNumber(stat.count)}</div>
    </div>
    <div class="detail-stat-box">
      <div class="detail-stat-label">Popularity (Mean / Med)</div>
      <div class="detail-stat-value num-tabular">${avgPop} / ${medPop}</div>
    </div>
    <div class="detail-stat-box">
      <div class="detail-stat-label">Explicit %</div>
      <div class="detail-stat-value num-tabular">${stat.explicitPct.toFixed(1)}%</div>
    </div>
    <div class="detail-stat-box">
      <div class="detail-stat-label">Mean Tempo</div>
      <div class="detail-stat-value num-tabular">${avgTempo}</div>
    </div>
    <div class="detail-stat-box">
      <div class="detail-stat-label">Mean Loudness</div>
      <div class="detail-stat-value num-tabular">${avgLoud}</div>
    </div>
    <div class="detail-stat-box">
      <div class="detail-stat-label">Mean Duration</div>
      <div class="detail-stat-value num-tabular">${avgDur}</div>
    </div>
  `;

  // Top 5 tracks in this genre within active filteredIndices
  const cols = AppState.columns;
  const genreIdxArr = cols.genre_idx;
  const popArr = cols.popularity;
  const indices = AppState.filteredIndices;

  const matching = [];
  for (let i = 0; i < indices.length; i++) {
    const rowIdx = indices[i];
    if (genreIdxArr[rowIdx] === genreIdx) {
      matching.push(rowIdx);
    }
  }
  if (hasColumn('popularity')) {
    matching.sort((a, b) => popArr[b] - popArr[a]);
  }
  const top5 = matching.slice(0, 5);

  if (top5.length === 0) {
    tracksListEl.innerHTML = '';
    return;
  }

  tracksListEl.innerHTML = `
    <div style="font-size:12px;font-weight:600;color:var(--text-secondary);margin-bottom:8px;">
      Top 5 · ${escapeHtml(stat.genre)}
    </div>
    <div class="table-scroll">
      <table class="data-table" style="min-width:520px;">
        <thead>
          <tr>
            <th>Track Name</th>
            <th>Artist(s)</th>
            <th>Popularity</th>
            <th>Tempo</th>
            <th>Duration</th>
          </tr>
        </thead>
        <tbody>
          ${top5
            .map((rowIdx) => {
              const title = cols.track_name ? cols.track_name[rowIdx] : 'Untitled';
              const artist = cols.artists ? cols.artists[rowIdx] : '—';
              const pop = cols.popularity ? cols.popularity[rowIdx] : '—';
              const tempo = cols.tempo ? cols.tempo[rowIdx].toFixed(1) : '—';
              const dur = cols.duration_ms ? formatDurationMs(cols.duration_ms[rowIdx]) : '—';
              return `<tr data-row-idx="${rowIdx}">
                <td class="track-cell-title">${escapeHtml(title)}</td>
                <td class="track-cell-artist">${escapeHtml(artist)}</td>
                <td class="num-tabular"><strong>${pop}</strong></td>
                <td class="num-tabular">${tempo}</td>
                <td class="num-tabular">${dur}</td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  tracksListEl.querySelectorAll('tr[data-row-idx]').forEach((tr) => {
    tr.addEventListener('click', () => {
      if (openTrackModalFn) openTrackModalFn(Number(tr.dataset.rowIdx));
    });
  });
}
