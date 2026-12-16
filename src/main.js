import { Store, STEP_MS } from './state/Store.js';
import { AudioEngine } from './audio/AudioEngine.js';
import { ViewportController, getChartLayout, getPointerZone } from './core/ViewportController.js';
import { observeHiDpiContainer } from './core/ResizeHelper.js';
import { VisualizerRegistry } from './visualizers/VisualizerRegistry.js';
import { MarketVisualizer } from './visualizers/MarketVisualizer.js';
import { SpectroVisualizer } from './visualizers/SpectroVisualizer.js';
import { HelixVisualizer } from './visualizers/HelixVisualizer.js';
import { ScopeVisualizer } from './visualizers/ScopeVisualizer.js';
import { NebulaVisualizer } from './visualizers/NebulaVisualizer.js';
import { HorizonVisualizer } from './visualizers/HorizonVisualizer.js';
import { CosmosVisualizer } from './visualizers/CosmosVisualizer.js';
import { HudHeader } from './ui/HudHeader.js';
import { TransportController } from './ui/TransportController.js';

(() => {
  'use strict';

  const stageEl = document.getElementById('chart-stage');
  const glCanvas = document.getElementById('gl-canvas');
  const hudCanvas = document.getElementById('hud-canvas');
  const hudCtx = hudCanvas.getContext('2d');
  const emptyOverlay = document.getElementById('empty-overlay');
  const hudControlsEl = document.getElementById('chart-hud-controls');
  const camHudHintEl = document.getElementById('cam-hud-hint');
  const camResetBtn = document.getElementById('cam-reset-btn');
  const trackSubEl = document.getElementById('track-sub');

  const store = new Store();
  const audio = new AudioEngine(store);
  const viewport = new ViewportController(store);
  const hudHeader = new HudHeader(store);
  const registry = new VisualizerRegistry(glCanvas, store);

  try {
    registry.register('market', new MarketVisualizer(store, viewport));
    registry.register('spectro', new SpectroVisualizer(store));
    registry.register('helix', new HelixVisualizer(store));
    registry.register('scope', new ScopeVisualizer(store));
    registry.register('nebula', new NebulaVisualizer(store));
    registry.register('horizon', new HorizonVisualizer(store));
    registry.register('cosmos', new CosmosVisualizer(store));
  } catch (err) {
    hudHeader.setStatus('error', 'SHADER ERR');
    trackSubEl.textContent = err.message;
    console.error('Visualizer shader initialization failed:', err);
  }

  if (registry.errorMsg && registry.gl) {
    trackSubEl.textContent = registry.errorMsg;
  }

  const MODE_KEYS = ['market', 'spectro', 'helix', 'scope', 'nebula', 'horizon', 'cosmos'];
  const is3dMode = () => store.activeMode === 'nebula' || store.activeMode === 'horizon' || store.activeMode === 'cosmos';

  function resetAll() {
    store.resetAll();
    audio.resetDsp();
    hudHeader.updateStats(0, 0, 0);
    hudHeader.syncViewportHUD();
  }

  async function handleFileSelected(file) {
    const cleanName = file.name.replace(/\.[^/.]+$/, '');
    hudHeader.setTrackHeader(cleanName);

    try {
      await audio.loadFile(file);
    } catch (err) {
      if (err?.name === 'NotAllowedError') {
        console.warn('Autoplay blocked; press Play to start:', err);
      } else {
        hudHeader.setStatus('error', 'LOAD ERR');
        trackSubEl.textContent = err?.message || 'Failed to load audio file';
        console.error(err);
        return;
      }
    }

    const engineLabel = registry.gl && !registry.errorMsg
      ? 'WebGL2 UBO · SuperFlux · 3D Shaders'
      : (registry.errorMsg || 'Canvas 2D Fallback');
    transport.onTrackLoaded(file, engineLabel);
    hudHeader.syncViewportHUD();
  }

  const transport = new TransportController({
    store,
    audio,
    hudHeader,
    onFileSelected: handleFileSelected,
    onReset: resetAll
  });

  function switchMode(mode) {
    if (!MODE_KEYS.includes(mode)) return;
    registry.setActive(mode);
    hudHeader.syncMode(mode);
    updateStageCursor(store.hoverX, store.hoverY);
  }

  hudHeader.modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => switchMode(btn.dataset.mode));
  });

  hudHeader.periodButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      hudHeader.periodButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      store.candlePeriod = parseInt(btn.dataset.period, 10);
      store.rebuildCandles();
    });
  });

  hudHeader.gainSlider.addEventListener('input', () => {
    store.sensitivityDrive = parseFloat(hudHeader.gainSlider.value);
    hudHeader.gainLabel.textContent = `${store.sensitivityDrive.toFixed(2)}x`;
  });

  document.getElementById('zoom-in-x-btn').addEventListener('click', () => {
    viewport.zoomX(0.75, store.panFrames > 0 ? 0.5 : 1.0);
    hudHeader.syncViewportHUD();
  });
  document.getElementById('zoom-out-x-btn').addEventListener('click', () => {
    viewport.zoomX(1.333, store.panFrames > 0 ? 0.5 : 1.0);
    hudHeader.syncViewportHUD();
  });
  hudHeader.xRangeLabel.addEventListener('click', () => {
    viewport.resetXZoom();
    hudHeader.syncViewportHUD();
  });
  hudHeader.logScaleBtn.addEventListener('click', () => {
    viewport.toggleScaleMode();
    hudHeader.syncViewportHUD();
  });
  hudHeader.autoYBtn.addEventListener('click', () => {
    if (store.autoScaleY) {
      store.autoScaleY = false;
      store.needsRender = true;
    } else {
      viewport.enableAutoY();
    }
    hudHeader.syncViewportHUD();
  });
  hudHeader.liveSnapBtn.addEventListener('click', () => {
    viewport.snapToLiveEdge();
    hudHeader.syncViewportHUD();
  });
  camResetBtn.addEventListener('click', () => store.resetCamera3D());

  function updateStageCursor(x, y) {
    if (is3dMode()) {
      stageEl.style.cursor = store.dragMode === 'orbit' ? 'grabbing' : 'grab';
      return;
    }
    if (store.activeMode === 'spectro') {
      stageEl.style.cursor = 'crosshair';
      return;
    }
    if (store.activeMode !== 'market') {
      stageEl.style.cursor = 'default';
      return;
    }
    if (store.dragMode === 'y-axis') {
      stageEl.style.cursor = 'ns-resize';
      return;
    }
    if (store.dragMode === 'x-axis') {
      stageEl.style.cursor = 'ew-resize';
      return;
    }
    if (store.dragMode === 'plot') {
      stageEl.style.cursor = 'grabbing';
      return;
    }
    const zone = getPointerZone(x, y, getChartLayout(store.cssW, store.cssH));
    if (zone === 'y-axis') stageEl.style.cursor = 'ns-resize';
    else if (zone === 'x-axis') stageEl.style.cursor = 'ew-resize';
    else if (zone === 'plot') stageEl.style.cursor = 'crosshair';
    else stageEl.style.cursor = 'default';
  }

  stageEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (hudControlsEl.contains(e.target) || camHudHintEl.contains(e.target) || emptyOverlay.contains(e.target)) return;

    const rect = stageEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (is3dMode()) {
      store.dragMode = 'orbit';
      store.dragLastX = x;
      store.dragLastY = y;
      stageEl.setPointerCapture(e.pointerId);
      updateStageCursor(x, y);
      return;
    }

    if (store.activeMode !== 'market') return;
    const zone = getPointerZone(x, y, getChartLayout(store.cssW, store.cssH));
    if (zone === 'other') return;

    store.dragMode = zone;
    store.dragStartX = x;
    store.dragStartY = y;
    store.dragLastX = x;
    store.dragLastY = y;
    store.dragTotalY = 0;

    stageEl.setPointerCapture(e.pointerId);
    updateStageCursor(x, y);
    store.needsRender = true;
  });

  stageEl.addEventListener('pointermove', (e) => {
    const rect = stageEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    store.hoverActive = true;
    store.hoverX = x;
    store.hoverY = y;

    if (store.dragMode === 'orbit') {
      const dx = x - store.dragLastX;
      const dy = y - store.dragLastY;
      store.camTargetYaw -= dx * 0.0065;
      const minPitch = store.activeMode === 'cosmos' ? -1.2 : (store.activeMode === 'horizon' ? 0.08 : -0.08);
      const maxPitch = store.activeMode === 'horizon' ? 0.85 : 1.22;
      store.camTargetPitch = Math.max(minPitch, Math.min(maxPitch, store.camTargetPitch + dy * 0.0055));
      store.dragLastX = x;
      store.dragLastY = y;
      store.needsRender = true;
      return;
    }

    if (store.activeMode === 'market') {
      const layout = getChartLayout(store.cssW, store.cssH);

      if (store.dragMode === 'y-axis') {
        const dy = y - store.dragLastY;
        if (dy !== 0) {
          viewport.zoomY(Math.exp(dy * 0.0075), 0.5);
          hudHeader.syncViewportHUD();
        }
      } else if (store.dragMode === 'x-axis') {
        const dx = x - store.dragLastX;
        if (dx !== 0) {
          viewport.zoomX(Math.exp(-dx * 0.006), 1.0);
          hudHeader.syncViewportHUD();
        }
      } else if (store.dragMode === 'plot') {
        const dx = x - store.dragLastX;
        const dy = y - store.dragLastY;
        store.dragTotalY += Math.abs(dy);

        if (dx !== 0 && store.totalFrames > 0) {
          const framesPerPx = store.visibleFrames / Math.max(1, layout.plotW);
          viewport.panX(dx * framesPerPx);
          hudHeader.syncViewportHUD();
        }

        if (dy !== 0 && (!store.autoScaleY || store.dragTotalY > 14)) {
          const usableMainH = Math.max(1, (layout.mainBottom - layout.mainTop) * 0.88);
          viewport.panY(dy, usableMainH);
          hudHeader.syncViewportHUD();
        }
      }

      store.dragLastX = x;
      store.dragLastY = y;
    }

    updateStageCursor(x, y);
    store.needsRender = true;
  });

  function endChartDrag(e) {
    if (!store.dragMode) return;
    store.dragMode = null;
    if (stageEl.hasPointerCapture(e.pointerId)) {
      stageEl.releasePointerCapture(e.pointerId);
    }
    const rect = stageEl.getBoundingClientRect();
    updateStageCursor(e.clientX - rect.left, e.clientY - rect.top);
    store.needsRender = true;
  }

  stageEl.addEventListener('pointerup', endChartDrag);
  stageEl.addEventListener('pointercancel', endChartDrag);
  stageEl.addEventListener('pointerleave', () => {
    store.hoverActive = false;
    if (!store.dragMode) updateStageCursor(-1, -1);
    store.needsRender = true;
  });

  stageEl.addEventListener('dblclick', (e) => {
    if (hudControlsEl.contains(e.target) || camHudHintEl.contains(e.target) || emptyOverlay.contains(e.target)) return;
    if (is3dMode()) {
      store.resetCamera3D();
      return;
    }
    if (store.activeMode !== 'market') return;
    const rect = stageEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const zone = getPointerZone(x, y, getChartLayout(store.cssW, store.cssH));

    if (zone === 'y-axis') viewport.enableAutoY();
    else if (zone === 'x-axis') viewport.resetXZoom();
    else if (zone === 'plot') {
      viewport.enableAutoY();
      viewport.resetXZoom();
    }
    hudHeader.syncViewportHUD();
  });

  stageEl.addEventListener('wheel', (e) => {
    if (emptyOverlay.contains(e.target)) return;
    if (is3dMode()) {
      e.preventDefault();
      const speed = e.ctrlKey ? 0.008 : 0.0018;
      store.camTargetZoom = Math.max(0.45, Math.min(2.2, store.camTargetZoom * Math.exp(-e.deltaY * speed)));
      store.needsRender = true;
      return;
    }
    if (store.activeMode !== 'market') return;
    e.preventDefault();

    const rect = stageEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const layout = getChartLayout(store.cssW, store.cssH);
    const zone = getPointerZone(x, y, layout);

    if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.25 && store.totalFrames > 0) {
      const framesPerPx = store.visibleFrames / Math.max(1, layout.plotW);
      viewport.panX(-e.deltaX * framesPerPx * 0.85);
      hudHeader.syncViewportHUD();
      return;
    }

    if (zone === 'y-axis' || ((e.altKey || e.shiftKey) && zone === 'plot')) {
      const spanPx = Math.max(1, (layout.mainBottom - layout.mainTop) * 0.88);
      const botPx = layout.mainBottom - (layout.mainBottom - layout.mainTop) * 0.06;
      const anchorRatio = Math.max(0, Math.min(1, (botPx - y) / spanPx));
      viewport.zoomY(Math.exp(e.deltaY * 0.0022), anchorRatio);
      hudHeader.syncViewportHUD();
      return;
    }

    const u = Math.max(0, Math.min(1, (x - layout.plotLeft) / Math.max(1, layout.plotW)));
    const speed = e.ctrlKey ? 0.0085 : 0.0022;
    viewport.zoomX(Math.exp(e.deltaY * speed), store.panFrames > 0 ? u : 1.0);
    hudHeader.syncViewportHUD();
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    if (e.target && e.target.tagName === 'INPUT') return;
    const numIdx = parseInt(e.key, 10);
    if (numIdx >= 1 && numIdx <= MODE_KEYS.length) {
      switchMode(MODE_KEYS[numIdx - 1]);
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      audio.togglePlayPause().catch((err) => console.error(err));
    } else if (e.key === 'm' || e.key === 'M') {
      transport.muteBtn.click();
    } else if (e.key === 'r' || e.key === 'R') {
      resetAll();
    } else if (is3dMode() && (e.key === 'c' || e.key === 'C')) {
      store.resetCamera3D();
    } else if (store.activeMode === 'market' && (e.key === 'a' || e.key === 'A')) {
      hudHeader.autoYBtn.click();
    } else if (store.activeMode === 'market' && (e.key === 'g' || e.key === 'G')) {
      viewport.toggleScaleMode();
      hudHeader.syncViewportHUD();
    } else if (store.activeMode === 'market' && (e.key === 'l' || e.key === 'L' || e.code === 'End')) {
      viewport.snapToLiveEdge();
      hudHeader.syncViewportHUD();
    } else if (store.activeMode === 'market' && (e.key === '=' || e.key === '+')) {
      viewport.zoomX(0.75, store.panFrames > 0 ? 0.5 : 1.0);
      hudHeader.syncViewportHUD();
    } else if (store.activeMode === 'market' && (e.key === '-' || e.key === '_')) {
      viewport.zoomX(1.333, store.panFrames > 0 ? 0.5 : 1.0);
      hudHeader.syncViewportHUD();
    } else if (e.code === 'ArrowRight' && store.hasTrack) {
      audio.audioEl.currentTime = Math.min(audio.audioEl.duration || 0, audio.audioEl.currentTime + 5);
      transport.updateProgressUI();
      audio.syncMediaSessionPosition();
    } else if (e.code === 'ArrowLeft' && store.hasTrack) {
      audio.audioEl.currentTime = Math.max(0, audio.audioEl.currentTime - 5);
      transport.updateProgressUI();
      audio.syncMediaSessionPosition();
    }
  });

  const disconnectResize = observeHiDpiContainer(stageEl, (cssW, cssH, physW, physH, dpr) => {
    store.cssW = cssW;
    store.cssH = cssH;
    store.dpr = dpr;
    if (glCanvas.width !== physW || glCanvas.height !== physH) {
      glCanvas.width = physW;
      glCanvas.height = physH;
      hudCanvas.width = physW;
      hudCanvas.height = physH;
      store.needsRender = true;
    }
  });

  window.addEventListener('beforeunload', () => {
    disconnectResize();
    audio.destroy();
    registry.destroy();
  });

  let lastTs = performance.now();
  let avgDt = STEP_MS;
  let accumMs = 0;
  let pendingMetrics = null;

  function commitFrame(metrics, dtScale) {
    const curSec = audio.audioEl.currentTime || 0;
    store.pushMarketFrame(metrics, curSec, dtScale);
    store.advanceSpectroColumn();
    store.advanceChromaColumn();
    hudHeader.updateStats(metrics.bass, metrics.mel, metrics.speed);
  }

  function tick(now) {
    const dtMs = Math.min(64, Math.max(2, now - lastTs));
    lastTs = now;
    avgDt += 0.1 * (dtMs - avgDt);
    const dtScale = dtMs / STEP_MS;

    if (audio.isPlaying()) {
      if (avgDt >= 12.5) {
        const metrics = audio.sampleFrame(dtScale);
        if (metrics) commitFrame(metrics, dtScale);
      } else {
        const sub = audio.sampleFrame(dtScale);
        if (sub) {
          if (!pendingMetrics) {
            pendingMetrics = { ...sub };
          } else {
            pendingMetrics.vel += sub.vel;
            pendingMetrics.instEnergy = Math.max(pendingMetrics.instEnergy, sub.instEnergy);
            pendingMetrics.bass = Math.max(pendingMetrics.bass, sub.bass);
            pendingMetrics.mel = Math.max(pendingMetrics.mel, sub.mel);
            pendingMetrics.speed = sub.speed;
            pendingMetrics.flux = Math.max(pendingMetrics.flux, sub.flux);
            pendingMetrics.centroidNorm = sub.centroidNorm;
            pendingMetrics.tonality = sub.tonality;
          }
          accumMs += dtMs;
          while (accumMs >= STEP_MS) {
            accumMs -= STEP_MS;
            commitFrame(pendingMetrics, 1.0);
            pendingMetrics = null;
          }
        }
      }
    }

    if (store.activeMode === 'market' && viewport.updateAutoRange(dtScale)) {
      store.needsRender = true;
    }

    if (is3dMode() && store.updateCamera3D(dtScale)) {
      store.needsRender = true;
    }

    if (store.onsetPulse > 0) {
      store.onsetPulse *= Math.pow(0.84, dtScale);
      if (store.onsetPulse < 0.004) store.onsetPulse = 0;
      store.needsRender = true;
    }

    if (store.needsRender) {
      hudCtx.setTransform(store.dpr, 0, 0, store.dpr, 0, 0);
      hudCtx.clearRect(0, 0, store.cssW, store.cssH);
      registry.render(hudCtx);
      store.needsRender = false;
    }

    requestAnimationFrame(tick);
  }

  hudHeader.syncMode(store.activeMode);
  hudHeader.syncViewportHUD();
  requestAnimationFrame(tick);
})();
