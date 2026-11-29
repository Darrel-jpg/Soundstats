/**
 * SOUNDSTATS — Dataset Loader
 * Loads preprocessed columnar JSON (fastest) or cleaned CSV via Papa Parse,
 * and supports interactive custom CSV upload when dataset is missing or swapped.
 */

const PROCESSED_JSON_URL = './data/processed/tracks_columns.json';
const PROCESSED_CSV_URL = './data/processed/spotify_tracks_cleaned.csv';
const SUMMARY_JSON_URL = './data/processed/dataset_summary.json';

export class DatasetNotFoundError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DatasetNotFoundError';
  }
}

function normalizeColumnarPayload(payload) {
  const meta = payload.meta || {};
  const rawCols = payload.columns || {};
  const rowCount = Number(meta.rowCount || (rawCols.track_id ? rawCols.track_id.length : 0));
  const genres = Array.isArray(meta.genres) ? meta.genres : [];

  const availableColumns = [];
  const columns = {};

  if (rawCols.source_row_index) {
    columns.source_row_index = Int32Array.from(rawCols.source_row_index);
    availableColumns.push('source_row_index');
  }
  if (rawCols.track_id) {
    columns.track_id = rawCols.track_id;
    availableColumns.push('track_id');
  }
  if (rawCols.track_name) {
    columns.track_name = rawCols.track_name;
    availableColumns.push('track_name');
  }
  if (rawCols.artists) {
    columns.artists = rawCols.artists;
    availableColumns.push('artists');
  }
  if (rawCols.album_name) {
    columns.album_name = rawCols.album_name;
    availableColumns.push('album_name');
  }
  if (rawCols.genre_idx) {
    columns.genre_idx = Int16Array.from(rawCols.genre_idx);
    availableColumns.push('track_genre');
  }

  const intSpecs = [
    ['popularity', Int16Array],
    ['duration_ms', Int32Array],
    ['explicit', Uint8Array],
    ['key', Int8Array],
    ['mode', Uint8Array],
    ['time_signature', Int8Array],
  ];
  for (const [key, TypedArr] of intSpecs) {
    if (rawCols[key]) {
      columns[key] = TypedArr.from(rawCols[key]);
      availableColumns.push(key);
    }
  }

  const floatCols = [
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
  for (const key of floatCols) {
    if (rawCols[key]) {
      columns[key] = Float32Array.from(rawCols[key]);
      availableColumns.push(key);
    }
  }

  return {
    rowCount,
    genres,
    availableColumns,
    columns,
  };
}

function normalizeRowsFromCsv(rows, fields) {
  const fieldSet = new Set(fields || Object.keys(rows[0] || {}));
  const validRows = rows.filter((row) => {
    if (!row) return false;
    // Skip blank trailing lines
    const hasSomeValue = Object.values(row).some((v) => v !== null && v !== undefined && v !== '');
    if (!hasSomeValue) return false;
    if (fieldSet.has('track_name') && (row.track_name === null || row.track_name === undefined || String(row.track_name).trim() === '')) {
      return false;
    }
    if (fieldSet.has('duration_ms') && Number(row.duration_ms) <= 0) {
      return false;
    }
    return true;
  });

  if (validRows.length === 0) {
    throw new Error('CSV tidak berisi baris valid yang dapat dianalisis.');
  }

  const rowCount = validRows.length;
  const availableColumns = [];

  const hasGenreCol = fieldSet.has('track_genre');
  let genres = [];
  const genreMap = new Map();
  if (hasGenreCol) {
    const genreSet = new Set();
    for (let i = 0; i < rowCount; i++) {
      const g = String(validRows[i].track_genre || 'unknown').trim() || 'unknown';
      genreSet.add(g);
    }
    genres = Array.from(genreSet).sort();
    genres.forEach((g, idx) => genreMap.set(g, idx));
    availableColumns.push('track_genre');
  }

  const columns = {};
  if (fieldSet.has('source_row_index')) {
    columns.source_row_index = new Int32Array(rowCount);
    availableColumns.push('source_row_index');
  }

  for (const strCol of ['track_id', 'track_name', 'artists', 'album_name']) {
    if (fieldSet.has(strCol)) {
      columns[strCol] = new Array(rowCount);
      availableColumns.push(strCol);
    }
  }

  if (hasGenreCol) {
    columns.genre_idx = new Int16Array(rowCount);
  }

  const numericSpecs = [
    ['popularity', Int16Array],
    ['duration_ms', Int32Array],
    ['key', Int8Array],
    ['mode', Uint8Array],
    ['time_signature', Int8Array],
    ['danceability', Float32Array],
    ['energy', Float32Array],
    ['loudness', Float32Array],
    ['speechiness', Float32Array],
    ['acousticness', Float32Array],
    ['instrumentalness', Float32Array],
    ['liveness', Float32Array],
    ['valence', Float32Array],
    ['tempo', Float32Array],
  ];

  for (const [key, TypedArr] of numericSpecs) {
    if (fieldSet.has(key)) {
      columns[key] = new TypedArr(rowCount);
      availableColumns.push(key);
    }
  }

  const hasExplicit = fieldSet.has('explicit');
  if (hasExplicit) {
    columns.explicit = new Uint8Array(rowCount);
    availableColumns.push('explicit');
  }

  const hasDurMin = fieldSet.has('duration_minutes');
  const hasDurMs = fieldSet.has('duration_ms');
  if (hasDurMin || hasDurMs) {
    columns.duration_minutes = new Float32Array(rowCount);
    availableColumns.push('duration_minutes');
  }

  for (let i = 0; i < rowCount; i++) {
    const r = validRows[i];
    if (columns.source_row_index) {
      columns.source_row_index[i] = Number(r.source_row_index ?? i);
    }
    if (columns.track_id) columns.track_id[i] = String(r.track_id ?? '');
    if (columns.track_name) columns.track_name[i] = String(r.track_name ?? '').trim();
    if (columns.artists) columns.artists[i] = String(r.artists ?? '').trim();
    if (columns.album_name) columns.album_name[i] = String(r.album_name ?? '').trim();
    if (hasGenreCol) {
      const g = String(r.track_genre || 'unknown').trim() || 'unknown';
      columns.genre_idx[i] = genreMap.get(g);
    }
    if (hasExplicit) {
      const val = r.explicit;
      columns.explicit[i] =
        val === true || val === 1 || String(val).toLowerCase() === 'true' ? 1 : 0;
    }

    for (const [key] of numericSpecs) {
      if (columns[key]) {
        const num = Number(r[key]);
        columns[key][i] = Number.isFinite(num) ? num : 0;
      }
    }

    if (columns.duration_minutes) {
      if (hasDurMin && Number.isFinite(Number(r.duration_minutes))) {
        columns.duration_minutes[i] = Number(r.duration_minutes);
      } else if (hasDurMs) {
        columns.duration_minutes[i] = Number(r.duration_ms) / 60000;
      }
    }
  }

  return {
    rowCount,
    genres,
    availableColumns,
    columns,
  };
}

export async function loadProcessedSummary() {
  try {
    const resp = await fetch(SUMMARY_JSON_URL, { cache: 'no-cache' });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  }
}

export async function loadDefaultDataset(onProgress = () => {}) {
  onProgress(15, 'Mengambil ringkasan audit & dataset terproses...');
  const summaryPromise = loadProcessedSummary();

  // Attempt 1: Preprocessed compact columnar JSON
  try {
    const resp = await fetch(PROCESSED_JSON_URL, { cache: 'no-cache' });
    if (resp.ok) {
      onProgress(50, 'Memproses payload dataset JSON ke memori browser...');
      const payload = await resp.json();
      onProgress(82, 'Mengindeks fitur audio dan genre...');
      const dataset = normalizeColumnarPayload(payload);
      const summary = await summaryPromise;
      onProgress(100, 'Selesai.');
      return {
        dataset,
        sourceType: 'processed_json',
        sourceLabel: 'data/processed/tracks_columns.json',
        summary,
      };
    }
  } catch (err) {
    // Fall through to CSV fallback unless JSON failed to parse
    if (err instanceof SyntaxError) {
      throw new Error(`File JSON terproses rusak: ${err.message}`);
    }
  }

  // Attempt 2: Cleaned CSV via Papa Parse
  if (typeof window.Papa === 'undefined') {
    throw new DatasetNotFoundError(
      'Dataset terproses belum tersedia dan library Papa Parse tidak ditemukan untuk fallback CSV.'
    );
  }

  onProgress(40, 'Mencoba memuat fallback CSV terproses...');
  try {
    const csvResp = await fetch(PROCESSED_CSV_URL, { cache: 'no-cache' });
    if (!csvResp.ok) {
      throw new DatasetNotFoundError(
        'Dataset belum ditemukan pada data/processed/. Jalankan preprocessing atau pilih file CSV secara manual.'
      );
    }
    const csvText = await csvResp.text();
    onProgress(70, 'Membaca CSV menggunakan Papa Parse...');
    const parsed = window.Papa.parse(csvText, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: true,
    });
    const dataset = normalizeRowsFromCsv(parsed.data, parsed.meta.fields);
    const summary = await summaryPromise;
    onProgress(100, 'Selesai.');
    return {
      dataset,
      sourceType: 'processed_csv',
      sourceLabel: 'data/processed/spotify_tracks_cleaned.csv',
      summary,
    };
  } catch (err) {
    if (err instanceof DatasetNotFoundError) throw err;
    throw new DatasetNotFoundError(
      'Tidak dapat memuat dataset melalui HTTP. Pastikan server lokal aktif atau unggah file CSV secara manual.'
    );
  }
}

export function parseCsvFile(file, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    if (typeof window.Papa === 'undefined') {
      reject(new Error('Papa Parse belum dimuat dari CDN. Periksa koneksi internet Anda.'));
      return;
    }

    onProgress(20, `Membaca file ${file.name}...`);
    window.Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: true,
      complete: (results) => {
        try {
          onProgress(75, 'Memvalidasi kolom & mengindeks data...');
          const dataset = normalizeRowsFromCsv(results.data, results.meta.fields);
          onProgress(100, 'Selesai.');
          resolve({
            dataset,
            sourceType: 'uploaded_csv',
            sourceLabel: file.name,
            summary: null,
          });
        } catch (err) {
          reject(err);
        }
      },
      error: (err) => {
        reject(new Error(`Gagal memproses CSV: ${err.message || err}`));
      },
    });
  });
}
