import { formatTime } from '../core/ViewportController.js';

export class TransportController {
  constructor({ store, audio, hudHeader, onFileSelected, onReset }) {
    this.store = store;
    this.audio = audio;
    this.hudHeader = hudHeader;
    this.onFileSelected = onFileSelected;
    this.onReset = onReset;

    this.fileInput = document.getElementById('file-input');
    this.topUploadBtn = document.getElementById('top-upload-btn');
    this.heroUploadBtn = document.getElementById('hero-upload-btn');
    this.emptyOverlay = document.getElementById('empty-overlay');
    this.dropOverlay = document.getElementById('drop-overlay');

    this.playBtn = document.getElementById('play-btn');
    this.playIcon = document.getElementById('play-icon');
    this.trackNameEl = document.getElementById('track-name');
    this.trackSubEl = document.getElementById('track-sub');
    this.scrubber = document.getElementById('scrubber');
    this.scrubberFill = document.getElementById('scrubber-fill');
    this.scrubberThumb = document.getElementById('scrubber-thumb');
    this.timeCurEl = document.getElementById('time-cur');
    this.timeDurEl = document.getElementById('time-dur');
    this.volSlider = document.getElementById('vol-slider');
    this.muteBtn = document.getElementById('mute-btn');
    this.volIcon = document.getElementById('vol-icon');
    this.resetBtn = document.getElementById('reset-btn');

    this.dragCounter = 0;
    this.bindEvents();
    this.setupMediaSessionHandlers();
    this.updatePlaybackUI();
    this.updateVolumeIcon();
  }

  bindEvents() {
    this.topUploadBtn.addEventListener('click', () => this.fileInput.click());
    this.heroUploadBtn.addEventListener('click', () => this.fileInput.click());
    this.fileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) this.onFileSelected(file);
      this.fileInput.value = '';
    });

    window.addEventListener('dragenter', (e) => {
      e.preventDefault();
      this.dragCounter += 1;
      this.dropOverlay.classList.add('active');
    });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('dragleave', (e) => {
      e.preventDefault();
      this.dragCounter = Math.max(0, this.dragCounter - 1);
      if (this.dragCounter === 0) this.dropOverlay.classList.remove('active');
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      this.dragCounter = 0;
      this.dropOverlay.classList.remove('active');
      const file = e.dataTransfer?.files?.[0];
      if (file) this.onFileSelected(file);
    });

    const el = this.audio.audioEl;
    this.playBtn.addEventListener('click', () => this.audio.togglePlayPause().catch((err) => {
      this.hudHeader.setStatus('error', 'AUDIO ERR');
      console.error(err);
    }));
    el.addEventListener('play', () => {
      this.updatePlaybackUI();
      this.audio.syncMediaSessionPosition();
    });
    el.addEventListener('pause', () => {
      this.updatePlaybackUI();
      this.audio.syncMediaSessionPosition();
    });
    el.addEventListener('ended', () => this.updatePlaybackUI());
    el.addEventListener('loadedmetadata', () => {
      this.updateProgressUI();
      this.audio.syncMediaSessionPosition();
    });
    el.addEventListener('timeupdate', () => {
      if (!this.store.isScrubbing) this.updateProgressUI();
    });
    el.addEventListener('error', () => {
      const code = el.error?.code;
      this.hudHeader.setStatus('error', code === 4 ? 'UNSUPPORTED' : 'DECODE ERR');
      this.audio.setMediaPlaybackState('none');
      this.store.needsRender = true;
    });

    const seekFromPointer = (clientX) => {
      if (!this.store.hasTrack || !Number.isFinite(el.duration) || el.duration <= 0) return;
      const rect = this.scrubber.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      el.currentTime = ratio * el.duration;
      this.updateProgressUI();
      this.audio.syncMediaSessionPosition();
    };

    this.scrubber.addEventListener('pointerdown', (e) => {
      if (!this.store.hasTrack) return;
      this.store.isScrubbing = true;
      this.scrubber.classList.add('dragging');
      this.scrubber.setPointerCapture(e.pointerId);
      seekFromPointer(e.clientX);
    });
    this.scrubber.addEventListener('pointermove', (e) => {
      if (this.store.isScrubbing) seekFromPointer(e.clientX);
    });
    this.scrubber.addEventListener('pointerup', (e) => {
      if (!this.store.isScrubbing) return;
      this.store.isScrubbing = false;
      this.scrubber.classList.remove('dragging');
      if (this.scrubber.hasPointerCapture(e.pointerId)) {
        this.scrubber.releasePointerCapture(e.pointerId);
      }
    });
    this.scrubber.addEventListener('pointercancel', (e) => {
      if (!this.store.isScrubbing) return;
      this.store.isScrubbing = false;
      this.scrubber.classList.remove('dragging');
      if (this.scrubber.hasPointerCapture(e.pointerId)) {
        this.scrubber.releasePointerCapture(e.pointerId);
      }
    });

    this.volSlider.addEventListener('input', () => {
      this.store.volume = parseFloat(this.volSlider.value);
      this.store.muted = this.store.volume === 0;
      this.audio.setVolume(this.store.volume, this.store.muted);
      this.updateVolumeIcon();
    });
    this.muteBtn.addEventListener('click', () => {
      this.store.muted = !this.store.muted;
      if (!this.store.muted && this.store.volume === 0) {
        this.store.volume = 0.7;
        this.volSlider.value = '0.7';
      }
      this.audio.setVolume(this.store.volume, this.store.muted);
      this.updateVolumeIcon();
    });

    this.resetBtn.addEventListener('click', () => this.onReset());
  }

  setupMediaSessionHandlers() {
    if (!('mediaSession' in navigator)) return;
    const el = this.audio.audioEl;
    const handlers = [
      ['play', () => { if (this.store.hasTrack) this.audio.togglePlayPause(true); }],
      ['pause', () => { if (this.store.hasTrack) this.audio.togglePlayPause(false); }],
      ['seekbackward', (details) => {
        if (!this.store.hasTrack) return;
        el.currentTime = Math.max(0, el.currentTime - (details.seekOffset || 5));
        this.updateProgressUI();
        this.audio.syncMediaSessionPosition();
      }],
      ['seekforward', (details) => {
        if (!this.store.hasTrack) return;
        el.currentTime = Math.min(el.duration || 0, el.currentTime + (details.seekOffset || 5));
        this.updateProgressUI();
        this.audio.syncMediaSessionPosition();
      }],
      ['seekto', (details) => {
        if (!this.store.hasTrack || !Number.isFinite(details.seekTime)) return;
        el.currentTime = Math.max(0, Math.min(el.duration || 0, details.seekTime));
        this.updateProgressUI();
        this.audio.syncMediaSessionPosition();
      }]
    ];
    for (const [action, fn] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, fn);
      } catch {
        // Unsupported action
      }
    }
  }

  onTrackLoaded(file, engineStatusText) {
    this.emptyOverlay.classList.add('hidden');
    this.playBtn.disabled = false;
    this.trackNameEl.textContent = file.name;
    this.trackSubEl.textContent = `${(file.size / (1024 * 1024)).toFixed(2)} MB · ${engineStatusText}`;
    this.updatePlaybackUI();
    this.updateProgressUI();
  }

  updatePlaybackUI() {
    const el = this.audio.audioEl;
    const playing = this.store.hasTrack && !el.paused && !el.ended;

    if (!this.store.hasTrack) {
      this.hudHeader.setStatus('', 'STANDBY');
      this.audio.setMediaPlaybackState('none');
    } else if (playing) {
      this.hudHeader.setStatus('live', 'LIVE FEED');
      this.audio.setMediaPlaybackState('playing');
    } else {
      this.hudHeader.setStatus('paused', el.ended ? 'ENDED' : 'PAUSED');
      this.audio.setMediaPlaybackState('paused');
    }

    this.playIcon.innerHTML = playing
      ? '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>'
      : '<polygon points="6 4 20 12 6 20 6 4"/>';
    this.store.needsRender = true;
  }

  updateProgressUI() {
    const el = this.audio.audioEl;
    const cur = el.currentTime || 0;
    const dur = el.duration || 0;
    this.timeCurEl.textContent = formatTime(cur);
    this.timeDurEl.textContent = formatTime(dur);

    const pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
    this.scrubberFill.style.width = `${pct}%`;
    this.scrubberThumb.style.left = `${pct}%`;
    this.scrubber.setAttribute('aria-valuenow', String(Math.round(pct)));
  }

  updateVolumeIcon() {
    const silent = this.store.muted || this.store.volume === 0;
    this.volIcon.innerHTML = silent
      ? '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>'
      : '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>';
  }
}
