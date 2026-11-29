/**
 * SOUNDSTATS — Shared Plotly.js Theme, Multi-Color Palettes & Math Helpers
 */

import { AppState } from './data-state.js';

export const CHART_PALETTE = [
  '#0E8345', // Emerald
  '#0284C7', // Sky Blue
  '#D97706', // Amber Gold
  '#7C3AED', // Violet
  '#E11D48', // Rose Coral
  '#0D9488', // Deep Teal
  '#EA580C', // Warm Orange
  '#2563EB', // Cobalt Blue
  '#65A30D', // Fresh Lime
  '#DB2777', // Magenta
];

const renderedContainers = new Set();

export function isPlotlyReady() {
  return typeof window.Plotly !== 'undefined';
}

export function getCycleColors(count) {
  const out = new Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = CHART_PALETTE[i % CHART_PALETTE.length];
  }
  return out;
}

export function getBaseLayout(overrides = {}) {
  return {
    paper_bgcolor: 'rgba(0,0,0,0)',
    plot_bgcolor: 'rgba(0,0,0,0)',
    font: {
      family: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      color: '#14221B',
      size: 12,
    },
    margin: { t: 28, r: 20, b: 48, l: 56 },
    hoverlabel: {
      bgcolor: '#FFFFFF',
      bordercolor: '#B9E0C8',
      font: { color: '#14221B', size: 12 },
    },
    xaxis: {
      gridcolor: '#EDF2EF',
      zerolinecolor: '#CBDAD1',
      linecolor: '#D5E2DA',
      tickfont: { color: '#5B6D63', size: 11 },
      title: { font: { color: '#5B6D63', size: 12 } },
      automargin: true,
    },
    yaxis: {
      gridcolor: '#EDF2EF',
      zerolinecolor: '#CBDAD1',
      linecolor: '#D5E2DA',
      tickfont: { color: '#5B6D63', size: 11 },
      title: { font: { color: '#5B6D63', size: 12 } },
      automargin: true,
    },
    legend: {
      font: { color: '#5B6D63', size: 11 },
      bgcolor: 'rgba(0,0,0,0)',
    },
    ...overrides,
  };
}

export function getBaseConfig(overrides = {}) {
  return {
    responsive: true,
    displaylogo: false,
    modeBarButtonsToRemove: ['lasso2d', 'select2d', 'autoScale2d'],
    toImageButtonOptions: {
      format: 'png',
      filename: 'soundstats-chart',
      scale: 2,
    },
    ...overrides,
  };
}

export function showChartNotice(containerId, message, isError = false) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (isPlotlyReady() && renderedContainers.has(containerId)) {
    try {
      window.Plotly.purge(el);
    } catch {
      // ignore purge error
    }
    renderedContainers.delete(containerId);
  }
  el.innerHTML = `<div class="state-panel" style="min-height:240px;justify-content:center;">
    <p style="color:${isError ? 'var(--status-danger)' : 'var(--text-secondary)'};margin:0;">${message}</p>
  </div>`;
}

export async function renderPlot(containerId, traces, layoutOverrides = {}, configOverrides = {}) {
  const el = document.getElementById(containerId);
  if (!el) return null;

  if (!isPlotlyReady()) {
    showChartNotice(
      containerId,
      'Library Plotly.js gagal dimuat dari CDN. Periksa koneksi internet Anda lalu muat ulang halaman.',
      true
    );
    return null;
  }

  if (!renderedContainers.has(containerId)) {
    el.innerHTML = '';
  }

  const baseLayout = getBaseLayout(layoutOverrides);
  if (layoutOverrides.xaxis) {
    const baseX = getBaseLayout().xaxis;
    const rawTitle = layoutOverrides.xaxis.title;
    const titleObj = typeof rawTitle === 'string'
      ? { text: rawTitle, font: baseX.title.font }
      : { ...baseX.title, ...(rawTitle || {}) };
    baseLayout.xaxis = { ...baseX, ...layoutOverrides.xaxis, title: titleObj };
  }
  if (layoutOverrides.yaxis) {
    const baseY = getBaseLayout().yaxis;
    const rawTitle = layoutOverrides.yaxis.title;
    const titleObj = typeof rawTitle === 'string'
      ? { text: rawTitle, font: baseY.title.font }
      : { ...baseY.title, ...(rawTitle || {}) };
    baseLayout.yaxis = { ...baseY, ...layoutOverrides.yaxis, title: titleObj };
  }
  if (layoutOverrides.legend) {
    baseLayout.legend = { ...getBaseLayout().legend, ...layoutOverrides.legend };
  }
  if (layoutOverrides.margin) {
    baseLayout.margin = { ...getBaseLayout().margin, ...layoutOverrides.margin };
  }

  const config = getBaseConfig(configOverrides);
  await window.Plotly.react(el, traces, baseLayout, config);
  renderedContainers.add(containerId);

  // Ensure SVG dimensions immediately sync when height changes dynamically (e.g., Top 15 -> Top 30 -> All)
  if (typeof layoutOverrides.height === 'number') {
    try {
      await window.Plotly.Plots.resize(el);
    } catch {
      // ignore resize error
    }
  }

  return el;
}

export function resizePlotsIn(sectionEl) {
  if (!isPlotlyReady() || !sectionEl) return;
  const plotNodes = sectionEl.querySelectorAll('.js-plotly-plot');
  for (const node of plotNodes) {
    try {
      window.Plotly.Plots.resize(node);
    } catch {
      // ignore resize error on unmounted container
    }
  }
}

export function renderRadarChart(containerId, seriesList, featureKeys) {
  const thetaLabels = featureKeys.map((k) => k.charAt(0).toUpperCase() + k.slice(1));
  const closedTheta = [...thetaLabels, thetaLabels[0]];

  const traces = seriesList.map((series, idx) => {
    const color = series.color || CHART_PALETTE[idx % CHART_PALETTE.length];
    const closedR = [...series.values, series.values[0]];
    return {
      type: 'scatterpolar',
      name: series.name,
      r: closedR,
      theta: closedTheta,
      fill: 'toself',
      fillcolor: hexToRgba(color, series.fillAlpha ?? 0.16),
      line: {
        color,
        width: series.lineWidth ?? 2.4,
        dash: series.dash || 'solid',
      },
      marker: { size: 5.5, color },
      hovertemplate: `<b>${escapeHtml(series.name)}</b><br>%{theta}: %{r:.3f}<extra></extra>`,
    };
  });

  const layout = getBaseLayout({
    margin: { t: 36, r: 46, b: 36, l: 46 },
    polar: {
      bgcolor: 'rgba(242, 248, 244, 0.55)',
      radialaxis: {
        visible: true,
        range: [0, 1],
        tickvals: [0, 0.25, 0.5, 0.75, 1],
        tickfont: { color: '#5B6D63', size: 10 },
        gridcolor: '#D5E4DB',
        linecolor: '#CBDAD1',
      },
      angularaxis: {
        tickfont: { color: '#14221B', size: 11 },
        gridcolor: '#D5E4DB',
        linecolor: '#B8CEC1',
      },
    },
    legend: {
      orientation: 'h',
      y: -0.12,
      x: 0.5,
      xanchor: 'center',
      font: { color: '#14221B', size: 11 },
    },
  });

  return renderPlot(containerId, traces, layout);
}

/**
 * Compute Pearson correlation matrix across active filteredIndices
 * in a single O(N * K + N * K^2 / 2) typed pass.
 */
export function computeCorrelationMatrix(indices, colKeys) {
  const n = indices.length;
  const k = colKeys.length;
  const arrays = colKeys.map((c) => AppState.columns[c]);

  if (n < 2) {
    return colKeys.map((_, r) => colKeys.map((__, c) => (r === c ? 1 : 0)));
  }

  const means = new Float64Array(k);
  for (let i = 0; i < n; i++) {
    const rowIdx = indices[i];
    for (let c = 0; c < k; c++) {
      means[c] += arrays[c][rowIdx];
    }
  }
  for (let c = 0; c < k; c++) {
    means[c] /= n;
  }

  const sumSq = new Float64Array(k);
  const cross = Array.from({ length: k }, () => new Float64Array(k));
  const diffs = new Float64Array(k);

  for (let i = 0; i < n; i++) {
    const rowIdx = indices[i];
    for (let c = 0; c < k; c++) {
      const d = arrays[c][rowIdx] - means[c];
      diffs[c] = d;
      sumSq[c] += d * d;
    }
    for (let r = 0; r < k; r++) {
      const dr = diffs[r];
      for (let c = r; c < k; c++) {
        cross[r][c] += dr * diffs[c];
      }
    }
  }

  const matrix = Array.from({ length: k }, () => new Array(k).fill(0));
  for (let r = 0; r < k; r++) {
    for (let c = r; c < k; c++) {
      if (r === c) {
        matrix[r][c] = 1;
      } else {
        const denom = Math.sqrt(sumSq[r] * sumSq[c]);
        const corr = denom > 0 ? cross[r][c] / denom : 0;
        const clamped = Math.max(-1, Math.min(1, corr));
        matrix[r][c] = clamped;
        matrix[c][r] = clamped;
      }
    }
  }
  return matrix;
}

export function hexToRgba(hex, alpha) {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
