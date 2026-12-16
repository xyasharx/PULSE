# PULSE // Audio Momentum & WebGL2 Visualizer Suite

Real-time, audio-reactive WebGL2 & Web Audio visualizer suite built with zero runtime dependencies using native ES Modules. Upload or drop any `.mp3`, `.wav`, `.ogg`, `.flac`, or `.m4a` file to stream live music into four GPU-accelerated visualizers.

## Visualizer Modes

| Mode | Key | Description |
| :--- | :---: | :--- |
| **MARKET** | `1` | Unbounded compounding momentum trading chart with rolling OHLC candlesticks (`4F`/`6F`/`10F`), dual EMA ribbons, bottom volume bars, beat shockwave beacon, and TradingView-style X/Y zoom & 40-second history panning (`LIN`/`LOG` + `AUTO` scale). |
| **SPECTRO** | `2` | 64-band logarithmic Mel-frequency rolling waterfall spectrogram (`30 Hz – 16 kHz`) paired with a live harmonic equalizer, floating peak-hold caps, spectral centroid tracker, and frequency/musical-note crosshair inspection. |
| **HELIX** | `3` | `@smalin`-inspired Circle-of-Fifths harmonic constellation (`C – G – D – A – E – B – F# – Db – Ab – Eb – Bb – F`) with active chord interval webs, concentric 180-frame harmonic rings, and live tonal center detection. |
| **SCOPE** | `4` | Broadcast 45°-rotated stereo Lissajous goniometer / vectorscope, zero-crossing triggered dual-trace L/R oscilloscope, live phase correlation meter (`-1 .. +1`), stereo width `%`, and L/R peak dBFS meters. |

## Engineering Highlights

- **True Rolling GPU History:** No arbitrary sine/cosine waves. All rolling frames, candlesticks, spectrogram columns, and chromagram rings originate strictly from live `AnalyserNode` PCM & FFT streams (`smoothingTimeConstant = 0.0`).
- **Uncapped Momentum Physics:** Uses 24-band `SuperFlux` vibrato-suppressed onset detection, Wiener entropy tonality gating, spectral centroid melodic contour tracking, and an unbounded leaky onset-density accumulator so escalating beats and melodies climb freely without artificial ceilings.
- **Modern WebGL2 Pipeline:** Immutable single-level `texStorage2D` (`RGBA32F` & `RGBA8`) textures, `std140` Uniform Buffer Objects (UBOs), single-fetch cubic Hermite analytical derivatives, and demand-driven idle GPU sleep when paused.
- **Pixel-Exact HiDPI:** `ResizeObserver` with `device-pixel-content-box` (plus Safari DPR fallback) and native `MediaSession` hardware transport integration.

## Quick Start

> **Important:** Because browser security enforces CORS on `<script type="module">` over `file://`, serve the repository over a local HTTP server (or deploy via GitHub Pages).

```bash
# Clone the repository
git clone https://github.com/<your-username>/pulse-audio-visualizer.git
cd pulse-audio-visualizer

# Option 1: Node static server
npm run dev

# Option 2: Python built-in HTTP server
python3 -m http.server 4173
