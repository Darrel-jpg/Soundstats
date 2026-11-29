"""Inspect the raw Spotify Tracks dataset and print a comprehensive data audit."""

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
INSPECTION_JSON_PATH = PROJECT_ROOT / "docs" / "raw_inspection_summary.json"

NUMERIC_BOUNDS = {
    "popularity": (0, 100),
    "duration_ms": (1, None),
    "danceability": (0.0, 1.0),
    "energy": (0.0, 1.0),
    "key": (0, 11),
    "loudness": (-60.0, 5.0),
    "mode": (0, 1),
    "speechiness": (0.0, 1.0),
    "acousticness": (0.0, 1.0),
    "instrumentalness": (0.0, 1.0),
    "liveness": (0.0, 1.0),
    "valence": (0.0, 1.0),
    "tempo": (0.0001, None),
    "time_signature": (0, 5),
}


def find_raw_csv() -> Path:
    """Locate the raw CSV file inside data/raw."""
    if RAW_DATA_PATH.exists():
        return RAW_DATA_PATH
    raw_dir = PROJECT_ROOT / "data" / "raw"
    csv_files = sorted(raw_dir.glob("*.csv"))
    if not csv_files:
        raise FileNotFoundError(f"No CSV file found in {raw_dir}")
    return csv_files[0]


def inspect_dataset() -> dict:
    """Run full inspection on the raw dataset and print findings."""
    csv_path = find_raw_csv()
    file_size_bytes = csv_path.stat().st_size

    # Read with keep_default_na=True to detect standard missing values
    df = pd.read_csv(csv_path, low_memory=False)

    print("=" * 72)
    print("SOUNDSTATS - RAW DATASET INSPECTION")
    print("=" * 72)
    print(f"File path       : {csv_path.relative_to(PROJECT_ROOT)}")
    print(f"File size       : {file_size_bytes:,} bytes ({file_size_bytes / (1024 * 1024):.2f} MB)")
    print(f"Rows x Columns  : {df.shape[0]:,} x {df.shape[1]}")
    print()

    print("--- COLUMNS & DATA TYPES ---")
    columns_info = []
    for idx, col in enumerate(df.columns):
        missing = int(df[col].isna().sum())
        missing_pct = (missing / len(df)) * 100 if len(df) else 0.0
        nunique = int(df[col].nunique(dropna=True))
        dtype_str = str(df[col].dtype)
        columns_info.append(
            {
                "index": idx,
                "name": col,
                "dtype": dtype_str,
                "non_null": int(df[col].notna().sum()),
                "missing": missing,
                "missing_pct": round(missing_pct, 6),
                "nunique": nunique,
            }
        )
        print(
            f"[{idx:02d}] {col!r:20s} | dtype={dtype_str:10s} | "
            f"missing={missing:5d} ({missing_pct:.4f}%) | unique={nunique:,}"
        )

    print()
    print("--- MISSING VALUES DETAILS ---")
    rows_with_na = df[df.isna().any(axis=1)]
    print(f"Rows with any missing value: {len(rows_with_na):,}")
    if len(rows_with_na) > 0:
        print(rows_with_na.to_string())

    # Check whitespace-only strings in text columns
    print()
    print("--- BLANK / WHITESPACE-ONLY TEXT VALUES ---")
    text_cols = df.select_dtypes(include=["object", "string"]).columns.tolist()
    blank_counts = {}
    for col in text_cols:
        s = df[col].dropna().astype(str)
        blank_count = int((s.str.strip() == "").sum())
        blank_counts[col] = blank_count
        if blank_count > 0:
            print(f"  {col}: {blank_count} blank string(s)")
    if all(v == 0 for v in blank_counts.values()):
        print("  None found.")

    # Inspect index/unnamed columns
    print()
    print("--- UNNAMED / INDEX COLUMN CHECK ---")
    unnamed_cols = [c for c in df.columns if c.startswith("Unnamed")]
    print(f"Unnamed columns: {unnamed_cols}")
    if len(unnamed_cols) >= 2:
        c0, c1 = unnamed_cols[0], unnamed_cols[1]
        equal_check = bool((df[c0] == df[c1]).all())
        print(f"  {c0!r} == {c1!r} for all rows? {equal_check}")
        is_seq = bool((df[c0] == np.arange(len(df))).all())
        print(f"  {c0!r} equals 0..N-1 sequential index? {is_seq}")
    elif len(unnamed_cols) == 1:
        c0 = unnamed_cols[0]
        is_seq = bool((df[c0] == np.arange(len(df))).all())
        print(f"  {c0!r} equals 0..N-1 sequential index? {is_seq}")

    # Core data columns (excluding Unnamed index columns)
    content_cols = [c for c in df.columns if not c.startswith("Unnamed")]

    print()
    print("--- DUPLICATE ANALYSIS ---")
    dup_full_content = int(df.duplicated(subset=content_cols).sum())
    dup_track_id = int(df["track_id"].duplicated().sum()) if "track_id" in df.columns else 0
    dup_track_id_genre = (
        int(df.duplicated(subset=["track_id", "track_genre"]).sum())
        if {"track_id", "track_genre"}.issubset(df.columns)
        else 0
    )
    dup_name_artist = (
        int(df.duplicated(subset=["track_name", "artists"]).sum())
        if {"track_name", "artists"}.issubset(df.columns)
        else 0
    )
    dup_name_artist_genre = (
        int(df.duplicated(subset=["track_name", "artists", "track_genre"]).sum())
        if {"track_name", "artists", "track_genre"}.issubset(df.columns)
        else 0
    )

    print(f"Exact duplicate rows (ignoring Unnamed index cols): {dup_full_content:,}")
    print(f"Duplicate track_id across whole dataset           : {dup_track_id:,}")
    print(f"Duplicate (track_id, track_genre)                 : {dup_track_id_genre:,}")
    print(f"Duplicate (track_name, artists)                   : {dup_name_artist:,}")
    print(f"Duplicate (track_name, artists, track_genre)      : {dup_name_artist_genre:,}")

    if "track_id" in df.columns:
        track_id_counts = df["track_id"].value_counts()
        multi_genre_tracks = track_id_counts[track_id_counts > 1]
        print(f"Unique track_ids                                  : {len(track_id_counts):,}")
        print(f"track_ids appearing >1 time                       : {len(multi_genre_tracks):,}")
        if dup_track_id_genre > 0:
            sample_same_genre_dups = df[df.duplicated(subset=["track_id", "track_genre"], keep=False)].sort_values(
                ["track_id", "track_genre"]
            )
            print("Sample duplicate (track_id, track_genre) rows (first 10):")
            print(
                sample_same_genre_dups[
                    ["track_id", "track_name", "artists", "popularity", "track_genre"]
                ]
                .head(10)
                .to_string()
            )

    print()
    print("--- NUMERIC RANGE & VALIDITY CHECKS ---")
    numeric_summary = {}
    for col, (low, high) in NUMERIC_BOUNDS.items():
        if col not in df.columns:
            continue
        series = pd.to_numeric(df[col], errors="coerce")
        below_low = int((series < low).sum()) if low is not None else 0
        above_high = int((series > high).sum()) if high is not None else 0
        zero_count = int((series == 0).sum())
        stats = {
            "min": float(series.min()),
            "p25": float(series.quantile(0.25)),
            "median": float(series.median()),
            "mean": float(series.mean()),
            "p75": float(series.quantile(0.75)),
            "max": float(series.max()),
            "std": float(series.std()),
            "below_expected": below_low,
            "above_expected": above_high,
            "zero_count": zero_count,
        }
        numeric_summary[col] = stats
        print(
            f"{col:18s} | min={stats['min']:10.4f} | med={stats['median']:10.4f} | "
            f"mean={stats['mean']:10.4f} | max={stats['max']:10.4f} | "
            f"below={below_low:5d} | above={above_high:5d} | zeros={zero_count:6d}"
        )

    print()
    print("--- CATEGORICAL / DISCRETE CHECKS ---")
    explicit_counts = {}
    if "explicit" in df.columns:
        vc_exp = df["explicit"].value_counts(dropna=False)
        explicit_counts = {str(k): int(v) for k, v in vc_exp.items()}
        print(f"explicit value counts: {explicit_counts}")

    for discrete_col in ["key", "mode", "time_signature"]:
        if discrete_col in df.columns:
            vc = df[discrete_col].value_counts(dropna=False).sort_index()
            print(f"{discrete_col} value counts: { {str(k): int(v) for k, v in vc.items()} }")

    genre_counts_summary = {}
    if "track_genre" in df.columns:
        vc_genre = df["track_genre"].value_counts(dropna=False)
        genre_counts_summary = {
            "unique_genres": int(len(vc_genre)),
            "min_tracks_per_genre": int(vc_genre.min()),
            "max_tracks_per_genre": int(vc_genre.max()),
            "median_tracks_per_genre": float(vc_genre.median()),
            "non_1000_genres": {str(k): int(v) for k, v in vc_genre[vc_genre != 1000].items()},
        }
        print(
            f"track_genre: {genre_counts_summary['unique_genres']} genres | "
            f"tracks/genre min={genre_counts_summary['min_tracks_per_genre']}, "
            f"max={genre_counts_summary['max_tracks_per_genre']}, "
            f"median={genre_counts_summary['median_tracks_per_genre']}"
        )
        if genre_counts_summary["non_1000_genres"]:
            print(f"Genres with count != 1000: {genre_counts_summary['non_1000_genres']}")
        else:
            print("Every genre has exactly 1,000 rows in raw dataset.")

    # Save structured JSON inspection summary for documentation/verification
    summary = {
        "file_path": str(csv_path.relative_to(PROJECT_ROOT)).replace("\\", "/"),
        "file_size_bytes": file_size_bytes,
        "rows": int(df.shape[0]),
        "columns": int(df.shape[1]),
        "unnamed_columns": unnamed_cols,
        "columns_info": columns_info,
        "rows_with_missing": int(len(rows_with_na)),
        "missing_row_indices": [int(i) for i in rows_with_na.index.tolist()],
        "blank_text_counts": blank_counts,
        "duplicates": {
            "exact_content_rows": dup_full_content,
            "duplicate_track_id": dup_track_id,
            "duplicate_track_id_and_genre": dup_track_id_genre,
            "duplicate_name_and_artists": dup_name_artist,
            "duplicate_name_artists_genre": dup_name_artist_genre,
            "unique_track_ids": int(df["track_id"].nunique()) if "track_id" in df.columns else 0,
        },
        "numeric_summary": numeric_summary,
        "explicit_counts": explicit_counts,
        "genre_summary": genre_counts_summary,
    }

    INSPECTION_JSON_PATH.parent.mkdir(parents=True, exist_ok=True)
    INSPECTION_JSON_PATH.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print()
    print(f"Saved JSON summary to: {INSPECTION_JSON_PATH.relative_to(PROJECT_ROOT)}")
    return summary


if __name__ == "__main__":
    inspect_dataset()
