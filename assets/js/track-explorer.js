/**
 * SOUNDSTATS — Page 4: Track Explorer
 */

import {
  AppState,
  formatDurationMs,
  formatNumber,
  hasColumn,
} from './data-state.js';
import { escapeHtml } from './charts.js';

let initialized = false;
let openTrackModalFn = null;
let matchedRowIndices = [];
let searchDebounce = null;

export function configureTrackExplorerHooks({ openTrackModal }) {
  openTrackModalFn = openTrackModal;
}

export function initTrackExplorer() {
  if (initialized) return;
  initialized = true;

  const searchInput = document.getElementById('te-search-input');
  const tempoMin = document.getElementById('te-tempo-min');
  const tempoMax = document.getElementById('te-tempo-max');
  const durMin = document.getElementById('te-dur-min');
  const durMax = document.getElementById('te-dur-max');
  const energyMin = document.getElementById('te-energy-min');
  const energyMax = document.getElementById('te-energy-max');
  const danceMin = document.getElementById('te-dance-min');
  const danceMax = document.getElementById('te-dance-max');
  const pageSizeSelect = document.getElementById('te-page-size');
  const resetLocalBtn = document.getElementById('te-reset-local-btn');
  const prevBtn = document.getElementById('te-prev-page');
  const nextBtn = document.getElementById('te-next-page');
  const tableHead = document.getElementById('te-table-head');
  const tableBody = document.getElementById('te-table-body');

  searchInput.addEventListener('input', () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
      AppState.pageState.trackExplorer.search = searchInput.value.trim().toLowerCase();
      AppState.pageState.trackExplorer.page = 1;
      applyLocalTrackFiltersAndRender();
    }, 150);
  });

  function bindRangePair(minEl, maxEl, stateMinKey, stateMaxKey) {
    const handler = () => {
      const te = AppState.pageState.trackExplorer;
      let a = Number(minEl.value);
      let b = Number(maxEl.value);
      if (Number.isNaN(a)) a = Number(minEl.min);
      if (Number.isNaN(b)) b = Number(maxEl.max);
      if (a > b) [a, b] = [b, a];
      te[stateMinKey] = a;
      te[stateMaxKey] = b;
      te.page = 1;
      applyLocalTrackFiltersAndRender();
    };
    minEl.addEventListener('change', handler);
    maxEl.addEventListener('change', handler);
  }

  bindRangePair(tempoMin, tempoMax, 'tempoMin', 'tempoMax');
  bindRangePair(durMin, durMax, 'durationMin', 'durationMax');
  bindRangePair(energyMin, energyMax, 'energyMin', 'energyMax');
  bindRangePair(danceMin, danceMax, 'danceabilityMin', 'danceabilityMax');

  pageSizeSelect.addEventListener('change', () => {
    AppState.pageState.trackExplorer.pageSize = Number(pageSizeSelect.value);
    AppState.pageState.trackExplorer.page = 1;
    renderTablePage();
  });

  resetLocalBtn.addEventListener('click', () => {
    resetLocalTrackFilters();
    syncLocalFilterInputs();
    applyLocalTrackFiltersAndRender();
  });

  document.getElementById('te-empty-reset-local-btn')?.addEventListener('click', () => {
    resetLocalTrackFilters();
    syncLocalFilterInputs();
    applyLocalTrackFiltersAndRender();
  });

  prevBtn.addEventListener('click', () => {
    if (AppState.pageState.trackExplorer.page > 1) {
      AppState.pageState.trackExplorer.page -= 1;
      renderTablePage();
    }
  });

  nextBtn.addEventListener('click', () => {
    const te = AppState.pageState.trackExplorer;
    const totalPages = Math.max(1, Math.ceil(matchedRowIndices.length / te.pageSize));
    if (te.page < totalPages) {
      te.page += 1;
      renderTablePage();
    }
  });

  tableHead.addEventListener('click', (event) => {
    const th = event.target.closest('th[data-sort-key]');
    if (!th) return;
    const key = th.dataset.sortKey;
    const te = AppState.pageState.trackExplorer;
    if (te.sortBy === key) {
      te.sortDir = te.sortDir === 'desc' ? 'asc' : 'desc';
    } else {
      te.sortBy = key;
      te.sortDir = key === 'track_name' || key === 'artists' ? 'asc' : 'desc';
    }
    te.page = 1;
    sortMatchedRows();
    renderTableHeader();
    renderTablePage();
  });

  tableBody.addEventListener('click', (event) => {
    const tr = event.target.closest('tr[data-row-idx]');
    if (!tr) return;
    if (openTrackModalFn) openTrackModalFn(Number(tr.dataset.rowIdx));
  });
}

function resetLocalTrackFilters() {
  const tempoB = AppState.bounds.tempo || { min: 0, max: 250 };
  const durB = AppState.bounds.duration_minutes || { min: 0, max: 90 };
  const te = AppState.pageState.trackExplorer;
  te.search = '';
  te.tempoMin = Math.floor(tempoB.min);
  te.tempoMax = Math.ceil(tempoB.max);
  te.durationMin = Number(durB.min.toFixed(1));
  te.durationMax = Number((Math.ceil(durB.max * 10) / 10).toFixed(1));
  te.energyMin = 0;
  te.energyMax = 1;
  te.danceabilityMin = 0;
  te.danceabilityMax = 1;
  te.page = 1;
}

function syncLocalFilterInputs() {
  const te = AppState.pageState.trackExplorer;
  document.getElementById('te-search-input').value = te.search;

  const tempoWrap = document.getElementById('te-tempo-group');
  const durWrap = document.getElementById('te-duration-group');
  const energyWrap = document.getElementById('te-energy-group');
  const danceWrap = document.getElementById('te-dance-group');

  tempoWrap.classList.toggle('hidden', !hasColumn('tempo'));
  durWrap.classList.toggle('hidden', !hasColumn('duration_minutes'));
  energyWrap.classList.toggle('hidden', !hasColumn('energy'));
  danceWrap.classList.toggle('hidden', !hasColumn('danceability'));

  const tempoB = AppState.bounds.tempo || { min: 0, max: 250 };
  const tempoMin = document.getElementById('te-tempo-min');
  const tempoMax = document.getElementById('te-tempo-max');
  tempoMin.min = Math.floor(tempoB.min);
  tempoMin.max = Math.ceil(tempoB.max);
  tempoMax.min = Math.floor(tempoB.min);
  tempoMax.max = Math.ceil(tempoB.max);
  tempoMin.value = te.tempoMin;
  tempoMax.value = te.tempoMax;

  const durB = AppState.bounds.duration_minutes || { min: 0, max: 90 };
  const durMin = document.getElementById('te-dur-min');
  const durMax = document.getElementById('te-dur-max');
  durMin.min = 0;
  durMin.max = Math.ceil(durB.max);
  durMax.min = 0;
  durMax.max = Math.ceil(durB.max);
  durMin.value = te.durationMin;
  durMax.value = te.durationMax;

  document.getElementById('te-energy-min').value = te.energyMin;
  document.getElementById('te-energy-max').value = te.energyMax;
  document.getElementById('te-dance-min').value = te.danceabilityMin;
  document.getElementById('te-dance-max').value = te.danceabilityMax;
  document.getElementById('te-page-size').value = String(te.pageSize);
}

export function renderTrackExplorer() {
  if (!AppState.loaded) return;
  initTrackExplorer();
  syncLocalFilterInputs();
  applyLocalTrackFiltersAndRender();
  AppState.dirtyPages.delete('track-explorer');
}

function getVisibleColumns() {
  const defs = [
    { key: 'track_name', label: 'Track Name', sortable: true, req: 'track_name' },
    { key: 'artists', label: 'Artist(s)', sortable: true, req: 'artists' },
    { key: 'track_genre', label: 'Genre', sortable: true, req: 'track_genre' },
    { key: 'popularity', label: 'Popularity', sortable: true, req: 'popularity' },
    { key: 'tempo', label: 'Tempo (BPM)', sortable: true, req: 'tempo' },
    { key: 'duration_ms', label: 'Duration', sortable: true, req: 'duration_ms' },
    { key: 'energy', label: 'Energy', sortable: true, req: 'energy' },
    { key: 'danceability', label: 'Danceability', sortable: true, req: 'danceability' },
    { key: 'explicit', label: 'Explicit', sortable: false, req: 'explicit' },
  ];
  return defs.filter((d) => hasColumn(d.req));
}

function applyLocalTrackFiltersAndRender() {
  const te = AppState.pageState.trackExplorer;
  const indices = AppState.filteredIndices;
  const cols = AppState.columns;
  const query = te.search;

  const hasSearch = query.length > 0;
  const hasTempo = hasColumn('tempo');
  const hasDur = hasColumn('duration_minutes');
  const hasEnergy = hasColumn('energy');
  const hasDance = hasColumn('danceability');

  const trackLower = AppState.searchCache.trackNameLower;
  const artistLower = AppState.searchCache.artistsLower;
  const tempoArr = cols.tempo;
  const durArr = cols.duration_minutes;
  const energyArr = cols.energy;
  const danceArr = cols.danceability;

  const tempoB = AppState.bounds.tempo || { min: 0, max: 250 };
  const durB = AppState.bounds.duration_minutes || { min: 0, max: 90 };
  const filterTempo = hasTempo && (te.tempoMin > Math.floor(tempoB.min) || te.tempoMax < Math.ceil(tempoB.max));
  const filterDur = hasDur && (te.durationMin > durB.min || te.durationMax < Math.ceil(durB.max));
  const filterEnergy = hasEnergy && (te.energyMin > 0 || te.energyMax < 1);
  const filterDance = hasDance && (te.danceabilityMin > 0 || te.danceabilityMax < 1);

  if (!hasSearch && !filterTempo && !filterDur && !filterEnergy && !filterDance) {
    matchedRowIndices = Array.from(indices);
  } else {
    const res = [];
    for (let k = 0; k < indices.length; k++) {
      const i = indices[k];
      if (hasSearch) {
        if (!trackLower[i].includes(query) && !artistLower[i].includes(query)) continue;
      }
      if (filterTempo) {
        const t = tempoArr[i];
        if (t < te.tempoMin || t > te.tempoMax) continue;
      }
      if (filterDur) {
        const d = durArr[i];
        if (d < te.durationMin || d > te.durationMax) continue;
      }
      if (filterEnergy) {
        const e = energyArr[i];
        if (e < te.energyMin || e > te.energyMax) continue;
      }
      if (filterDance) {
        const dc = danceArr[i];
        if (dc < te.danceabilityMin || dc > te.danceabilityMax) continue;
      }
      res.push(i);
    }
    matchedRowIndices = res;
  }

  sortMatchedRows();
  renderTableHeader();
  renderTablePage();
}

function sortMatchedRows() {
  const te = AppState.pageState.trackExplorer;
  const cols = AppState.columns;
  const visibleCols = getVisibleColumns();
  if (!visibleCols.some((c) => c.key === te.sortBy)) {
    te.sortBy = visibleCols[0]?.key || 'track_name';
  }

  const key = te.sortBy;
  const dir = te.sortDir === 'asc' ? 1 : -1;

  if (key === 'track_name') {
    const arr = AppState.searchCache.trackNameLower;
    matchedRowIndices.sort((a, b) => arr[a].localeCompare(arr[b]) * dir);
  } else if (key === 'artists') {
    const arr = AppState.searchCache.artistsLower;
    matchedRowIndices.sort((a, b) => arr[a].localeCompare(arr[b]) * dir);
  } else if (key === 'track_genre') {
    const arr = cols.genre_idx;
    matchedRowIndices.sort((a, b) => (arr[a] - arr[b]) * dir);
  } else if (cols[key]) {
    const arr = cols[key];
    matchedRowIndices.sort((a, b) => (arr[a] - arr[b]) * dir);
  }
}

function renderTableHeader() {
  const headEl = document.getElementById('te-table-head');
  const te = AppState.pageState.trackExplorer;
  const visibleCols = getVisibleColumns();

  headEl.innerHTML = `<tr>
    ${visibleCols
      .map((col) => {
        if (!col.sortable) {
          return `<th>${escapeHtml(col.label)}</th>`;
        }
        const isSorted = te.sortBy === col.key;
        const arrow = isSorted ? (te.sortDir === 'asc' ? ' ▲' : ' ▼') : ' ⇅';
        return `<th class="is-sortable ${isSorted ? 'is-sorted' : ''}" data-sort-key="${col.key}">
          ${escapeHtml(col.label)}<span style="font-size:10px;opacity:${isSorted ? '1' : '0.45'};">${arrow}</span>
        </th>`;
      })
      .join('')}
  </tr>`;
}

function renderTablePage() {
  const te = AppState.pageState.trackExplorer;
  const total = matchedRowIndices.length;
  const totalPages = Math.max(1, Math.ceil(total / te.pageSize));
  if (te.page > totalPages) te.page = totalPages;

  const start = (te.page - 1) * te.pageSize;
  const end = Math.min(total, start + te.pageSize);
  const pageRows = matchedRowIndices.slice(start, end);

  const matchCountEl = document.getElementById('te-match-count');
  matchCountEl.textContent = `${formatNumber(total)} lagu`;

  const emptyEl = document.getElementById('te-empty-state');
  const tableWrap = document.getElementById('te-table-wrapper');
  const bodyEl = document.getElementById('te-table-body');

  if (total === 0) {
    emptyEl.classList.remove('hidden');
    tableWrap.classList.add('hidden');
    return;
  }
  emptyEl.classList.add('hidden');
  tableWrap.classList.remove('hidden');

  const cols = AppState.columns;
  const visibleCols = getVisibleColumns();

  bodyEl.innerHTML = pageRows
    .map((rowIdx) => {
      const cells = visibleCols
        .map((col) => {
          switch (col.key) {
            case 'track_name':
              return `<td class="track-cell-title" title="${escapeHtml(cols.track_name[rowIdx])}">${escapeHtml(cols.track_name[rowIdx])}</td>`;
            case 'artists':
              return `<td class="track-cell-artist" title="${escapeHtml(cols.artists[rowIdx])}">${escapeHtml(cols.artists[rowIdx])}</td>`;
            case 'track_genre':
              return `<td><span class="badge badge-genre">${escapeHtml(AppState.genres[cols.genre_idx[rowIdx]])}</span></td>`;
            case 'popularity': {
              const p = cols.popularity[rowIdx];
              return `<td class="num-tabular"><strong>${p}</strong></td>`;
            }
            case 'tempo':
              return `<td class="num-tabular">${cols.tempo[rowIdx].toFixed(1)}</td>`;
            case 'duration_ms':
              return `<td class="num-tabular">${formatDurationMs(cols.duration_ms[rowIdx])}</td>`;
            case 'energy':
              return `<td class="num-tabular">${cols.energy[rowIdx].toFixed(3)}</td>`;
            case 'danceability':
              return `<td class="num-tabular">${cols.danceability[rowIdx].toFixed(3)}</td>`;
            case 'explicit':
              return cols.explicit[rowIdx] === 1
                ? '<td><span class="badge badge-explicit">Explicit</span></td>'
                : '<td><span class="badge">Clean</span></td>';
            default:
              return '<td>—</td>';
          }
        })
        .join('');
      return `<tr data-row-idx="${rowIdx}">${cells}</tr>`;
    })
    .join('');

  document.getElementById('te-page-info').textContent =
    `${formatNumber(start + 1)}–${formatNumber(end)} dari ${formatNumber(total)}`;
  document.getElementById('te-prev-page').disabled = te.page <= 1;
  document.getElementById('te-next-page').disabled = te.page >= totalPages;
}
