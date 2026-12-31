# Turbo Lane 3D

Game mobil arcade **3-lane endless runner** bergaya *Subway Surfers* untuk Android & web. Seluruh aset 3D dibuat secara prosedural menggunakan **Blender 4.0** (Python headless script) dan di-render real-time menggunakan **Three.js (WebGL)**, dibungkus menjadi APK Android offline penuh via `WebViewAssetLoader`.

## Fitur Utama
- **17 Aset 3D dari Blender 4.0** (`blender/generate_assets.py` → `blender/assets_showcase.blend` & `web/assets/models/*.glb`):
  - Mobil sport player (`player_car.glb`) dengan roda berputar, kemudi roda depan, dan warna cat dinamis
  - Kendaraan lalu lintas: sedan, SUV/taksi, dan truk boks
  - Rintangan: barikade jalan (lompati!), gerbang rambu atas (merunduk!), dan ramp peluncuran (terbang tinggi!)
  - Koleksi & power-up: koin emas, **Magnet**, **Nitro Boost**, dan **Perisai (Shield)**
  - Pemandangan kota pesisir: 4 varian gedung, pohon palem, dan lampu jalan
- **Kontrol Sentuh Responsif**:
  - Geser **◀ / ▶** pindah jalur (3 jalur)
  - Geser **▲** lompat
  - Geser **▼** fast-drop & merunduk (hydraulic slam) di bawah gerbang
  - *(Keyboard: Panah / WASD / Spasi juga didukung)*
- **Efek Arcade & Audio Sintesis**:
  - Efek partikel percikan, koin, ledakan, speed lines, dan getaran haptik Android
  - Audio efek Web Audio API (tanpa file audio eksternal) + tombol mute
  - Bonus **NYARIS! (+50)** saat menyalip tipis rintangan
  - 6 pilihan warna mobil di menu utama + simpan skor tertinggi & total koin
- **Offline 100% di Android** (ukuran bundle aset hanya ~2,4 MB, termasuk icon aplikasi hasil render **Cycles** di Blender)

## Cara Build Ulang Aset Blender
```bash
blender --background --python blender/generate_assets.py --python-exit-code 1
```

## Cara Build APK Android
Cukup jalankan satu script (tanpa unduh dependensi Maven/Gradle):
```bash
./build_apk.sh
```
File APK hasil build (sudah ditandatangani & terverifikasi v2/v3): `TurboLane3D.apk`

## Struktur Proyek
```
turbo-lane-3d/
├── blender/
│   ├── generate_assets.py      # Script Blender Python pembuat semua model 3D + render icon
│   ├── assets_showcase.blend   # File sumber Blender
│   └── icon_render.png         # Render Cycles untuk icon aplikasi Android
├── web/
│   ├── index.html
│   ├── style.css
│   ├── js/
│   │   ├── game.js             # Engine game Three.js + fisika + spawning + HUD
│   │   └── audio.js            # Synthesizer SFX Web Audio API
│   └── assets/
│       ├── models/*.glb        # 17 model glTF Binary dari Blender
│       └── vendor/             # Three.js & GLTFLoader (offline bundle)
└── android/                    # Proyek Gradle Android (Java + WebViewAssetLoader)
```
