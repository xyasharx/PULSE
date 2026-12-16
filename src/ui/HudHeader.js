import { formatLogPrice } from '../core/ViewportController.js';
import { LOG_START } from '../state/Store.js';

export class HudHeader {
  constructor(store) {
    this.store = store;

    this.tickerSymbolEl = document.getElementById('ticker-symbol');
    this.statusPillEl = document.getElementById('status-pill');
    this.statusTextEl = document.getElementById('status-text');
    this.ohlcStripEl = document.getElementById('ohlc-strip');
    this.candleGroupEl = document.getElementById('candle-period-group');
    this.chartHudControlsEl = document.getElementById('chart-hud-controls');
    this.camHudHintEl = document.getElementById('cam-hud-hint');

    this.statO = document.getElementById('stat-o');
    this.statH = document.getElementById('stat-h');
    this.statL = document.getElementById('stat-l');
    this.statC = document.getElementById('stat-c');
    this.statEma = document.getElementById('stat-ema');
    this.statDelta = document.getElementById('stat-delta');

    this.valBass = document.getElementById('val-bass');
    this.valMel = document.getElementById('val-mel');
    this.valSpd = document.getElementById('val-spd');
    this.barBass = document.getElementById('bar-bass');
    this.barMel = document.getElementById('bar-mel');
    this.barSpd = document.getElementById('bar-spd');

    this.modeButtons = Array.from(document.querySelectorAll('.mode-switcher button[data-mode]'));
    this.periodButtons = Array.from(document.querySelectorAll('#candle-period-group button[data-period]'));
    this.gainSlider = document.getElementById('gain-slider');
    this.gainLabel = document.getElementById('gain-label');

    this.liveSnapBtn = document.getElementById('live-snap-btn');
    this.xRangeLabel = document.getElementById('x-range-label');
    this.logScaleBtn = document.getElementById('log-scale-btn');
    this.autoYBtn = document.getElementById('auto-y-btn');
  }

  syncMode(mode) {
    this.modeButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });
    const isMarket = mode === 'market';
    const is3d = mode === 'nebula' || mode === 'horizon' || mode === 'cosmos';
    this.ohlcStripEl.classList.toggle('hidden', !isMarket);
    this.candleGroupEl.classList.toggle('hidden', !isMarket);
    this.chartHudControlsEl.classList.toggle('hidden', !isMarket);
    this.camHudHintEl.classList.toggle('hidden', !is3d);
  }

  syncViewportHUD() {
    const s = this.store;
    const secs = s.visibleFrames / 60;
    this.xRangeLabel.textContent = `${secs >= 10 ? secs.toFixed(0) : secs.toFixed(1)}s`;
    this.autoYBtn.classList.toggle('active', s.autoScaleY);
    this.logScaleBtn.classList.toggle('active', s.isLogScale);
    this.liveSnapBtn.classList.toggle('hidden', s.panFrames < 0.5);
  }

  updateStats(bass = this.store.latestBass, mel = this.store.latestMel, speed = this.store.latestSpeed) {
    const s = this.store;
    if (s.candles.length > 0) {
      const cur = s.candles[s.candles.length - 1];
      const isBull = cur.close >= cur.open;
      const netPct = (Math.exp(Math.min(30, s.logPrice - LOG_START)) - 1) * 100;

      this.statO.textContent = formatLogPrice(cur.open);
      this.statH.textContent = formatLogPrice(cur.high);
      this.statL.textContent = formatLogPrice(cur.low);
      this.statC.textContent = formatLogPrice(cur.close);
      this.statEma.textContent = formatLogPrice(s.emaFast);

      this.statC.className = `v ${isBull ? 'bull' : 'bear'}`;
      const isNetUp = netPct >= 0;
      this.statDelta.className = `v ${isNetUp ? 'bull' : 'bear'}`;
      const absNet = Math.abs(netPct);
      const netStr = absNet >= 1e6
        ? `${(netPct / 1e6).toFixed(1)}M`
        : (absNet >= 1000 ? `${(netPct / 1000).toFixed(1)}K` : netPct.toFixed(1));
      this.statDelta.textContent = `${isNetUp ? '+' : ''}${netStr}%`;
    } else {
      this.statO.textContent = '--';
      this.statH.textContent = '--';
      this.statL.textContent = '--';
      this.statC.textContent = '--';
      this.statEma.textContent = '--';
      this.statDelta.textContent = '--';
      this.statC.className = 'v';
      this.statDelta.className = 'v';
    }

    const bPct = Math.round(bass * 100);
    const mPct = Math.round(mel * 100);
    const sPct = Math.round(speed * 100);
    this.valBass.textContent = bPct;
    this.valMel.textContent = mPct;
    this.valSpd.textContent = sPct;
    this.barBass.style.width = `${bPct}%`;
    this.barMel.style.width = `${mPct}%`;
    this.barSpd.style.width = `${sPct}%`;
  }

  setTrackHeader(cleanName) {
    this.tickerSymbolEl.textContent = cleanName.toUpperCase();
  }

  setStatus(kind, text) {
    this.statusPillEl.className = kind ? `status-pill ${kind}` : 'status-pill';
    this.statusTextEl.textContent = text;
  }
}
