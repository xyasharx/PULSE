export class VisualizerRegistry {
  constructor(canvas, store) {
    this.canvas = canvas;
    this.store = store;
    this.gl = null;
    this.vao = null;
    this.visualizers = new Map();
    this.activeKey = null;
    this.contextLost = false;
    this.errorMsg = null;

    this.initContext();
  }

  initContext() {
    const gl = this.canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance'
    });
    if (!gl) {
      this.errorMsg = 'WebGL2 unavailable (Canvas 2D fallback)';
      return;
    }

    this.gl = gl;
    this.vao = gl.createVertexArray();

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.vao = this.gl.createVertexArray();
      for (const viz of this.visualizers.values()) {
        viz.init(this.gl);
      }
      this.store.marketDirty = true;
      this.store.spectroDirtyCol = true;
      this.store.chromaDirtyCol = true;
      this.store.scopeDirty = true;
      this.store.needsRender = true;
    });
  }

  register(key, visualizer) {
    this.visualizers.set(key, visualizer);
    if (this.gl && !this.contextLost) {
      try {
        visualizer.init(this.gl);
      } catch (err) {
        this.errorMsg = `${key} init failed: ${err.message}`;
        throw err;
      }
    }
    if (!this.activeKey) {
      this.activeKey = key;
    }
  }

  setActive(key) {
    if (!this.visualizers.has(key)) {
      throw new Error(`Unknown visualizer mode "${key}"`);
    }
    this.activeKey = key;
    this.store.activeMode = key;
    this.store.needsRender = true;
  }

  getActive() {
    return this.visualizers.get(this.activeKey) || null;
  }

  render(hudCtx) {
    const viz = this.getActive();
    if (!viz) return;

    let glOk = false;
    if (this.gl && !this.contextLost && this.canvas.width > 0 && this.canvas.height > 0) {
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      this.gl.disable(this.gl.BLEND);
      this.gl.disable(this.gl.DEPTH_TEST);
      this.gl.bindVertexArray(this.vao);
      glOk = viz.renderGl(this.gl, this.canvas.width, this.canvas.height);
    }

    viz.renderHud(hudCtx, glOk);
  }

  destroy() {
    if (this.gl) {
      for (const viz of this.visualizers.values()) {
        viz.destroy(this.gl);
      }
      if (this.vao) this.gl.deleteVertexArray(this.vao);
    }
    this.visualizers.clear();
  }
}
