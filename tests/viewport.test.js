import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { Store, MIN_VISIBLE, MAX_VISIBLE, DEFAULT_VISIBLE } from '../src/state/Store.js';
import {
  ViewportController,
  getChartLayout,
  getPointerZone,
  getNiceLinearStep,
  formatRealPrice,
  formatTime
} from '../src/core/ViewportController.js';

describe('ViewportController & TradingView Navigation Math', () => {
  it('converts cleanly between LIN and LOG scale modes without range drift', () => {
    const store = new Store();
    const vp = new ViewportController(store);

    const origMin = store.viewMinDisp;
    const origMax = store.viewMaxDisp;
    assert.equal(store.isLogScale, false);

    vp.toggleScaleMode();
    assert.equal(store.isLogScale, true);
    assert.ok(store.viewMaxDisp > store.viewMinDisp);

    vp.toggleScaleMode();
    assert.equal(store.isLogScale, false);
    assert.ok(Math.abs(store.viewMinDisp - origMin) < 1e-6);
    assert.ok(Math.abs(store.viewMaxDisp - origMax) < 1e-6);
  });

  it('clamps X zoom between MIN_VISIBLE and MAX_VISIBLE and anchors cursor when panned', () => {
    const store = new Store();
    const vp = new ViewportController(store);

    for (let i = 0; i < 1000; i++) {
      store.pushMarketFrame({
        vel: 0.001, instEnergy: 0.3, bass: 0.2, mel: 0.2,
        speed: 0.2, flux: 0.1, centroidNorm: 0.4, tonality: 0.7
      }, i / 60, 1.0);
    }

    vp.zoomX(0.01);
    assert.equal(store.visibleFrames, MIN_VISIBLE);

    vp.zoomX(1000);
    assert.equal(store.visibleFrames, MAX_VISIBLE);

    vp.resetXZoom();
    assert.equal(store.visibleFrames, DEFAULT_VISIBLE);
    assert.equal(store.panFrames, 0);

    // Pan left into history and zoom anchored at center u=0.5
    vp.panX(200);
    assert.equal(store.panFrames, 200);
    const oldAnchorRel = -store.panFrames - 0.5 * store.visibleFrames;
    vp.zoomX(0.5, 0.5);
    const newAnchorRel = -store.panFrames - 0.5 * store.visibleFrames;
    assert.ok(Math.abs(oldAnchorRel - newAnchorRel) < 1e-6);
  });

  it('disables autoScaleY on Y-zoom/pan and recovers on enableAutoY', () => {
    const store = new Store();
    const vp = new ViewportController(store);

    vp.zoomY(0.5, 0.5);
    assert.equal(store.autoScaleY, false);
    vp.enableAutoY();
    assert.equal(store.autoScaleY, true);
  });

  it('detects pointer zones and formats TradingView steps & prices cleanly', () => {
    const layout = getChartLayout(1200, 700);
    assert.equal(getPointerZone(400, 300, layout), 'plot');
    assert.equal(getPointerZone(layout.plotRight + 20, 300, layout), 'y-axis');
    assert.equal(getPointerZone(400, layout.plotBottom + 10, layout), 'x-axis');

    assert.equal(getNiceLinearStep(37), 50);
    assert.equal(formatRealPrice(0), '0');
    assert.equal(formatRealPrice(15200), '15.2K');
    assert.equal(formatRealPrice(2450000), '2.45M');
    assert.equal(formatTime(125.4, true), '02:05.4');
  });
});
