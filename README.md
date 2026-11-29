# SOUNDSTATS — Interactive Music Data Explorer

## Deskripsi Proyek

**SOUNDSTATS** adalah website eksplorasi data musik interaktif untuk proyek mata kuliah **Data Visualization** dengan judul **“Eksplorasi Karakteristik Audio dan Popularitas Lagu Berdasarkan Genre Musik pada Spotify”**. Aplikasi web ini dirancang dengan konsep **Explore, Compare, dan Discover** untuk meninjau distribusi genre, membandingkan karakteristik audio antar-genre, menganalisis hubungan fitur audio dengan skor popularitas, serta menelusuri lagu secara individual. Website ini berfokus pada analisis dan visualisasi data (bukan aplikasi streaming atau pemutar musik).

---

## Dataset

- **Sumber Dataset:** [Spotify Tracks Dataset — Yash Dev (Kaggle)](https://www.kaggle.com/datasets/yashdev01/spotify-tracks-dataset)
- **Data Mentah:** `data/raw/spotify-tracks-dataset.csv` (`114.000` baris × `22` kolom)
- **Data Bersih:** `113.549` baris (`89.740` `track_id` unik lintas `114` genre) setelah menghapus `1` baris dengan metadata kosong & `duration_ms = 0`, menghapus `450` baris duplikat identik dalam genre yang sama `(track_id, track_genre)`, membuang kolom indeks `Unnamed`, dan menambahkan kolom `duration_minutes` serta `source_row_index`.
- **Variabel Utama:** `track_id`, `track_name`, `artists`, `album_name`, `track_genre`, `popularity` (`0–100`), `duration_ms`, `duration_minutes`, `explicit`, `danceability`, `energy`, `key`, `loudness`, `mode`, `speechiness`, `acousticness`, `instrumentalness`, `liveness`, `valence`, `tempo`, dan `time_signature`.

---

## Struktur Folder

```text
Data Visualization/
├── index.html
├── README.md
├── assets/
│   ├── css/
│   │   ├── variables.css
│   │   ├── base.css
│   │   ├── layout.css
│   │   ├── components.css
│   │   └── responsive.css
│   └── js/
│       ├── app.js
│       ├── charts.js
│       ├── data-loader.js
│       ├── data-state.js
│       ├── discover.js
│       ├── filters.js
│       ├── genre-explorer.js
│       ├── popularity-lab.js
│       └── track-explorer.js
├── data/
│   ├── raw/
│   │   └── spotify-tracks-dataset.csv
│   └── processed/
│       ├── dataset_summary.json
│       ├── spotify_tracks_cleaned.csv
│       └── tracks_columns.json
├── docs/
│   ├── data-quality-report.md
│   └── raw_inspection_summary.json
└── scripts/
    ├── inspect_dataset.py
    └── preprocess.py
```

---

## Cara Run Proyek

1. **(Opsional) Inspeksi & preprocessing ulang dataset:**
   ```bash
   python scripts/inspect_dataset.py
   python scripts/preprocess.py
   ```
2. **Jalankan local HTTP server pada folder root proyek:**
   ```bash
   python -m http.server 8000 --bind 127.0.0.1
   ```
3. **Buka aplikasi di browser:**
   Kunjungi `http://127.0.0.1:8000` (atau `http://localhost:8000`). Jangan membuka `index.html` langsung lewat protokol `file://` karena browser memblokir `fetch()` dan modul JavaScript.

---

## Penjelasan Visualisasi

### 1. Discover
- **5 KPI Cards:** Menampilkan *Total Tracks* (beserta jumlah `track_id` unik), *Genres*, *Avg Popularity* (beserta median), *Avg Duration*, dan persentase *Explicit* secara dinamis sesuai data aktif.
- **Genre Distribution (Bar Chart):** Menampilkan jumlah lagu per genre dalam format horizontal bar dengan opsi urutan (*Terbanyak*, *Tersedikit*, *A → Z*, *Z → A*) dan batas tampilan (*Top 15*, *Top 20*, *Top 30*, *Semua*), serta mendukung klik bar untuk cross-filter genre.
- **Popularity Distribution (Histogram):** Menampilkan sebaran skor popularitas `0–100` dengan pilihan lebar bin (`5`, `10`, `20`) dan dukungan klik bar untuk memfilter rentang popularitas.
- **Popularity by Genre (Bar Chart):** Membandingkan skor *Median* atau *Mean* popularitas tiap genre dengan opsi urutan tertinggi/terendah dan *Top N*.
- **Explicit Split (Donut Chart):** Menampilkan proporsi lagu *Clean* vs *Explicit* serta mendukung klik segmen untuk cross-filter.

### 2. Genre Explorer
- **Audio Features Heatmap:** Menampilkan nilai agregat (*Mean* atau *Median*) fitur audio skala `0–1` per genre dengan pilihan fitur, pengurutan fitur, dan batas *Top N*; klik sel membuka detail genre.
- **Genre Profile Radar (Radar Chart):** Membandingkan profil `7` fitur audio berskala seragam `0.0–1.0` (`danceability`, `energy`, `valence`, `acousticness`, `instrumentalness`, `speechiness`, `liveness`) hingga maksimal `3` genre sekaligus.
- **Feature Comparison (Bar Chart):** Membandingkan satu metrik spesifik (*Mean*/*Median*) antar-genre, termasuk `popularity`, `loudness`, `tempo`, dan `duration_minutes`.
- **Genre Detail:** Menampilkan ringkasan statistik genre terpilih beserta Top 5 lagu di genre tersebut.

### 3. Popularity Lab
- **Audio Features vs Popularity (Scatter Plot):** Menampilkan sebaran lagu menggunakan `scattergl` dengan pilihan variabel sumbu X dan Y dinamis, pewarnaan (*Explicit Status*, *Genre*, *Popularity Tier*), batas jumlah titik (`10k`, `25k`, `Semua`), kurva *Mean Trend*, serta klik titik untuk membuka detail lagu.
- **Correlation Matrix (Heatmap):** Menghitung dan menampilkan korelasi linear Pearson (`r`) antarvariabel numerik secara langsung dari data aktif; klik sel memuat pasangan variabel tersebut ke Scatter Plot.
- **Popularity by Genre (Box Plot):** Membandingkan persebaran median, kuartil, rata-rata, dan outlier skor popularitas hingga `15` genre terpilih.

### 4. Track Explorer
- **Track Filter & Tracks Table:** Menyediakan pencarian judul lagu/artis, filter rentang lokal (*Tempo*, *Duration*, *Energy*, *Danceability*), pengurutan kolom (*sorting*), pagination (`25`/`50`/`100` baris per halaman), serta modal detail lagu yang menampilkan metadata lengkap dan *Audio Profile Radar* lagu dibanding rata-rata genrenya.
