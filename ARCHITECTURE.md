# System Architecture

PULSE separates audio ingestion, pure mathematical DSP, viewport camera math, GPU shaders, and UI chrome into strict ES Module boundaries so every computational invariant can be tested in Node.js without DOM dependencies while running natively in browsers with zero build step.

## 1. Module Dependency Graph

```text
index.html
 ├── styles/main.css
 └── src/main.js (Composition Root & 60Hz Paced Render Loop)
      ├── src/state/Store.js               (TypedArray Buffers, Epoch Sync & 3D Camera State)
      ├── src/audio/AudioEngine.js         (Web Audio Graph + L/R Splitter + MediaSession)
      │    └── src/audio/DspPipeline.js    (Pure Math: SuperFlux, Tonality, Chroma, Mel, Stereo)
      ├── src/core/ViewportController.js   (Pure Math: LIN/LOG Transforms, Zoom/Pan, Nice Steps)
      ├── src/core/ResizeHelper.js         (devicePixelContentBoxSize HiDPI Observer)
      ├── src/visualizers/VisualizerRegistry.js (Shared WebGL2 Context & State Isolation)
      │    ├── MarketVisualizer.js         + shaders/market.frag.js
      │    ├── SpectroVisualizer.js        + shaders/spectro.frag.js
      │    ├── HelixVisualizer.js          + shaders/helix.frag.js
      │    ├── ScopeVisualizer.js          + shaders/scope.frag.js
      │    ├── NebulaVisualizer.js         + shaders/nebula.frag.js
      │    ├── HorizonVisualizer.js        + shaders/horizon.frag.js
      │    └── CosmosVisualizer.js         + shaders/cosmos.glsl.js
      └── src/ui/{HudHeader.js, TransportController.js}
```

## 2. Web Audio Signal Graph (`AudioEngine.js`)

```text
<audio> (Blob ObjectURL)
  └── MediaElementAudioSourceNode
        ├──▶ mainAnalyser (fftSize=2048, smoothing=0.0) ──▶ gainNode ──▶ destination
        └──▶ ChannelSplitterNode(2)
               ├── ch 0 ──▶ analyserL (fftSize=1024) ──┐
               └── ch 1 ──▶ analyserR (fftSize=1024) ──┴──▶ zeroGain (0.0) ──▶ destination
```

- **Post-Analyser Volume Control:** Placing `gainNode` after `mainAnalyser` allows muting or adjusting speaker volume without altering visualizer reactivity.
- **Silent Pull Termination:** Connecting `analyserL`/`analyserR` through a `0.0` gain node to `destination` forces all browser audio threads (including Safari and Firefox) to pull stereo samples continuously, while keeping mono MP3 playback intact on the main branch.
- **Blackman `1/N` Compensation:** Web Audio's `getFloatFrequencyData()` returns dBFS scaled by the unnormalized `1/N` Blackman window (`~0.21` peak for a full-scale sine wave). `DspPipeline` multiplies converted linear amplitudes by `4.76` before computing Parseval band energies.

## 3. DSP & Unbounded Momentum Physics (`DspPipeline.js`)

1. **24-Band SuperFlux:** Groups FFT bins into 24 logarithmic bands (`30 Hz – 14 kHz`). Positive flux in band $i$ compares against $\max(prev[i-1..i+1])$, suppressing detuned supersaw and vibrato shimmer while keeping percussive and chord attacks sharp.
2. **Wiener Entropy Tonality Gating:** Computes sub-band spectral flatness (`geomMean / arithMean` over `120–3800 Hz`) so percussive noise (`flatness → 1`) drives rhythmic speed (`onsetRate`) while tonal leads (`flatness → 0`) drive melodic contour (`brightDelta`).
3. **Unbounded Log-Price Velocity:**
   - Instantaneous excitement combines uncapped `RMS`, sub/kick bass, melodic mids/highs, tonal brightness, and leaky `onsetRate`.
   - Velocity integrates sustained `excess = eMed - calmFloor` (boosted by an escalating `streak` factor), macro acceleration (`eMed - eSlow`), and zero-DC-bias beat/melody impulses (`bNorm - bassSlow`, `mNorm - midSlow`, `fluxOsc`, `brightDelta`).
   - `calmFloor` tracks the lower envelope of the song (`<= 0.45` at initialization) so loud climaxes never neutralize themselves and tracks opening mid-drop start climbing immediately.
4. **64-Band Mel & 12-Bin Circle-of-Fifths Chromagram:** Computed in the same single pass over `magLinear` using precomputed `Uint16Array` / `Int8Array` lookup tables (`0` GC allocations inside `requestAnimationFrame`).

## 4. WebGL2 Rendering & GPU Memory Model

Every visualizer runs on a shared `WebGL2RenderingContext` (`alpha: false, antialias: false, depth: false`) paired with a synchronized Canvas 2D overlay (`#hud-canvas`). `VisualizerRegistry` resets `BLEND` and `DEPTH_TEST` before each pass so additive instanced modes (`COSMOS`) never leak state into opaque shaders.

- **Immutable Textures (`gl.texStorage2D`) + Epoch-Safe Resync:**
  - `MarketVisualizer`: `2400×1 RGBA32F` history + `1024×2 RGBA32F` OHLCV candles (`NEAREST` + `texelFetch`).
  - `SpectroVisualizer` / `HorizonVisualizer` / `CosmosVisualizer`: `360×64 RGBA8` spectrogram mirror grid (`256B` incremental single-column upload when active; full `92KB` sync on mode switch or `store.epoch` reset) + `64×1 RGBA8` live EQ/peak texture.
  - `HelixVisualizer`: `180×12 RGBA8` chroma progression ring + `12×1 RGBA8` live pitch-class texture.
  - `NebulaVisualizer`: `64×1 RGBA8` EQ + `12×1 RGBA8` chroma textures feeding spherical-harmonic raymarched SDF displacement.
  - `ScopeVisualizer`: `192×1 RGBA32F` stereo `(M, S, triggeredL, triggeredR)` waveform texture.
- **`std140` Uniform Buffer Objects:** Each shader binds a 16-byte-aligned `vec4`/`ivec4` UBO (`64–96 bytes` across dedicated binding slots `0–6`), updated via a single `gl.bufferSubData()` call.
- **Idle Sleep:** When audio is paused, animations settle, and camera/pointer inputs are idle, `needsRender` remains `false`, reducing GPU and CPU load to `0%`.

## 5. Error Handling & Lifecycle Teardown

- Shader compilation or UBO linking errors throw explicit `Error` objects and surface in UI diagnostics instead of silently hiding behind fallbacks.
- `VisualizerRegistry` compiles and validates all 7 visualizers eagerly at startup, manages `webglcontextlost` / `webglcontextrestored`, and releases all VAOs/UBOs/textures on `destroy()`.
- `beforeunload` revokes `Blob` URLs, disconnects `ResizeObserver`, closes `AudioContext`, and frees GPU resources.
