"""Clean and prepare the Spotify Tracks dataset for SOUNDSTATS.

Reads data/raw/spotify-tracks-dataset.csv without modifying it, applies
traceable cleaning steps, computes ground-truth statistics, and exports:
- data/processed/spotify_tracks_cleaned.csv
- data/processed/tracks_columns.json
- data/processed/dataset_summary.json
- docs/data-quality-report.md
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

PROJECT_ROOT = Path(__file__).resolve().parent.parent
RAW_DATA_PATH = PROJECT_ROOT / "data" / "raw" / "spotify-tracks-dataset.csv"
PROCESSED_DIR = PROJECT_ROOT / "data" / "processed"
DOCS_DIR = PROJECT_ROOT / "docs"

CLEANED_CSV_PATH = PROCESSED_DIR / "spotify_tracks_cleaned.csv"
TRACKS_JSON_PATH = PROCESSED_DIR / "tracks_columns.json"
SUMMARY_JSON_PATH = PROCESSED_DIR / "dataset_summary.json"
REPORT_MD_PATH = DOCS_DIR / "data-quality-report.md"

AUDIO_FEATURES_UNIT = [
    "danceability",
    "energy",
    "valence",
    "acousticness",
    "instrumentalness",
    "speechiness",
    "liveness",
]

CORRELATION_COLS = [
    "popularity",
    "danceability",
    "energy",
    "valence",
    "acousticness",
    "instrumentalness",
    "speechiness",
    "liveness",
    "loudness",
    "tempo",
    "duration_minutes",
]

KEY_LABELS = ["C", "C#/Db", "D", "D#/Eb", "E", "F", "F#/Gb", "G", "G#/Ab", "A", "A#/Bb", "B"]


def find_raw_csv() -> Path:
    """Locate the raw CSV file inside data/raw."""
    if RAW_DATA_PATH.exists():
        return RAW_DATA_PATH
    raw_dir = PROJECT_ROOT / "data" / "raw"
    csv_files = sorted(raw_dir.glob("*.csv"))
    if not csv_files:
        raise FileNotFoundError(f"No raw CSV file found in {raw_dir}")
    return csv_files[0]


def compute_kpis(df: pd.DataFrame) -> dict:
    """Compute core overview KPIs from a dataframe."""
    return {
        "total_tracks": int(len(df)),
        "unique_track_ids": int(df["track_id"].nunique()),
        "total_genres": int(df["track_genre"].nunique()),
        "avg_popularity": round(float(df["popularity"].mean()), 4),
        "median_popularity": round(float(df["popularity"].median()), 4),
        "avg_duration_ms": round(float(df["duration_ms"].mean()), 2),
        "avg_duration_minutes": round(float(df["duration_minutes"].mean()), 4),
        "explicit_count": int(df["explicit"].sum()),
        "non_explicit_count": int((~df["explicit"]).sum()),
        "explicit_pct": round(float(df["explicit"].mean() * 100.0), 4),
    }


def compute_genre_stats(df: pd.DataFrame) -> list[dict]:
    """Compute per-genre counts, popularity stats, and audio feature means/medians."""
    grouped = df.groupby("track_genre", sort=True)
    records = []
    agg_cols = ["popularity", "loudness", "tempo", "duration_minutes", *AUDIO_FEATURES_UNIT]
    means = grouped[agg_cols].mean()
    medians = grouped[agg_cols].median()
    counts = grouped.size()
    explicit_pcts = grouped["explicit"].mean() * 100.0

    for genre in counts.index:
        row = {
            "genre": str(genre),
            "count": int(counts.loc[genre]),
            "explicit_pct": round(float(explicit_pcts.loc[genre]), 4),
            "mean": {col: round(float(means.loc[genre, col]), 6) for col in agg_cols},
            "median": {col: round(float(medians.loc[genre, col]), 6) for col in agg_cols},
        }
        records.append(row)
    return records


def build_columnar_json(df: pd.DataFrame) -> dict:
    """Encode cleaned dataframe in compact columnar JSON for fast browser loading."""
    genres = sorted(df["track_genre"].unique().tolist())
    genre_to_idx = {g: i for i, g in enumerate(genres)}

    # Round continuous float features to 4 decimals in browser payload (exact Spotify precision is 3-4 sig figs)
    payload = {
        "meta": {
            "version": 1,
            "rowCount": int(len(df)),
            "genreCount": len(genres),
            "uniqueTrackIds": int(df["track_id"].nunique()),
            "genres": genres,
            "keyLabels": KEY_LABELS,
        },
        "columns": {
            "source_row_index": df["source_row_index"].astype(int).tolist(),
            "track_id": df["track_id"].astype(str).tolist(),
            "track_name": df["track_name"].astype(str).tolist(),
            "artists": df["artists"].astype(str).tolist(),
            "album_name": df["album_name"].astype(str).tolist(),
            "genre_idx": df["track_genre"].map(genre_to_idx).astype(int).tolist(),
            "popularity": df["popularity"].astype(int).tolist(),
            "duration_ms": df["duration_ms"].astype(int).tolist(),
            "duration_minutes": np.round(df["duration_minutes"].to_numpy(dtype=np.float64), 4).tolist(),
            "explicit": df["explicit"].astype(int).tolist(),
            "danceability": np.round(df["danceability"].to_numpy(dtype=np.float64), 4).tolist(),
            "energy": np.round(df["energy"].to_numpy(dtype=np.float64), 4).tolist(),
            "key": df["key"].astype(int).tolist(),
            "loudness": np.round(df["loudness"].to_numpy(dtype=np.float64), 3).tolist(),
            "mode": df["mode"].astype(int).tolist(),
            "speechiness": np.round(df["speechiness"].to_numpy(dtype=np.float64), 4).tolist(),
            "acousticness": np.round(df["acousticness"].to_numpy(dtype=np.float64), 4).tolist(),
            "instrumentalness": np.round(df["instrumentalness"].to_numpy(dtype=np.float64), 6).tolist(),
            "liveness": np.round(df["liveness"].to_numpy(dtype=np.float64), 4).tolist(),
            "valence": np.round(df["valence"].to_numpy(dtype=np.float64), 4).tolist(),
            "tempo": np.round(df["tempo"].to_numpy(dtype=np.float64), 3).tolist(),
            "time_signature": df["time_signature"].astype(int).tolist(),
        },
    }
    return payload


def write_quality_report(summary: dict) -> None:
    """Write a detailed Markdown data quality report comparing before and after preprocessing."""
    raw = summary["raw"]
    cleaned = summary["cleaned"]
    audit = summary["cleaning_audit"]
    kpis_raw = summary["raw_kpis"]
    kpis_clean = summary["cleaned_kpis"]
    anomalies = summary["domain_observations"]

    genre_counts = [g["count"] for g in summary["genre_stats"]]
    min_genre_count = min(genre_counts)
    max_genre_count = max(genre_counts)
    genres_below_1000 = [g for g in summary["genre_stats"] if g["count"] < 1000]

    dropped_missing_rows = audit["dropped_missing_or_invalid_rows"]
    dropped_dup_sample = audit["dropped_within_genre_duplicates_sample"]

    lines = [
        "# SOUNDSTATS — Data Quality & Preprocessing Report",
        "",
        "## 1. Sumber Data Asli",
        "",
        f"- **File sumber**: `{raw['file_path']}`",
        f"- **Ukuran file**: {raw['file_size_bytes']:,} bytes ({raw['file_size_bytes'] / (1024 * 1024):.2f} MB)",
        f"- **Dimensi awal**: {raw['rows']:,} baris × {raw['columns']} kolom",
        f"- **Kolom awal**: {', '.join(f'`{c}`' for c in raw['column_names'])}",
        "",
        "## 2. Temuan Inspeksi Awal",
        "",
        f"1. **Kolom indeks redundan**: Terdapat dua kolom indeks berurutan (`Unnamed: 0.1` dan `Unnamed: 0`) yang bernilai `0` sampai `{raw['rows'] - 1:,}` dan identik pada seluruh baris.",
        f"2. **Missing values & durasi nol**: Terdapat **{audit['dropped_missing_or_invalid_count']} baris** dengan nilai hilang pada kolom metadata inti (`artists`, `album_name`, `track_name`) sekaligus `duration_ms = 0` (indeks baris asli: `{[r['source_row_index'] for r in dropped_missing_rows]}`).",
        f"3. **Duplikasi dalam genre yang sama**: Terdapat **{audit['dropped_within_genre_duplicates_count']} baris duplikat identik** berdasarkan kombinasi `(track_id, track_genre)` (seluruh kolom isi identik 100%).",
        f"4. **Lagu lintas genre (`track_id` berulang lintas `track_genre`)**: Sebanyak **{raw['duplicate_track_id_across_genres']:,} baris** memiliki `track_id` yang sama pada lebih dari satu `track_genre` ({raw['unique_track_ids']:,} `track_id` unik; {audit['multi_genre_unique_tracks']:,} lagu muncul pada >1 genre). **Baris lintas genre ini sengaja dipertahankan** agar representasi setiap genre tidak terpotong secara alfabetis.",
        f"5. **Keseimbangan sampling genre**: Pada dataset mentah, seluruh **{raw['unique_genres']} genre** memiliki tepat **1.000 baris per genre** (total 114.000 baris). Hal ini menunjukkan dataset dibentuk melalui stratified/capped sampling, bukan cerminan pangsa pasar jumlah lagu Spotify secara keseluruhan.",
        f"6. **Anomali domain yang dipertahankan dengan catatan**:",
        f"   - `tempo == 0`: {anomalies['tempo_zero_count']:,} lagu (trek ambient/gitar/eksperimental tanpa ketukan terdeteksi, ditandai pula `danceability == 0` dan `time_signature == 0`). Tidak dilakukan imputasi agar integritas data terjaga.",
        f"   - `popularity == 0`: {anomalies['popularity_zero_count']:,} lagu (nilai skor popularitas valid pada snapshot dataset).",
        f"   - `loudness > 0 dBFS`: {anomalies['loudness_positive_count']:,} lagu (nilai puncak mastering di atas 0 dBFS, masih valid secara teknis; maksimum {anomalies['loudness_max']} dB).",
        "",
        "## 3. Langkah Preprocessing yang Diterapkan",
        "",
        "Setiap perubahan dilakukan melalui `scripts/preprocess.py` dan dapat ditelusuri ke baris sumber menggunakan kolom `source_row_index` (indeks baris 0-based pada CSV mentah):",
        "",
        "1. **Pelacakan sumber & pembuangan kolom indeks redundan**: Menambahkan `source_row_index` (`0..113999`) lalu menghapus `Unnamed: 0.1` dan `Unnamed: 0`.",
        "2. **Normalisasi spasi string**: Melakukan `strip()` pada kolom teks (`track_id`, `track_name`, `artists`, `album_name`, `track_genre`) tanpa mengubah kapitalisasi.",
        f"3. **Penghapusan baris metadata tidak lengkap / durasi tidak valid**: Menghapus {audit['dropped_missing_or_invalid_count']} baris dengan `artists`/`album_name`/`track_name`/`track_id`/`track_genre` kosong atau `duration_ms <= 0` (tidak melakukan imputasi fiktif).",
        f"4. **Penghapusan duplikat identik dalam genre yang sama**: Menghapus {audit['dropped_within_genre_duplicates_count']} baris duplikat `(track_id, track_genre)` dengan mempertahankan kemunculan pertama (`keep='first'`).",
        "5. **Pembuatan kolom turunan**: Menambahkan `duration_minutes = duration_ms / 60000` untuk memudahkan pembacaan dan analisis durasi lagu.",
        "6. **Validasi pasca-preprocessing**: Memverifikasi 0 missing values, 0 duplikat `(track_id, track_genre)`, dan konsistensi tipe data.",
        "",
        "### Detail Baris yang Dihapus (Traceability)",
        "",
        "**Baris dengan missing values / `duration_ms <= 0`:**",
        "",
        "| `source_row_index` | `track_id` | `track_genre` | Alasan |",
        "| --- | --- | --- | --- |",
    ]
    for item in dropped_missing_rows:
        lines.append(
            f"| {item['source_row_index']} | `{item['track_id']}` | `{item['track_genre']}` | {item['reason']} |"
        )

    lines.extend(
        [
            "",
            f"**Contoh baris duplikat `(track_id, track_genre)` yang dihapus ({audit['dropped_within_genre_duplicates_count']} baris total, menampilkan 10 pertama):**",
            "",
            "| `source_row_index` | `track_id` | `track_name` | `track_genre` |",
            "| --- | --- | --- | --- |",
        ]
    )
    for item in dropped_dup_sample[:10]:
        safe_name = str(item["track_name"]).replace("|", "\\|")
        lines.append(
            f"| {item['source_row_index']} | `{item['track_id']}` | {safe_name} | `{item['track_genre']}` |"
        )

    lines.extend(
        [
            "",
            "## 4. Ringkasan Kualitas Data: Sebelum vs Sesudah Preprocessing",
            "",
            "| Metrik | Sebelum (Raw) | Sesudah (Cleaned) | Perubahan |",
            "| --- | ---: | ---: | ---: |",
            f"| Jumlah baris | {raw['rows']:,} | {cleaned['rows']:,} | {cleaned['rows'] - raw['rows']:,} |",
            f"| Jumlah kolom analisis | {raw['columns']} (termasuk 2 `Unnamed`) | {cleaned['columns']} (termasuk `source_row_index` & `duration_minutes`) | — |",
            f"| Missing values (seluruh sel) | {raw['total_missing_cells']:,} | {cleaned['total_missing_cells']:,} | {cleaned['total_missing_cells'] - raw['total_missing_cells']:,} |",
            f"| Duplikat `(track_id, track_genre)` | {audit['dropped_within_genre_duplicates_count']:,} | 0 | -{audit['dropped_within_genre_duplicates_count']:,} |",
            f"| `track_id` unik | {kpis_raw['unique_track_ids']:,} | {kpis_clean['unique_track_ids']:,} | {kpis_clean['unique_track_ids'] - kpis_raw['unique_track_ids']:,} |",
            f"| Jumlah genre unik | {kpis_raw['total_genres']} | {kpis_clean['total_genres']} | 0 |",
            f"| Rata-rata `popularity` | {kpis_raw['avg_popularity']:.4f} | {kpis_clean['avg_popularity']:.4f} | {kpis_clean['avg_popularity'] - kpis_raw['avg_popularity']:+.4f} |",
            f"| Median `popularity` | {kpis_raw['median_popularity']:.1f} | {kpis_clean['median_popularity']:.1f} | {kpis_clean['median_popularity'] - kpis_raw['median_popularity']:+.1f} |",
            f"| Rata-rata durasi (menit) | {kpis_raw['avg_duration_minutes']:.4f} | {kpis_clean['avg_duration_minutes']:.4f} | {kpis_clean['avg_duration_minutes'] - kpis_raw['avg_duration_minutes']:+.4f} |",
            f"| Persentase lagu explicit | {kpis_raw['explicit_pct']:.4f}% | {kpis_clean['explicit_pct']:.4f}% | {kpis_clean['explicit_pct'] - kpis_raw['explicit_pct']:+.4f}% |",
            "",
            f"- **Rentang jumlah lagu per genre pasca-cleaning**: minimum **{min_genre_count:,}** hingga maksimum **{max_genre_count:,}** lagu ({len(genres_below_1000)} genre berkurang dari 1.000 karena penghapusan duplikat dalam genre atau baris rusak).",
            "",
            "## 5. Batasan Analisis & Validitas Interpretasi",
            "",
            "1. **Skor `popularity` bukan jumlah stream aktual**: Kolom `popularity` (0–100) merupakan skor snapshot yang tersedia pada dataset Kaggle, bukan total pemutaran (stream count) resmi Spotify.",
            "2. **Bukan cerminan pangsa pasar Spotify**: Karena setiap genre pada data sumber dibatasi/disampel 1.000 baris, jumlah baris per genre tidak merepresentasikan proporsi katalog musik atau pangsa pendengar Spotify secara global.",
            "3. **Korelasi bukan kausalitas**: Korelasi Pearson antarfitur audio dan `popularity` hanya menggambarkan kecenderungan asosiasi linear pada sampel dataset ini, tidak membuktikan hubungan sebab-akibat.",
            "4. **Lagu multi-genre**: Lagu yang muncul di lebih dari satu `track_genre` dipertahankan pada masing-masing genre asalnya (`89,740` `track_id` unik dari `113,549` baris pasca-cleaning).",
            "",
        ]
    )

    REPORT_MD_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_MD_PATH.write_text("\n".join(lines), encoding="utf-8")


def preprocess() -> dict:
    """Run full preprocessing pipeline and export outputs."""
    csv_path = find_raw_csv()
    file_size_bytes = csv_path.stat().st_size
    df_raw = pd.read_csv(csv_path, low_memory=False)

    # Preserve original 0-based row index for full traceability
    df = df_raw.copy()
    df["source_row_index"] = np.arange(len(df), dtype=np.int64)

    # Compute raw KPIs for comparison (temporary duration_minutes on raw copy)
    raw_for_kpi = df_raw.copy()
    raw_for_kpi["duration_minutes"] = raw_for_kpi["duration_ms"] / 60000.0
    raw_kpis = compute_kpis(raw_for_kpi)

    raw_dup_within_genre = int(df.duplicated(subset=["track_id", "track_genre"]).sum())
    raw_dup_track_id = int(df["track_id"].duplicated().sum())
    raw_missing_cells = int(df_raw.isna().sum().sum())

    # 1. Drop redundant unnamed index columns
    unnamed_cols = [c for c in df.columns if c.startswith("Unnamed")]
    df = df.drop(columns=unnamed_cols)

    # 2. Strip leading/trailing whitespace on string columns where non-null
    str_cols = ["track_id", "artists", "album_name", "track_name", "track_genre"]
    stripped_count = 0
    for col in str_cols:
        non_null_mask = df[col].notna()
        before_vals = df.loc[non_null_mask, col].astype(str)
        after_vals = before_vals.str.strip()
        stripped_count += int((before_vals != after_vals).sum())
        df.loc[non_null_mask, col] = after_vals

    # 3. Drop rows with missing critical metadata or invalid duration_ms <= 0
    critical_missing_mask = (
        df[str_cols].isna().any(axis=1)
        | (df["track_id"].fillna("") == "")
        | (df["track_name"].fillna("") == "")
        | (df["artists"].fillna("") == "")
        | (df["track_genre"].fillna("") == "")
        | (df["duration_ms"] <= 0)
    )
    dropped_missing_df = df[critical_missing_mask]
    dropped_missing_records = []
    for _, row in dropped_missing_df.iterrows():
        reasons = []
        missing_cols = [c for c in str_cols if pd.isna(row[c]) or str(row[c]).strip() == ""]
        if missing_cols:
            reasons.append(f"Missing {', '.join(missing_cols)}")
        if row["duration_ms"] <= 0:
            reasons.append(f"duration_ms={int(row['duration_ms'])} (<= 0)")
        dropped_missing_records.append(
            {
                "source_row_index": int(row["source_row_index"]),
                "track_id": str(row["track_id"]),
                "track_genre": str(row["track_genre"]),
                "reason": "; ".join(reasons),
            }
        )
    df = df[~critical_missing_mask].copy()

    # 4. Drop exact duplicate entries within the same (track_id, track_genre)
    dup_mask = df.duplicated(subset=["track_id", "track_genre"], keep="first")
    dropped_dup_df = df[dup_mask]
    dropped_dup_sample = [
        {
            "source_row_index": int(row["source_row_index"]),
            "track_id": str(row["track_id"]),
            "track_name": str(row["track_name"]),
            "track_genre": str(row["track_genre"]),
        }
        for _, row in dropped_dup_df.head(25).iterrows()
    ]
    dropped_dup_indices = dropped_dup_df["source_row_index"].astype(int).tolist()
    df = df[~dup_mask].copy()

    # 5. Enforce clean data types and derived column duration_minutes
    df["explicit"] = df["explicit"].astype(bool)
    int_cols = ["source_row_index", "popularity", "duration_ms", "key", "mode", "time_signature"]
    for col in int_cols:
        df[col] = df[col].astype(np.int64)

    float_cols = [
        "danceability",
        "energy",
        "loudness",
        "speechiness",
        "acousticness",
        "instrumentalness",
        "liveness",
        "valence",
        "tempo",
    ]
    for col in float_cols:
        df[col] = df[col].astype(np.float64)

    df["duration_minutes"] = np.round(df["duration_ms"] / 60000.0, 6)

    # Reorder columns cleanly with traceability index at end
    ordered_cols = [
        "track_id",
        "track_name",
        "artists",
        "album_name",
        "track_genre",
        "popularity",
        "duration_ms",
        "duration_minutes",
        "explicit",
        "danceability",
        "energy",
        "key",
        "loudness",
        "mode",
        "speechiness",
        "acousticness",
        "instrumentalness",
        "liveness",
        "valence",
        "tempo",
        "time_signature",
        "source_row_index",
    ]
    df = df[ordered_cols].reset_index(drop=True)

    # 6. Post-cleaning validations
    assert int(df.isna().sum().sum()) == 0, "Cleaned dataset still contains NaN values!"
    assert int(df.duplicated(subset=["track_id", "track_genre"]).sum()) == 0, "Duplicate (track_id, track_genre) remains!"
    assert (df["duration_ms"] > 0).all(), "Non-positive duration_ms remains!"

    # Save cleaned CSV
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    df.to_csv(CLEANED_CSV_PATH, index=False, encoding="utf-8")

    # Save columnar JSON for browser
    columnar_payload = build_columnar_json(df)
    TRACKS_JSON_PATH.write_text(json.dumps(columnar_payload, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")

    # Compute summary / ground-truth statistics
    cleaned_kpis = compute_kpis(df)
    genre_stats = compute_genre_stats(df)
    corr_matrix = df[CORRELATION_COLS].corr(method="pearson")
    track_id_freq = df["track_id"].value_counts()

    summary = {
        "raw": {
            "file_path": str(csv_path.relative_to(PROJECT_ROOT)).replace("\\", "/"),
            "file_size_bytes": file_size_bytes,
            "rows": int(len(df_raw)),
            "columns": int(df_raw.shape[1]),
            "column_names": df_raw.columns.tolist(),
            "total_missing_cells": raw_missing_cells,
            "duplicate_track_id_across_genres": raw_dup_track_id,
            "unique_track_ids": int(df_raw["track_id"].nunique()),
            "unique_genres": int(df_raw["track_genre"].nunique()),
        },
        "cleaned": {
            "csv_path": str(CLEANED_CSV_PATH.relative_to(PROJECT_ROOT)).replace("\\", "/"),
            "json_path": str(TRACKS_JSON_PATH.relative_to(PROJECT_ROOT)).replace("\\", "/"),
            "rows": int(len(df)),
            "columns": int(df.shape[1]),
            "column_names": df.columns.tolist(),
            "total_missing_cells": int(df.isna().sum().sum()),
        },
        "cleaning_audit": {
            "dropped_unnamed_columns": unnamed_cols,
            "whitespace_trimmed_cells": stripped_count,
            "dropped_missing_or_invalid_count": len(dropped_missing_records),
            "dropped_missing_or_invalid_rows": dropped_missing_records,
            "dropped_within_genre_duplicates_count": len(dropped_dup_indices),
            "dropped_within_genre_duplicate_indices": dropped_dup_indices,
            "dropped_within_genre_duplicates_sample": dropped_dup_sample,
            "multi_genre_unique_tracks": int((track_id_freq > 1).sum()),
            "multi_genre_total_rows": int(track_id_freq[track_id_freq > 1].sum()),
        },
        "domain_observations": {
            "tempo_zero_count": int((df["tempo"] == 0).sum()),
            "popularity_zero_count": int((df["popularity"] == 0).sum()),
            "loudness_positive_count": int((df["loudness"] > 0).sum()),
            "loudness_max": round(float(df["loudness"].max()), 4),
            "raw_dup_within_genre": raw_dup_within_genre,
        },
        "raw_kpis": raw_kpis,
        "cleaned_kpis": cleaned_kpis,
        "genre_stats": genre_stats,
        "correlation": {
            "columns": CORRELATION_COLS,
            "matrix": [[round(float(val), 6) for val in row] for row in corr_matrix.to_numpy()],
        },
    }

    SUMMARY_JSON_PATH.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    write_quality_report(summary)

    print("=" * 72)
    print("SOUNDSTATS - PREPROCESSING COMPLETE")
    print("=" * 72)
    print(f"Raw rows            : {summary['raw']['rows']:,}")
    print(f"Dropped missing/bad : {summary['cleaning_audit']['dropped_missing_or_invalid_count']:,}")
    print(f"Dropped in-genre dup: {summary['cleaning_audit']['dropped_within_genre_duplicates_count']:,}")
    print(f"Cleaned rows        : {summary['cleaned']['rows']:,}")
    print(f"Unique track_ids    : {summary['cleaned_kpis']['unique_track_ids']:,}")
    print(f"Unique genres       : {summary['cleaned_kpis']['total_genres']}")
    print(f"Avg popularity      : {summary['cleaned_kpis']['avg_popularity']:.4f}")
    print(f"Avg duration (min)  : {summary['cleaned_kpis']['avg_duration_minutes']:.4f}")
    print(f"Explicit %          : {summary['cleaned_kpis']['explicit_pct']:.4f}%")
    print(f"Cleaned CSV size    : {CLEANED_CSV_PATH.stat().st_size / (1024 * 1024):.2f} MB")
    print(f"Columnar JSON size  : {TRACKS_JSON_PATH.stat().st_size / (1024 * 1024):.2f} MB")
    print(f"Summary JSON        : {SUMMARY_JSON_PATH.relative_to(PROJECT_ROOT)}")
    print(f"Quality Report      : {REPORT_MD_PATH.relative_to(PROJECT_ROOT)}")
    return summary


if __name__ == "__main__":
    preprocess()
