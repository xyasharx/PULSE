# PULSE // Audio Momentum & WebGL2 Visualizer Suite

Real-time, audio-reactive WebGL2 & Web Audio visualizer suite built with zero runtime dependencies using native ES Modules. Upload or drop any `.mp3`, `.wav`, `.ogg`, `.flac`, or `.m4a` file to stream live music into seven GPU-accelerated 2D & 3D visualizers.

**[Live Demo → xyasharx.github.io/PULSE](https://xyasharx.github.io/PULSE/)**

## Visualizer Modes

| Mode | Key | Description |
| :--- | :---: | :--- |
| **MARKET** | `1` | Unbounded compounding momentum trading chart with rolling OHLC candlesticks (`4F`/`6F`/`10F`), dual EMA ribbons, bottom volume bars, beat shockwave beacon, and TradingView-style X/Y zoom & 40-second history panning (`LIN`/`LOG` + `AUTO` scale). |
| **SPECTRO** | `2` | 64-band logarithmic Mel-frequency rolling waterfall spectrogram (`30 Hz – 16 kHz`) paired with a live harmonic equalizer, floating peak-hold caps, spectral centroid tracker, and frequency/musical-note crosshair inspection. |
| **HELIX** | `3` | `@smalin`-inspired Circle-of-Fifths harmonic constellation (`C – G – D – A – E – B – F# – Db – Ab – Eb – Bb – F`) with active chord interval webs, concentric 180-frame harmonic rings, and live tonal center detection. |
| **SCOPE** | `4` | Broadcast 45°-rotated stereo Lissajous goniometer / vectorscope, zero-crossing triggered dual-trace L/R oscilloscope, live phase correlation meter (`-1 .. +1`), stereo width `%`, and L/R peak dBFS meters. |
| **NEBULA** | `5` | 3D raymarched liquid-crystal aurora orb deformed in spherical coordinates by the live 64-band EQ and 12-note chromagram, with `smin` orbiting droplets, iridescent Fresnel shading, and mirror ocean reflections. |
| **HORIZON** | `6` | Infinite 3D scrolling spectral canyon heightfield projected from the live `360×64` rolling spectrogram buffer with bisection refinement, `fwidth()` wireframe contours, and a sliced astral sun. |
| **COSMOS** | `7` | 2,400-instance WebGL2 hardware-instanced 3D spiral galaxy (`drawArraysInstanced`) launching additive Gaussian bokeh rings along golden-angle harmonic arms. |

## Engineering Highlights

- **True Rolling GPU History:** No arbitrary sine/cosine waves. All candlesticks, spectrogram canyons, harmonic rings, and 3D galaxy waves originate strictly from live `AnalyserNode` PCM & FFT streams (`smoothingTimeConstant = 0.0`).
- **Uncapped Momentum Physics:** Uses 24-band `SuperFlux` vibrato-suppressed onset detection, Wiener entropy tonality gating, spectral centroid melodic contour tracking, and an unbounded leaky onset-density accumulator so escalating beats and melodies climb freely without artificial ceilings.
- **Modern WebGL2 Pipeline:** Immutable single-level `texStorage2D` (`RGBA32F` & `RGBA8`) textures, `std140` Uniform Buffer Objects (UBOs), single-fetch cubic Hermite analytical derivatives, ACES filmic tone mapping, and demand-driven idle GPU sleep when paused.
- **Pixel-Exact HiDPI:** `ResizeObserver` with `device-pixel-content-box` (plus Safari DPR fallback) and native `MediaSession` hardware transport integration.

## Quick Start

> **Important:** Because browsers enforce CORS on `<script type="module">` over `file://`, serve the repository over a local HTTP server (or open the live GitHub Pages site).

```bash
git clone https://github.com/xyasharx/PULSE.git
cd PULSE

# Option 1: Node static server
npm run dev

# Option 2: Python built-in HTTP server
python3 -m http.server 4173
