/**
 * SOUNDSTATS — Main Application Controller
 * Coordinates initial dataset loading, page navigation, modal workflows,
 * empty/error recovery states, and lazy per-page rendering.
 */

import {
  AppState,
  AUDIO_FEATURES_UNIT,
  formatDurationMs,
  formatNumber,
  getTrackRecord,
  hasColumn,
  KEY_LABELS,
  resetGlobalFilters,
  setDataset,
  subscribeState,
} from './data-state.js';
import { DatasetNotFoundError, loadDefaultDataset, parseCsvFile } from './data-loader.js';
import { escapeHtml, isPlotlyReady, renderRadarChart, resizePlotsIn, showChartNotice } from './charts.js';
import { initGlobalFilterBar, syncGlobalFilterUI } from './filters.js';
import { renderDiscover } from './discover.js';
import { configureGenreExplorerHooks, renderGenreExplorer } from './genre-explorer.js';
import { configurePopularityLabHooks, renderPopularityLab } from './popularity-lab.js';
import { configureTrackExplorerHooks, renderTrackExplorer } from './track-explorer.js';

const PAGE_META = {
  discover: { titleMain: 'Discover', titleMuted: 'Overview' },
  'genre-explorer': { titleMain: 'Genre Explorer', titleMuted: 'Audio Profiles' },
  'popularity-lab': { titleMain: 'Popularity Lab', titleMuted: 'Feature Relations' },
  'track-explorer': { titleMain: 'Track Explorer', titleMuted: 'Lookup' },
};

function showLoading(visible, message = 'Memuat dataset...', pct = 15) {
  const overlay = document.getElementById('loading-overlay');
  const msgEl = document.getElementById('loading-message');
  const fillEl = document.getElementById('loading-progress-fill');
  overlay.classList.toggle('is-visible', visible);
  if (msgEl) msgEl.textContent = message;
  if (fillEl) fillEl.style.width = `${pct}%`;
}

function showSetupEmptyState(title, message, isError = false) {
  const emptyWrap = document.getElementById('app-setup-state');
  const viewsWrap = document.getElementById('app-views-container');
  const globalBar = document.getElementById('global-filter-bar');

  emptyWrap.classList.remove('hidden');
  viewsWrap.classList.add('hidden');
  globalBar.classList.add('hidden');

  document.getElementById('setup-state-title').textContent = title;
  document.getElementById('setup-state-message').textContent = message;
  const banner = document.getElementById('setup-state-banner');
  if (banner) {
    banner.classList.toggle('is-error', isError);
    banner.classList.toggle('is-warn', !isError);
  }
}

function hideSetupEmptyState() {
  document.getElementById('app-setup-state').classList.add('hidden');
  document.getElementById('app-views-container').classList.remove('hidden');
}

function navigateToPage(pageId) {
  const validPage = PAGE_META[pageId] ? pageId : 'discover';
  AppState.activePage = validPage;

  if (window.location.hash !== `#${validPage}`) {
    history.replaceState(null, '', `#${validPage}`);
  }

  // Update both Headbar pill nav & Left Floating Icon-Rail active state
  document.querySelectorAll('[data-page]').forEach((link) => {
    const active = link.dataset.page === validPage;
    link.classList.toggle('is-active', active);
    link.setAttribute('aria-current', active ? 'page' : 'false');
  });

  // Update header text
  const meta = PAGE_META[validPage];
  document.getElementById('page-title').innerHTML = `${escapeHtml(meta.titleMain)} <span class="page-title-muted">${escapeHtml(meta.titleMuted)}</span>`;

  // Toggle view sections
  document.querySelectorAll('.view-section').forEach((sec) => {
    sec.classList.toggle('is-active', sec.id === `view-${validPage}`);
  });

  // Close mobile sidebar drawer if open
  closeMobileSidebar();

  if (AppState.loaded) {
    renderActivePage();
  }
}

function renderActivePage() {
  if (!AppState.loaded) return;
  const page = AppState.activePage;

  if (AppState.dirtyPages.has(page)) {
    if (page === 'discover') renderDiscover();
    else if (page === 'genre-explorer') renderGenreExplorer();
    else if (page === 'popularity-lab') renderPopularityLab();
    else if (page === 'track-explorer') renderTrackExplorer();
  }

  requestAnimationFrame(() => {
    const activeSection = document.getElementById(`view-${page}`);
    resizePlotsIn(activeSection);
  });
}

function openMobileSidebar() {
  document.getElementById('sidebar').classList.add('is-open');
  document.getElementById('sidebar-backdrop').classList.add('is-open');
}

function closeMobileSidebar() {
  document.getElementById('sidebar').classList.remove('is-open');
  document.getElementById('sidebar-backdrop').classList.remove('is-open');
}

export async function openTrackModal(rowIdx) {
  const track = getTrackRecord(rowIdx);
  const modal = document.getElementById('track-detail-modal');

  document.getElementById('tm-track-title').textContent = track.track_name;
  document.getElementById('tm-track-artist').textContent = `${track.artists} · Album: ${track.album_name}`;

  const keyLabel =
    track.key != null && track.key >= 0 && track.key < KEY_LABELS.length
      ? `${KEY_LABELS[track.key]} (${track.key})`
      : track.key ?? '—';
  const modeLabel = track.mode === 1 ? 'Major (1)' : track.mode === 0 ? 'Minor (0)' : '—';
  const sigLabel = track.time_signature != null ? `${track.time_signature}/4` : '—';

  const kvItems = [
    ['Genre', track.track_genre],
    ['Popularity (0–100)', track.popularity ?? '—'],
    ['Duration', track.duration_ms != null ? `${formatDurationMs(track.duration_ms)} (${track.duration_minutes?.toFixed(2)} min)` : '—'],
    ['Explicit', track.explicit == null ? '—' : track.explicit ? 'Explicit' : 'Non-Explicit'],
    ['Tempo', track.tempo != null ? `${track.tempo.toFixed(1)} BPM` : '—'],
    ['Loudness', track.loudness != null ? `${track.loudness.toFixed(2)} dBFS` : '—'],
    ['Key / Mode', `${keyLabel} · ${modeLabel}`],
    ['Time Signature', sigLabel],
    ['Track ID', track.track_id],
    ['Source Row Index', formatNumber(track.source_row_index)],
  ];

  document.getElementById('tm-meta-grid').innerHTML = kvItems
    .map(
      ([label, val]) => `
      <div class="meta-kv-item">
        <div class="meta-kv-label">${escapeHtml(label)}</div>
        <div class="meta-kv-value num-tabular">${escapeHtml(val)}</div>
      </div>`
    )
    .join('');

  modal.classList.add('is-open');

  // Render Radar Chart of the track vs its genre baseline mean
  const features = AUDIO_FEATURES_UNIT.filter((f) => hasColumn(f));
  if (features.length < 3) {
    showChartNotice('tm-radar-chart', 'Fitur audio 0–1 tidak mencukupi untuk radar chart.');
    return;
  }

  const series = [
    {
      name: track.track_name,
      color: '#0E8345',
      values: features.map((f) => Number((track[f] ?? 0).toFixed(4))),
      fillAlpha: 0.22,
    },
  ];

  const genreBase = AppState.baselineStats?.genreStatsMap?.get(track.genreIdx);
  if (genreBase) {
    series.push({
      name: `Mean genre: ${track.track_genre}`,
      color: '#0284C7',
      values: features.map((f) => Number((genreBase.mean[f] ?? 0).toFixed(4))),
      fillAlpha: 0.1,
      dash: 'dash',
    });
  }

  await renderRadarChart('tm-radar-chart', series, features);
}

function toggleFilterPanel() {
  const bar = document.getElementById('global-filter-bar');
  const btn = document.getElementById('toggle-filter-btn');
  if (!bar) return;
  const isHidden = bar.classList.toggle('hidden');
  if (btn) {
    btn.setAttribute('aria-expanded', String(!isHidden));
    btn.classList.toggle('btn-primary', !isHidden);
    btn.classList.toggle('btn-outline', isHidden);
  }
}

function wireModalsAndUploads() {
  // Close modals
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.closeModal;
      document.getElementById(targetId)?.classList.remove('is-open');
    });
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) {
        backdrop.classList.remove('is-open');
      }
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop.is-open').forEach((m) => m.classList.remove('is-open'));
    }
  });

  // Headbar search shortcut + filter panel toggles
  document.getElementById('headbar-search-btn')?.addEventListener('click', () => {
    navigateToPage('track-explorer');
    requestAnimationFrame(() => document.getElementById('te-search-input')?.focus());
  });
  document.getElementById('toggle-filter-btn')?.addEventListener('click', toggleFilterPanel);
  document.getElementById('rail-focus-filters-btn')?.addEventListener('click', toggleFilterPanel);
  document.getElementById('rail-reset-filters-btn')?.addEventListener('click', () => {
    resetGlobalFilters();
  });

  // Fallback CSV upload (only triggered from missing-dataset empty state)
  const fileInput = document.getElementById('csv-upload-input');
  document.getElementById('setup-upload-csv-btn')?.addEventListener('click', () => fileInput.click());
  document.getElementById('setup-retry-btn')?.addEventListener('click', () => bootDatasetLoad());

  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    showLoading(true, `Memproses CSV: ${file.name}...`, 25);
    try {
      const result = await parseCsvFile(file, (pct, msg) => showLoading(true, msg, pct));
      hideSetupEmptyState();
      setDataset(result.dataset, result.sourceType, result.sourceLabel, null);
    } catch (err) {
      showSetupEmptyState('Gagal Memproses File CSV', err.message || String(err), true);
    } finally {
      showLoading(false);
      fileInput.value = '';
    }
  });

  // Reset buttons inside per-page empty states
  document.querySelectorAll('.js-reset-from-empty').forEach((btn) => {
    btn.addEventListener('click', () => resetGlobalFilters());
  });
}

async function bootDatasetLoad() {
  showLoading(true, 'Menghubungkan ke dataset Spotify Tracks...', 15);

  try {
    const result = await loadDefaultDataset((pct, msg) => showLoading(true, msg, pct));
    hideSetupEmptyState();
    setDataset(result.dataset, result.sourceType, result.sourceLabel, result.summary);
  } catch (err) {
    if (err instanceof DatasetNotFoundError) {
      showSetupEmptyState(
        'Dataset Spotify Tracks Belum Ditemukan',
        `${err.message} Anda dapat menjalankan preprocessing Python untuk menghasilkan data/processed/tracks_columns.json atau mengunggah file CSV dataset secara langsung.`,
        false
      );
    } else {
      showSetupEmptyState('Gagal Memuat Dataset', err.message || String(err), true);
    }
  } finally {
    showLoading(false);
  }
}

function initApp() {
  // Check CDN libraries
  const cdnAlerts = document.getElementById('cdn-warning-banner');
  const missingLibs = [];
  if (!isPlotlyReady()) missingLibs.push('Plotly.js');
  if (typeof window.Papa === 'undefined') missingLibs.push('Papa Parse');
  if (missingLibs.length > 0 && cdnAlerts) {
    cdnAlerts.classList.remove('hidden');
    document.getElementById('cdn-warning-text').textContent =
      `Peringatan CDN: Library ${missingLibs.join(' & ')} gagal dimuat dari CDN. Beberapa grafik interaktif atau upload CSV mungkin tidak berfungsi hingga koneksi pulih.`;
  }

  initGlobalFilterBar();

  configureGenreExplorerHooks({ openTrackModal, navigateToPage });
  configurePopularityLabHooks({ openTrackModal });
  configureTrackExplorerHooks({ openTrackModal });

  wireModalsAndUploads();

  // Navigation listeners (both Headbar pill links & Left Floating Rail icons)
  document.querySelectorAll('[data-page]').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      navigateToPage(link.dataset.page);
    });
  });

  document.getElementById('mobile-menu-btn').addEventListener('click', openMobileSidebar);
  document.getElementById('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

  window.addEventListener('hashchange', () => {
    const hashPage = window.location.hash.replace('#', '');
    if (PAGE_META[hashPage] && hashPage !== AppState.activePage) {
      navigateToPage(hashPage);
    }
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const activeSection = document.getElementById(`view-${AppState.activePage}`);
      resizePlotsIn(activeSection);
    }, 150);
  });

  subscribeState(() => {
    syncGlobalFilterUI();
    renderActivePage();
  });

  // Initial route from URL hash
  const initialHash = window.location.hash.replace('#', '');
  navigateToPage(PAGE_META[initialHash] ? initialHash : 'discover');

  bootDatasetLoad();
}

document.addEventListener('DOMContentLoaded', initApp);
