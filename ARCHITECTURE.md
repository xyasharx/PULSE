#### `ARCHITECTURE.md`
```markdown
# System Architecture

PULSE separates audio ingestion, pure mathematical DSP, viewport camera math, GPU shaders, and UI chrome into strict ES Module boundaries so every computational invariant can be tested in Node.js without DOM dependencies while running natively in browsers with zero build step.

## 1. Module Dependency Graph

```text
index.html
 ├── styles/main.css
 └── src/main.js (Composition Root & 60Hz Paced Render Loop)
      ├── src/state/Store.js            (TypedArray Ring/Shift Buffers & App State)
      ├── src/audio/AudioEngine.js      (Web Audio Graph + L/R Splitter + MediaSession)
      │    └── src/audio/DspPipeline.js (Pure Math: SuperFlux, Tonality, Chroma, Mel, Stereo)
      ├── src/core/ViewportController.js (Pure Math: LIN/LOG Transforms, Zoom/Pan, Nice Steps)
      ├── src/core/ResizeHelper.js      (devicePixelContentBoxSize HiDPI Observer)
      ├── src/visualizers/VisualizerRegistry.js (Shared WebGL2 Context & Lifecycle)
      │    ├── MarketVisualizer.js  + shaders/market.frag.js
      │    ├── SpectroVisualizer.js + shaders/spectro.frag.js
      │    ├── HelixVisualizer.js   + shaders/helix.frag.js
      │    └── ScopeVisualizer.js   + shaders/scope.frag.js
      └── src/ui/{HudHeader.js, TransportController.js}
