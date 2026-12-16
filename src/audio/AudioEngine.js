import { DspPipeline } from './DspPipeline.js';

export class AudioEngine {
  constructor(store) {
    this.store = store;
    this.audioEl = new Audio();
    this.audioEl.preload = 'metadata';

    this.currentObjectUrl = null;
    this.audioCtx = null;
    this.mediaSource = null;
    this.mainAnalyser = null;
    this.gainNode = null;
    this.splitter = null;
    this.analyserL = null;
    this.analyserR = null;
    this.zeroGain = null;

    this.freqDb = null;
    this.timeFloats = null;
    this.stereoL = null;
    this.stereoR = null;
    this.dsp = null;
  }

  async ensureGraph() {
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        throw new Error('Web Audio API is not supported in this browser.');
      }

      this.audioCtx = new AudioCtx({ latencyHint: 'interactive' });

      this.mainAnalyser = new AnalyserNode(this.audioCtx, {
        fftSize: 2048,
        smoothingTimeConstant: 0.0
      });

      this.mediaSource = this.audioCtx.createMediaElementSource(this.audioEl);
      this.gainNode = new GainNode(this.audioCtx, {
        gain: this.store.muted ? 0 : this.store.volume
      });

      // Main playback path (post-analyser gain keeps visualizers active even when muted)
      this.mediaSource.connect(this.mainAnalyser);
      this.mainAnalyser.connect(this.gainNode);
      this.gainNode.connect(this.audioCtx.destination);

      // Stereo L/R tap via ChannelSplitterNode terminated into 0-gain sink so all browsers pull frames
      this.splitter = new ChannelSplitterNode(this.audioCtx, { numberOfOutputs: 2 });
      this.analyserL = new AnalyserNode(this.audioCtx, { fftSize: 1024, smoothingTimeConstant: 0.0 });
      this.analyserR = new AnalyserNode(this.audioCtx, { fftSize: 1024, smoothingTimeConstant: 0.0 });
      this.zeroGain = new GainNode(this.audioCtx, { gain: 0.0 });

      this.mediaSource.connect(this.splitter);
      this.splitter.connect(this.analyserL, 0);
      this.splitter.connect(this.analyserR, 1);
      this.analyserL.connect(this.zeroGain);
      this.analyserR.connect(this.zeroGain);
      this.zeroGain.connect(this.audioCtx.destination);

      this.freqDb = new Float32Array(this.mainAnalyser.frequencyBinCount);
      this.timeFloats = new Float32Array(this.mainAnalyser.fftSize);
      this.stereoL = new Float32Array(this.analyserL.fftSize);
      this.stereoR = new Float32Array(this.analyserR.fftSize);

      this.dsp = new DspPipeline(this.audioCtx.sampleRate, this.mainAnalyser.fftSize);
    }

    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }
  }

  isPlaying() {
    return (
      this.store.hasTrack &&
      !this.audioEl.paused &&
      !this.audioEl.ended &&
      this.audioCtx !== null &&
      this.audioCtx.state === 'running'
    );
  }

  sampleFrame(dtScale) {
    if (!this.dsp || !this.mainAnalyser) return null;

    this.mainAnalyser.getFloatFrequencyData(this.freqDb);
    this.mainAnalyser.getFloatTimeDomainData(this.timeFloats);
    const metrics = this.dsp.processFrame(this.freqDb, this.timeFloats, this.store, dtScale);

    if (this.analyserL && this.analyserR) {
      this.analyserL.getFloatTimeDomainData(this.stereoL);
      this.analyserR.getFloatTimeDomainData(this.stereoR);
      this.dsp.processStereoScope(this.stereoL, this.stereoR, this.store);
    }

    return metrics;
  }

  resetDsp() {
    if (this.dsp) this.dsp.reset();
  }

  setVolume(volume, muted) {
    if (!this.gainNode || !this.audioCtx) return;
    this.gainNode.gain.setTargetAtTime(muted ? 0 : volume, this.audioCtx.currentTime, 0.015);
  }

  async loadFile(file) {
    if (!file) throw new Error('No audio file provided.');
    if (this.currentObjectUrl) {
      URL.revokeObjectURL(this.currentObjectUrl);
      this.currentObjectUrl = null;
    }

    const cleanName = file.name.replace(/\.[^/.]+$/, '');
    this.currentObjectUrl = URL.createObjectURL(file);

    this.store.resetAll();
    this.resetDsp();
    this.store.hasTrack = true;
    this.store.trackTitle = cleanName;

    this.syncMediaSessionMetadata(cleanName);

    this.audioEl.src = this.currentObjectUrl;
    this.audioEl.load();

    await this.ensureGraph();
    await this.audioEl.play();
  }

  async togglePlayPause(forceState = null) {
    if (!this.store.hasTrack) return;
    await this.ensureGraph();
    const shouldPlay = forceState !== null ? forceState : (this.audioEl.paused || this.audioEl.ended);
    if (shouldPlay) {
      if (this.audioEl.ended) this.audioEl.currentTime = 0;
      await this.audioEl.play();
    } else {
      this.audioEl.pause();
    }
    this.syncMediaSessionPosition();
  }

  syncMediaSessionMetadata(cleanName) {
    if (!('mediaSession' in navigator)) return;
    let title = cleanName;
    let artist = 'Audio Momentum Feed';
    const sepIdx = cleanName.indexOf(' - ');
    if (sepIdx > 0) {
      artist = cleanName.slice(0, sepIdx).trim();
      title = cleanName.slice(sepIdx + 3).trim();
    }
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist,
        album: 'PULSE Visualizer Suite'
      });
    } catch {
      // Unsupported metadata construction
    }
  }

  syncMediaSessionPosition() {
    if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') return;
    const dur = this.audioEl.duration;
    const pos = this.audioEl.currentTime;
    if (Number.isFinite(dur) && dur > 0 && Number.isFinite(pos) && pos >= 0 && pos <= dur) {
      try {
        navigator.mediaSession.setPositionState({
          duration: dur,
          playbackRate: this.audioEl.playbackRate || 1.0,
          position: pos
        });
      } catch {
        // Ignore transient duration/position races during seek
      }
    }
  }

  setMediaPlaybackState(stateStr) {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = stateStr;
    }
  }

  destroy() {
    if (this.currentObjectUrl) {
      URL.revokeObjectURL(this.currentObjectUrl);
      this.currentObjectUrl = null;
    }
    this.audioEl.pause();
    this.audioEl.removeAttribute('src');
    this.audioEl.load();
    if (this.audioCtx && this.audioCtx.state !== 'closed') {
      this.audioCtx.close().catch(() => {});
    }
  }
}
