import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  Store,
  CAP,
  SPECTRO_COLS,
  CHROMA_RING_COLS
} from '../src/state/Store.js';

describe('Store Rolling History & Candlestick Grouping', () => {
  it('syncs spectroGridBytes & chromaGridBytes, increments epoch on reset, and settles damped 3D camera', () => {
    const store = new Store();
    const initialEpoch = store.epoch;

    store.melLevels[10] = 0.8;
    store.advanceSpectroColumn();
    const sCol = store.spectroHeadCol;
    assert.ok(store.spectroGridBytes[(10 * SPECTRO_COLS + sCol) * 4] > 200);

    store.chromaCoF[3] = 0.9;
    store.advanceChromaColumn();
    const cCol = store.chromaHeadCol;
    assert.ok(store.chromaGridBytes[(3 * CHROMA_RING_COLS + cCol) * 4] > 220);

    assert.equal(store.audioPhase, 0);
    store.pushMarketFrame({
      vel: 0.005, instEnergy: 0.6, bass: 0.5, mel: 0.5,
      speed: 0.4, flux: 0.3, centroidNorm: 0.5, tonality: 0.8
    }, 0.5, 1.0);
    assert.ok(store.audioPhase > 0);

    store.resetAll();
    assert.equal(store.epoch, initialEpoch + 1);
    assert.equal(store.totalFrames, 0);
    assert.equal(store.audioPhase, 0);

    store.camTargetYaw = 1.0;
    let moved = false;
    for (let i = 0; i < 120; i++) {
      if (store.updateCamera3D(1.0)) moved = true;
    }
    assert.equal(moved, true);
    assert.equal(store.updateCamera3D(1.0), false);
  });

  it('initializes at baseline LOG_START (100.0) with empty candles', () => {
    const store = new Store();
    assert.equal(store.totalFrames, 0);
    assert.equal(store.candles.length, 0);
    assert.ok(Math.abs(Math.exp(store.logPrice) - 100.0) < 1e-9);
  });

  it('groups frames accurately into OHLC candles across K=6 and re-groups dynamically to K=4', () => {
    const store = new Store();
    store.candlePeriod = 6;

    for (let i = 0; i < 13; i++) {
      store.pushMarketFrame({
        vel: 0.01,
        instEnergy: 0.5,
        bass: 0.4,
        mel: 0.3,
        speed: 0.2,
        flux: 0.25,
        centroidNorm: 0.5,
        tonality: 0.8
      }, i / 60, 1.0);
    }

    assert.equal(store.totalFrames, 13);
    assert.equal(store.candles.length, 3);
    assert.equal(store.liveFrames, 1);

    const c0 = store.candles[0];
    assert.ok(c0.close > c0.open);
    assert.equal(c0.isLive, false);
    assert.equal(store.candles[2].isLive, true);

    store.candlePeriod = 4;
    store.rebuildCandles();
    assert.equal(store.candles.length, 4);
    assert.equal(store.liveFrames, 1);
  });

  it('caps recorded frames cleanly at CAP=2400 and wraps spectrogram & chroma ring cursors', () => {
    const store = new Store();
    for (let i = 0; i < CAP + 50; i++) {
      store.pushMarketFrame({
        vel: 0.001,
        instEnergy: 0.2,
        bass: 0.1,
        mel: 0.1,
        speed: 0.1,
        flux: 0.05,
        centroidNorm: 0.3,
        tonality: 0.5
      }, i / 60, 1.0);
      store.advanceSpectroColumn();
      store.advanceChromaColumn();
    }

    assert.equal(store.totalFrames, CAP + 50);
    assert.equal(store.spectroRecordedCols, SPECTRO_COLS);
    assert.equal(store.chromaRecordedCols, CHROMA_RING_COLS);
    assert.ok(store.spectroHeadCol >= 0 && store.spectroHeadCol < SPECTRO_COLS);
    assert.ok(store.chromaHeadCol >= 0 && store.chromaHeadCol < CHROMA_RING_COLS);
  });
});
