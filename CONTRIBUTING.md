# Contributing to PULSE

Contributions—especially new real-time visualizers and DSP extractors—are welcome!

## Adding a New Visualizer

1. **Create Fragment Shader (`src/shaders/<name>.frag.js`):**
   - Start with `#version 300 es` at byte 0.
   - Declare explicit `precision highp float;`, `precision highp int;`, and `precision highp sampler2D;`.
   - Use 16-byte-aligned `vec4`/`ivec4` fields inside a `layout(std140) uniform ...` block.
2. **Create Visualizer Class (`src/visualizers/<Name>Visualizer.js`):**
   - Implement `init(gl)`, `render(gl, layout, dtScale)`, `renderHud(ctx, layout)`, and `destroy(gl)`.
   - Use `createImmutableTexture2D` (`gl.texStorage2D`) and `createStd140Ubo` from `src/core/GlUtils.js`.
   - Never swallow shader compile errors—let `VisualizerRegistry` surface setup errors cleanly.
3. **Register Mode (`src/main.js` & `src/ui/HudHeader.js`):**
   - Register your visualizer in `VisualizerRegistry` and add its mode pill button + hotkey.
4. **Add Tests (`tests/`):**
   - Update `tests/shaders.test.js` to validate `#version 300 es`, UBO `std140` alignment, and shader exports.
   - Keep pure math/DSP code separate from DOM APIs so `node --test` executes cleanly without mocks.

## Coding Standards

- Native ES Modules (`.js` extensions in all relative imports).
- Zero runtime npm dependencies.
- Zero allocations inside hot `requestAnimationFrame` audio/render loops.
- Run `npm run check && npm test` before opening a Pull Request.
