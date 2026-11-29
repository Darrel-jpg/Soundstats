/**
 * SOUNDSTATS — Global Filter Bar & Reusable Searchable Multi-Select Widget
 */

import {
  AppState,
  formatNumber,
  hasColumn,
  isGlobalFilterActive,
  recomputeGlobalFilter,
  resetGlobalFilters,
} from './data-state.js';
import { escapeHtml } from './charts.js';

let globalGenreWidget = null;
const openWidgets = new Set();

document.addEventListener('click', (event) => {
  for (const widget of openWidgets) {
    if (!widget.root.contains(event.target)) {
      widget.close();
    }
  }
});

/**
 * Create a searchable checkbox multi-select dropdown inside `container`.
 */
export function createSearchableMultiSelect({
  container,
  items = [],
  selectedSet,
  maxSelection = Infinity,
  emptyLabel = 'All items',
  pluralLabel = 'selected',
  onChange,
  onLimitHit,
}) {
  if (!container) return null;

  container.classList.add('multi-select');
  container.innerHTML = `
    <button type="button" class="multi-select-trigger" aria-expanded="false">
      <span class="multi-select-trigger-text"></span>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="6 9 12 15 18 9"></polyline>
      </svg>
    </button>
    <div class="multi-select-menu" role="listbox">
      <div class="multi-select-search">
        <input type="text" placeholder="Cari genre..." aria-label="Cari opsi" />
      </div>
      <div class="multi-select-actions">
        <span class="js-ms-status">0 selected</span>
        <div style="display:flex;gap:8px;">
          ${Number.isFinite(maxSelection) ? '' : '<button type="button" class="btn-link js-ms-all" style="color:var(--accent-secondary);font-size:12px;">All</button>'}
          <button type="button" class="btn-link js-ms-clear" style="color:var(--text-secondary);font-size:12px;">Clear</button>
        </div>
      </div>
      <div class="multi-select-list"></div>
    </div>
  `;

  const triggerBtn = container.querySelector('.multi-select-trigger');
  const triggerText = container.querySelector('.multi-select-trigger-text');
  const searchInput = container.querySelector('.multi-select-search input');
  const statusEl = container.querySelector('.js-ms-status');
  const listEl = container.querySelector('.multi-select-list');
  const clearBtn = container.querySelector('.js-ms-clear');
  const allBtn = container.querySelector('.js-ms-all');

  let currentItems = items;
  let currentSelected = selectedSet;

  const widget = {
    root: container,
    open() {
      for (const other of openWidgets) {
        if (other !== widget) other.close();
      }
      container.classList.add('is-open');
      triggerBtn.setAttribute('aria-expanded', 'true');
      openWidgets.add(widget);
      searchInput.focus();
    },
    close() {
      container.classList.remove('is-open');
      triggerBtn.setAttribute('aria-expanded', 'false');
      openWidgets.delete(widget);
    },
    setItems(newItems) {
      currentItems = newItems;
      renderList();
      updateTriggerLabel();
    },
    setSelected(newSet) {
      currentSelected = newSet;
      renderList();
      updateTriggerLabel();
    },
  };

  function updateTriggerLabel() {
    const count = currentSelected.size;
    if (count === 0) {
      triggerText.textContent = emptyLabel;
    } else if (count <= 2) {
      const names = currentItems
        .filter((it) => currentSelected.has(it.value))
        .map((it) => it.label);
      triggerText.textContent = names.join(', ') || `${count} ${pluralLabel}`;
    } else {
      triggerText.textContent = `${count} ${pluralLabel}`;
    }
    statusEl.textContent = Number.isFinite(maxSelection)
      ? `${count} / ${maxSelection} dipilih`
      : count === 0
      ? `Semua (${currentItems.length})`
      : `${count} dipilih`;
  }

  function renderList() {
    const query = searchInput.value.trim().toLowerCase();
    const filtered = query
      ? currentItems.filter((it) => it.label.toLowerCase().includes(query))
      : currentItems;

    if (filtered.length === 0) {
      listEl.innerHTML =
        '<div style="padding:12px;text-align:center;color:var(--text-muted);font-size:12px;">Tidak ada genre yang cocok.</div>';
      return;
    }

    const html = filtered
      .map((item) => {
        const checked = currentSelected.has(item.value) ? 'checked' : '';
        const meta = item.metaText ? `<span class="multi-select-count">${escapeHtml(item.metaText)}</span>` : '';
        return `
          <div class="multi-select-option">
            <label>
              <input type="checkbox" value="${escapeHtml(item.value)}" ${checked} />
              <span>${escapeHtml(item.label)}</span>
            </label>
            ${meta}
          </div>
        `;
      })
      .join('');
    listEl.innerHTML = html;
  }

  triggerBtn.addEventListener('click', () => {
    if (container.classList.contains('is-open')) {
      widget.close();
    } else {
      widget.open();
    }
  });

  searchInput.addEventListener('input', renderList);

  listEl.addEventListener('change', (event) => {
    const input = event.target;
    if (!input || input.type !== 'checkbox') return;
    const rawVal = input.value;
    const matchedItem = currentItems.find((it) => String(it.value) === rawVal);
    if (!matchedItem) return;

    if (input.checked) {
      if (currentSelected.size >= maxSelection) {
        input.checked = false;
        if (onLimitHit) onLimitHit(maxSelection);
        return;
      }
      currentSelected.add(matchedItem.value);
    } else {
      currentSelected.delete(matchedItem.value);
    }
    updateTriggerLabel();
    if (onChange) onChange(currentSelected);
  });

  clearBtn.addEventListener('click', () => {
    currentSelected.clear();
    renderList();
    updateTriggerLabel();
    if (onChange) onChange(currentSelected);
  });

  if (allBtn) {
    allBtn.addEventListener('click', () => {
      currentSelected.clear(); // Empty set = All genres in global filter semantics
      renderList();
      updateTriggerLabel();
      if (onChange) onChange(currentSelected);
    });
  }

  renderList();
  updateTriggerLabel();
  return widget;
}

function updateDualSliderFill(fillEl, minVal, maxVal, boundMin, boundMax) {
  if (!fillEl) return;
  const span = boundMax - boundMin || 1;
  const leftPct = ((minVal - boundMin) / span) * 100;
  const rightPct = ((maxVal - boundMin) / span) * 100;
  fillEl.style.left = `${Math.max(0, Math.min(100, leftPct))}%`;
  fillEl.style.width = `${Math.max(0, Math.min(100, rightPct - leftPct))}%`;
}

export function initGlobalFilterBar() {
  const genreContainer = document.getElementById('global-genre-multiselect');
  const popMinRange = document.getElementById('global-pop-min-range');
  const popMaxRange = document.getElementById('global-pop-max-range');
  const popMinNum = document.getElementById('global-pop-min-num');
  const popMaxNum = document.getElementById('global-pop-max-num');
  const popFill = document.getElementById('global-pop-fill');
  const explicitGroup = document.getElementById('global-explicit-segmented');
  const resetBtn = document.getElementById('global-reset-btn');

  globalGenreWidget = createSearchableMultiSelect({
    container: genreContainer,
    items: [],
    selectedSet: AppState.globalFilters.selectedGenres,
    emptyLabel: 'All genres',
    pluralLabel: 'genres',
    onChange: () => {
      recomputeGlobalFilter();
    },
  });

  function applyPopRange(minVal, maxVal) {
    const popBounds = AppState.bounds.popularity || { min: 0, max: 100 };
    const lo = Math.floor(popBounds.min);
    const hi = Math.ceil(popBounds.max);
    let cleanMin = Math.max(lo, Math.min(hi, Number(minVal) || 0));
    let cleanMax = Math.max(lo, Math.min(hi, Number(maxVal) || 100));
    if (cleanMin > cleanMax) {
      [cleanMin, cleanMax] = [cleanMax, cleanMin];
    }
    AppState.globalFilters.popularityMin = cleanMin;
    AppState.globalFilters.popularityMax = cleanMax;
    popMinRange.value = cleanMin;
    popMaxRange.value = cleanMax;
    popMinNum.value = cleanMin;
    popMaxNum.value = cleanMax;
    updateDualSliderFill(popFill, cleanMin, cleanMax, lo, hi);
    recomputeGlobalFilter();
  }

  let popTimer = null;
  function schedulePopRange(minVal, maxVal) {
    const popBounds = AppState.bounds.popularity || { min: 0, max: 100 };
    const lo = Math.floor(popBounds.min);
    const hi = Math.ceil(popBounds.max);
    let a = Number(minVal);
    let b = Number(maxVal);
    if (a > b) [a, b] = [b, a];
    popMinNum.value = a;
    popMaxNum.value = b;
    updateDualSliderFill(popFill, a, b, lo, hi);
    clearTimeout(popTimer);
    popTimer = setTimeout(() => applyPopRange(a, b), 90);
  }

  popMinRange.addEventListener('input', () => {
    schedulePopRange(popMinRange.value, popMaxRange.value);
  });
  popMaxRange.addEventListener('input', () => {
    schedulePopRange(popMinRange.value, popMaxRange.value);
  });
  popMinNum.addEventListener('change', () => {
    applyPopRange(popMinNum.value, popMaxNum.value);
  });
  popMaxNum.addEventListener('change', () => {
    applyPopRange(popMinNum.value, popMaxNum.value);
  });

  explicitGroup.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-explicit]');
    if (!btn) return;
    AppState.globalFilters.explicitMode = btn.dataset.explicit;
    recomputeGlobalFilter();
  });

  resetBtn.addEventListener('click', () => {
    resetGlobalFilters();
  });
}

export function syncGlobalFilterUI() {
  if (!AppState.loaded) return;

  const genreContainer = document.getElementById('global-genre-control-group');
  const popGroup = document.getElementById('global-pop-control-group');
  const expGroup = document.getElementById('global-explicit-control-group');

  const hasGenre = hasColumn('track_genre');
  const hasPop = hasColumn('popularity');
  const hasExp = hasColumn('explicit');

  genreContainer.classList.toggle('hidden', !hasGenre);
  popGroup.classList.toggle('hidden', !hasPop);
  expGroup.classList.toggle('hidden', !hasExp);

  if (globalGenreWidget && hasGenre) {
    const baseGenreMap = AppState.baselineStats ? AppState.baselineStats.genreStatsMap : new Map();
    const items = AppState.genres.map((g, idx) => {
      const stat = baseGenreMap.get(idx);
      return {
        value: idx,
        label: g,
        metaText: stat ? formatNumber(stat.count) : '',
      };
    });
    globalGenreWidget.setItems(items);
    globalGenreWidget.setSelected(AppState.globalFilters.selectedGenres);
  }

  if (hasPop) {
    const popBounds = AppState.bounds.popularity || { min: 0, max: 100 };
    const lo = Math.floor(popBounds.min);
    const hi = Math.ceil(popBounds.max);
    const popMinRange = document.getElementById('global-pop-min-range');
    const popMaxRange = document.getElementById('global-pop-max-range');
    const popMinNum = document.getElementById('global-pop-min-num');
    const popMaxNum = document.getElementById('global-pop-max-num');
    const popFill = document.getElementById('global-pop-fill');

    popMinRange.min = lo;
    popMinRange.max = hi;
    popMaxRange.min = lo;
    popMaxRange.max = hi;
    popMinNum.min = lo;
    popMinNum.max = hi;
    popMaxNum.min = lo;
    popMaxNum.max = hi;

    popMinRange.value = AppState.globalFilters.popularityMin;
    popMaxRange.value = AppState.globalFilters.popularityMax;
    popMinNum.value = AppState.globalFilters.popularityMin;
    popMaxNum.value = AppState.globalFilters.popularityMax;
    updateDualSliderFill(
      popFill,
      AppState.globalFilters.popularityMin,
      AppState.globalFilters.popularityMax,
      lo,
      hi
    );
  }

  const explicitButtons = document.querySelectorAll('#global-explicit-segmented button');
  for (const btn of explicitButtons) {
    btn.classList.toggle('is-active', btn.dataset.explicit === AppState.globalFilters.explicitMode);
  }

  const active = isGlobalFilterActive();
  const resetBtn = document.getElementById('global-reset-btn');
  if (resetBtn) {
    resetBtn.disabled = !active;
    resetBtn.classList.toggle('hidden', !active);
  }
}

export function toggleGlobalGenre(genreIdx) {
  if (genreIdx == null || genreIdx < 0) return;
  const set = AppState.globalFilters.selectedGenres;
  if (set.has(genreIdx)) {
    set.delete(genreIdx);
  } else {
    set.add(genreIdx);
  }
  recomputeGlobalFilter();
}

export function setGlobalGenreOnly(genreIdx) {
  if (genreIdx == null || genreIdx < 0) return;
  const set = AppState.globalFilters.selectedGenres;
  set.clear();
  set.add(genreIdx);
  recomputeGlobalFilter();
}

export function toggleGlobalExplicit(mode) {
  if (AppState.globalFilters.explicitMode === mode) {
    AppState.globalFilters.explicitMode = 'all';
  } else {
    AppState.globalFilters.explicitMode = mode;
  }
  recomputeGlobalFilter();
}
