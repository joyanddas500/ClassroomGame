import type { SoundboardId, VoiceEffectType } from '../types/room.ts';

interface RemoteAudioNodes {
  stream: MediaStream;
  audioEl: HTMLAudioElement;
  source: MediaStreamAudioSourceNode;
  panner: PannerNode;
  gain: GainNode;
}

export class SpatialVoiceEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  private rawMicStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private effectInput: GainNode | null = null;
  private effectOutput: GainNode | null = null;
  private effectTeardowns: (() => void)[] = [];
  private analyser: AnalyserNode | null = null;
  private analyserBins: Uint8Array<ArrayBuffer> | null = null;

  private outgoingDest: MediaStreamAudioDestinationNode | null = null;
  private monitorGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private breezeStop: (() => void) | null = null;
  private musicEnabled = true;

  private remotePeers = new Map<string, RemoteAudioNodes>();
  private impulseBuffer: AudioBuffer | null = null;

  private currentEffect: VoiceEffectType = 'natural';
  private micMuted = true;
  private monitorEnabled = false;
  private audioMuted = false;

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.audioMuted ? 0 : 1;
      this.masterGain.connect(this.ctx.destination);

      this.outgoingDest = this.ctx.createMediaStreamDestination();
      this.effectInput = this.ctx.createGain();
      this.effectOutput = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyserBins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

      this.monitorGain = this.ctx.createGain();
      this.monitorGain.gain.value = this.monitorEnabled ? 0.85 : 0;

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicEnabled ? 0.22 : 0;
      this.musicGain.connect(this.masterGain);

      this.effectOutput.connect(this.analyser);
      this.effectOutput.connect(this.outgoingDest);
      this.effectOutput.connect(this.monitorGain);
      this.monitorGain.connect(this.masterGain);

      this.rebuildEffectChain(this.currentEffect);
      this.startForestMusicLoop();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public setMusicEnabled(enabled: boolean) {
    this.musicEnabled = enabled;
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(enabled ? 0.22 : 0, this.ctx.currentTime, 0.25);
    }
  }

  public isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  private startForestMusicLoop() {
    if (!this.ctx || !this.musicGain || this.musicTimer) return;
    const ctx = this.ctx;

    // 1. Soft Forest Breeze (gentle filtered noise swelled by slow LFO)
    const noiseLen = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < noiseLen; i += 1) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.03 * white) / 1.03;
      lastOut = data[i];
    }
    const breezeSrc = ctx.createBufferSource();
    breezeSrc.buffer = buf;
    breezeSrc.loop = true;

    const breezeFilter = ctx.createBiquadFilter();
    breezeFilter.type = 'bandpass';
    breezeFilter.frequency.value = 380;
    breezeFilter.Q.value = 0.7;

    const breezeGain = ctx.createGain();
    breezeGain.gain.value = 0.08;

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.11;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.045;
    lfo.connect(lfoDepth).connect(breezeGain.gain);

    breezeSrc.connect(breezeFilter).connect(breezeGain).connect(this.musicGain);
    breezeSrc.start();
    lfo.start();

    this.breezeStop = () => {
      try {
        breezeSrc.stop();
        lfo.stop();
        breezeSrc.disconnect();
        lfo.disconnect();
      } catch {
        // ignore
      }
    };

    // 2. Calm Forest Acoustic Pad Chords & Delicate Bird Chirps
    const chords = [
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [146.83, 220.0, 261.63, 349.23], // Dm7
      [233.08, 293.66, 349.23, 440.0], // Bbmaj7
      [196.0, 261.63, 329.63, 392.0], // C6/G
    ];
    let step = 0;

    const playForestBar = () => {
      if (!this.ctx || !this.musicGain || !this.musicEnabled || this.audioMuted) return;
      const now = this.ctx.currentTime;
      const chord = chords[step % chords.length];
      step += 1;

      chord.forEach((freq, idx) => {
        const osc = this.ctx!.createOscillator();
        const g = this.ctx!.createGain();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(idx === 0 ? 0.065 : 0.042, now + 1.1);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 4.1);
        osc.connect(g).connect(this.musicGain!);
        osc.start(now);
        osc.stop(now + 4.2);
      });

      // Soft forest songbird motif every other bar
      if (step % 2 === 1) {
        const chirpNotes = [1318.5, 1567.98, 1760.0];
        const delay = 0.9 + Math.random() * 1.4;
        chirpNotes.slice(0, 2 + (step % 2)).forEach((nf, ni) => {
          const bOsc = this.ctx!.createOscillator();
          const bg = this.ctx!.createGain();
          const st = now + delay + ni * 0.14;
          bOsc.type = 'sine';
          bOsc.frequency.setValueAtTime(nf, st);
          bOsc.frequency.exponentialRampToValueAtTime(nf * 1.12, st + 0.08);
          bg.gain.setValueAtTime(0.0001, st);
          bg.gain.linearRampToValueAtTime(0.032, st + 0.02);
          bg.gain.exponentialRampToValueAtTime(0.0001, st + 0.11);
          bOsc.connect(bg).connect(this.musicGain!);
          bOsc.start(st);
          bOsc.stop(st + 0.13);
        });
      }
    };

    playForestBar();
    this.musicTimer = setInterval(playForestBar, 4000);
  }

  public async enableMic(): Promise<{ ok: boolean; error?: string }> {
    const ctx = this.ensureContext();
    if (this.rawMicStream) {
      this.setMicMuted(false);
      return { ok: true };
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      return { ok: false, error: 'Microphone capture is not supported in this browser.' };
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      this.rawMicStream = stream;
      this.micSource = ctx.createMediaStreamSource(stream);
      if (this.effectInput) {
        this.micSource.connect(this.effectInput);
      }
      this.setMicMuted(false);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Microphone permission denied.',
      };
    }
  }

  public setMicMuted(muted: boolean) {
    this.micMuted = muted;
    if (this.rawMicStream) {
      for (const track of this.rawMicStream.getAudioTracks()) {
        track.enabled = !muted;
      }
    }
    if (this.effectInput && this.ctx) {
      this.effectInput.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.02);
    }
  }

  public isMicMuted(): boolean {
    return this.micMuted;
  }

  public hasMicActive(): boolean {
    return Boolean(this.rawMicStream);
  }

  public setMonitorEnabled(enabled: boolean) {
    this.monitorEnabled = enabled;
    if (this.monitorGain && this.ctx) {
      this.monitorGain.gain.setTargetAtTime(enabled ? 0.85 : 0, this.ctx.currentTime, 0.02);
    }
  }

  public setAudioMuted(muted: boolean) {
    this.audioMuted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.02);
    }
  }

  public isAudioMuted(): boolean {
    return this.audioMuted;
  }

  public getOutgoingStream(): MediaStream | null {
    this.ensureContext();
    return this.outgoingDest?.stream ?? null;
  }

  public setVoiceEffect(effect: VoiceEffectType) {
    this.currentEffect = effect;
    if (this.ctx && this.effectInput && this.effectOutput) {
      this.rebuildEffectChain(effect);
    }
  }

  public getVoiceLevel(): number {
    if (!this.analyser || !this.analyserBins || this.micMuted || !this.rawMicStream) {
      return 0;
    }
    this.analyser.getByteTimeDomainData(this.analyserBins);
    let sumSq = 0;
    for (let i = 0; i < this.analyserBins.length; i += 1) {
      const normalized = (this.analyserBins[i] - 128) / 128;
      sumSq += normalized * normalized;
    }
    const rms = Math.sqrt(sumSq / this.analyserBins.length);
    return Math.min(1, rms * 3.8);
  }

  private getReverbBuffer(ctx: AudioContext): AudioBuffer {
    if (this.impulseBuffer) return this.impulseBuffer;
    const duration = 1.9;
    const length = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch += 1) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < length; i += 1) {
        const decay = Math.pow(1 - i / length, 2.6);
        data[i] = (Math.random() * 2 - 1) * decay * 0.55;
      }
    }
    this.impulseBuffer = buffer;
    return buffer;
  }

  private makeDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
    const samples = 256;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    const deg = Math.PI / 180;
    for (let i = 0; i < samples; i += 1) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  private rebuildEffectChain(effect: VoiceEffectType) {
    const ctx = this.ctx;
    const input = this.effectInput;
    const output = this.effectOutput;
    if (!ctx || !input || !output) return;

    for (const fn of this.effectTeardowns) fn();
    this.effectTeardowns = [];
    try {
      input.disconnect();
    } catch {
      // ignore if disconnected
    }

    const trackNode = <T extends AudioNode>(node: T): T => {
      this.effectTeardowns.push(() => {
        try {
          node.disconnect();
        } catch {
          // ignore
        }
      });
      return node;
    };

    const trackOsc = (osc: OscillatorNode) => {
      this.effectTeardowns.push(() => {
        try {
          osc.stop();
          osc.disconnect();
        } catch {
          // ignore
        }
      });
    };

    const comp = trackNode(ctx.createDynamicsCompressor());
    comp.threshold.value = -20;
    comp.ratio.value = 4;

    if (effect === 'natural') {
      const air = trackNode(ctx.createBiquadFilter());
      air.type = 'highshelf';
      air.frequency.value = 3400;
      air.gain.value = 2.5;
      input.connect(comp).connect(air).connect(output);
      return;
    }

    if (effect === 'robot') {
      const bandpass = trackNode(ctx.createBiquadFilter());
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 880;
      bandpass.Q.value = 1.3;

      const modGain = trackNode(ctx.createGain());
      modGain.gain.value = 0.5;

      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 56;
      const oscScale = trackNode(ctx.createGain());
      oscScale.gain.value = 0.5;
      osc.connect(oscScale).connect(modGain.gain);
      osc.start();
      trackOsc(osc);

      const comb = trackNode(ctx.createDelay(0.1));
      comb.delayTime.value = 0.012;
      const combMix = trackNode(ctx.createGain());
      combMix.gain.value = 0.55;

      input.connect(comp).connect(bandpass).connect(modGain);
      modGain.connect(output);
      modGain.connect(comb).connect(combMix).connect(output);
      return;
    }

    if (effect === 'helium' || effect === 'deep') {
      // Dual-tap Doppler pitch shifter
      const isUp = effect === 'helium';
      const delayA = trackNode(ctx.createDelay(0.25));
      const delayB = trackNode(ctx.createDelay(0.25));
      delayA.delayTime.value = 0.045;
      delayB.delayTime.value = 0.045;

      const gainA = trackNode(ctx.createGain());
      const gainB = trackNode(ctx.createGain());

      const lfoA = ctx.createOscillator();
      const lfoB = ctx.createOscillator();
      lfoA.type = 'sawtooth';
      lfoB.type = 'sawtooth';
      const rate = isUp ? 5.2 : 3.2;
      lfoA.frequency.value = rate;
      lfoB.frequency.value = rate;

      const depthA = trackNode(ctx.createGain());
      const depthB = trackNode(ctx.createGain());
      const depthVal = isUp ? -0.022 : 0.026;
      depthA.gain.value = depthVal;
      depthB.gain.value = depthVal;

      lfoA.connect(depthA).connect(delayA.delayTime);
      lfoB.connect(depthB).connect(delayB.delayTime);

      const envLfo = ctx.createOscillator();
      envLfo.type = 'sine';
      envLfo.frequency.value = rate;
      const envGainA = trackNode(ctx.createGain());
      const envGainB = trackNode(ctx.createGain());
      envGainA.gain.value = 0.45;
      envGainB.gain.value = -0.45;
      gainA.gain.value = 0.55;
      gainB.gain.value = 0.55;
      envLfo.connect(envGainA).connect(gainA.gain);
      envLfo.connect(envGainB).connect(gainB.gain);

      const eq = trackNode(ctx.createBiquadFilter());
      eq.type = isUp ? 'highshelf' : 'lowpass';
      eq.frequency.value = isUp ? 2200 : 1050;
      if (isUp) eq.gain.value = 5.5;

      const now = ctx.currentTime;
      lfoA.start(now);
      lfoB.start(now + 0.5 / rate);
      envLfo.start(now);
      trackOsc(lfoA);
      trackOsc(lfoB);
      trackOsc(envLfo);

      input.connect(comp);
      comp.connect(delayA).connect(gainA).connect(eq);
      comp.connect(delayB).connect(gainB).connect(eq);
      eq.connect(output);
      return;
    }

    if (effect === 'radio') {
      const hp = trackNode(ctx.createBiquadFilter());
      hp.type = 'highpass';
      hp.frequency.value = 480;

      const lp = trackNode(ctx.createBiquadFilter());
      lp.type = 'lowpass';
      lp.frequency.value = 2400;

      const shaper = trackNode(ctx.createWaveShaper());
      shaper.curve = this.makeDistortionCurve(28);
      shaper.oversample = '2x';

      const boost = trackNode(ctx.createGain());
      boost.gain.value = 1.15;

      input.connect(comp).connect(hp).connect(lp).connect(shaper).connect(boost).connect(output);
      return;
    }

    // 'cathedral' hall reverb
    const dry = trackNode(ctx.createGain());
    dry.gain.value = 0.72;

    const wet = trackNode(ctx.createGain());
    wet.gain.value = 0.65;

    const convolver = trackNode(ctx.createConvolver());
    convolver.buffer = this.getReverbBuffer(ctx);

    const echo = trackNode(ctx.createDelay(0.5));
    echo.delayTime.value = 0.21;
    const echoGain = trackNode(ctx.createGain());
    echoGain.gain.value = 0.24;

    input.connect(comp);
    comp.connect(dry).connect(output);
    comp.connect(convolver).connect(wet).connect(output);
    comp.connect(echo).connect(echoGain).connect(output);
  }

  public updateListener(
    x: number,
    y: number,
    z: number,
    fwdX: number,
    fwdY: number,
    fwdZ: number,
  ) {
    if (!this.ctx) return;
    const listener = this.ctx.listener;
    const t = this.ctx.currentTime;
    if (listener.positionX) {
      listener.positionX.setValueAtTime(x, t);
      listener.positionY.setValueAtTime(y, t);
      listener.positionZ.setValueAtTime(z, t);
      listener.forwardX.setValueAtTime(fwdX, t);
      listener.forwardY.setValueAtTime(fwdY, t);
      listener.forwardZ.setValueAtTime(fwdZ, t);
      listener.upX.setValueAtTime(0, t);
      listener.upY.setValueAtTime(1, t);
      listener.upZ.setValueAtTime(0, t);
    } else {
      listener.setPosition(x, y, z);
      listener.setOrientation(fwdX, fwdY, fwdZ, 0, 1, 0);
    }
  }

  public attachRemoteStream(peerId: string, stream: MediaStream) {
    const ctx = this.ensureContext();
    this.detachRemoteStream(peerId);

    // Muted audio element keeps Chrome WebRTC audio pipeline active
    const audioEl = document.createElement('audio');
    audioEl.srcObject = stream;
    audioEl.muted = true;
    void audioEl.play().catch(() => {
      // Autoplay will unlock on next gesture
    });

    const source = ctx.createMediaStreamSource(stream);
    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 3.5;
    panner.maxDistance = 42;
    panner.rolloffFactor = 1.35;

    const gain = ctx.createGain();
    gain.gain.value = 1.0;

    source.connect(panner).connect(gain).connect(this.masterGain!);
    this.remotePeers.set(peerId, { stream, audioEl, source, panner, gain });
  }

  public updatePeerSpatial(peerId: string, x: number, y: number, z: number, isOnStage: boolean) {
    const peer = this.remotePeers.get(peerId);
    if (!peer || !this.ctx) return;
    const t = this.ctx.currentTime;
    peer.panner.refDistance = isOnStage ? 22 : 3.8;
    if (peer.panner.positionX) {
      peer.panner.positionX.setValueAtTime(x, t);
      peer.panner.positionY.setValueAtTime(y + 1.4, t);
      peer.panner.positionZ.setValueAtTime(z, t);
    } else {
      peer.panner.setPosition(x, y + 1.4, z);
    }
  }

  public detachRemoteStream(peerId: string) {
    const existing = this.remotePeers.get(peerId);
    if (!existing) return;
    try {
      existing.source.disconnect();
      existing.panner.disconnect();
      existing.gain.disconnect();
      existing.audioEl.srcObject = null;
    } catch {
      // ignore
    }
    this.remotePeers.delete(peerId);
  }

  public playSpatialSoundboard(
    soundId: SoundboardId,
    x: number,
    y: number,
    z: number,
    isOnStage = false,
  ) {
    if (this.audioMuted) return;
    const ctx = this.ensureContext();
    const t = ctx.currentTime;

    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = isOnStage ? 22 : 4.5;
    panner.maxDistance = 45;
    panner.rolloffFactor = 1.2;
    if (panner.positionX) {
      panner.positionX.setValueAtTime(x, t);
      panner.positionY.setValueAtTime(y + 1.2, t);
      panner.positionZ.setValueAtTime(z, t);
    } else {
      panner.setPosition(x, y + 1.2, z);
    }
    panner.connect(this.masterGain!);

    if (soundId === 'chime') {
      const freqs = [523.25, 659.25, 783.99, 1046.5];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t + idx * 0.06);
        g.gain.setValueAtTime(0.0001, t + idx * 0.06);
        g.gain.exponentialRampToValueAtTime(0.16, t + idx * 0.06 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + idx * 0.06 + 0.65);
        osc.connect(g).connect(panner);
        osc.start(t + idx * 0.06);
        osc.stop(t + idx * 0.06 + 0.7);
      });
    } else if (soundId === 'bass') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(145, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.55);
      g.gain.setValueAtTime(0.36, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      osc.connect(g).connect(panner);
      osc.start(t);
      osc.stop(t + 0.62);
    } else {
      // Clap burst
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.25), ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < ch.length; i += 1) {
        ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.045));
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1400;
      bp.Q.value = 1.1;
      const g = ctx.createGain();
      g.gain.value = 0.35;
      src.connect(bp).connect(g).connect(panner);
      src.start(t);
    }

    setTimeout(() => {
      try {
        panner.disconnect();
      } catch {
        // ignore
      }
    }, 1000);
  }

  public playOrbPickup(isGold: boolean) {
    if (this.audioMuted) return;
    const ctx = this.ensureContext();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = isGold ? 'triangle' : 'sine';
    const base = isGold ? 740 : 560;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(base * 1.48, t + 0.14);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    osc.connect(g).connect(this.masterGain!);
    osc.start(t);
    osc.stop(t + 0.24);
  }

  public playJumpSfx() {
    if (this.audioMuted) return;
    const ctx = this.ensureContext();
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, t);
    osc.frequency.exponentialRampToValueAtTime(340, t + 0.11);
    g.gain.setValueAtTime(0.1, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    osc.connect(g).connect(this.masterGain!);
    osc.start(t);
    osc.stop(t + 0.14);
  }

  public playGameStartSfx() {
    if (this.audioMuted) return;
    const ctx = this.ensureContext();
    const t = ctx.currentTime;
    [392, 493.88, 587.33, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t + idx * 0.075);
      g.gain.setValueAtTime(0.16, t + idx * 0.075);
      g.gain.exponentialRampToValueAtTime(0.0001, t + idx * 0.075 + 0.28);
      osc.connect(g).connect(this.masterGain!);
      osc.start(t + idx * 0.075);
      osc.stop(t + idx * 0.075 + 0.3);
    });
  }

  public playBatWhoosh() {
    if (this.audioMuted) return;
    const ctx = this.ensureContext();
    const t = ctx.currentTime;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.16), ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i += 1) {
      ch[i] = (Math.random() * 2 - 1) * Math.sin((i / ch.length) * Math.PI);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900, t);
    bp.frequency.exponentialRampToValueAtTime(320, t + 0.15);
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.value = 0.25;
    src.connect(bp).connect(g).connect(this.masterGain!);
    src.start(t);
  }

  public playCritterHit(kind: 'mouse' | 'cockroach' | 'snake') {
    if (this.audioMuted) return;
    const ctx = this.ensureContext();
    const t = ctx.currentTime;

    const thud = ctx.createOscillator();
    const tg = ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(kind === 'snake' ? 160 : 210, t);
    thud.frequency.exponentialRampToValueAtTime(65, t + 0.12);
    tg.gain.setValueAtTime(0.32, t);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    thud.connect(tg).connect(this.masterGain!);
    thud.start(t);
    thud.stop(t + 0.15);

    const fx = ctx.createOscillator();
    const fg = ctx.createGain();
    fx.type = kind === 'mouse' ? 'sine' : kind === 'snake' ? 'sawtooth' : 'square';
    if (kind === 'mouse') {
      fx.frequency.setValueAtTime(1150, t + 0.02);
      fx.frequency.exponentialRampToValueAtTime(1850, t + 0.11);
    } else if (kind === 'snake') {
      fx.frequency.setValueAtTime(320, t + 0.02);
      fx.frequency.exponentialRampToValueAtTime(95, t + 0.16);
    } else {
      fx.frequency.setValueAtTime(420, t + 0.02);
      fx.frequency.exponentialRampToValueAtTime(140, t + 0.09);
    }
    fg.gain.setValueAtTime(0.14, t + 0.02);
    fg.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    fx.connect(fg).connect(this.masterGain!);
    fx.start(t + 0.02);
    fx.stop(t + 0.17);
  }

  public playSnakeBite() {
    if (this.audioMuted) return;
    const ctx = this.ensureContext();
    const t = ctx.currentTime;

    // Sharp hiss noise burst + low thump
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.22), ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i += 1) {
      ch[i] = (Math.random() * 2 - 1) * (1 - i / ch.length);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2400;
    const g = ctx.createGain();
    g.gain.value = 0.28;
    src.connect(hp).connect(g).connect(this.masterGain!);
    src.start(t);

    const snap = ctx.createOscillator();
    const sg = ctx.createGain();
    snap.type = 'sawtooth';
    snap.frequency.setValueAtTime(220, t);
    snap.frequency.exponentialRampToValueAtTime(60, t + 0.15);
    sg.gain.setValueAtTime(0.26, t);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    snap.connect(sg).connect(this.masterGain!);
    snap.start(t);
    snap.stop(t + 0.17);
  }

  public playPlayerBonk() {
    if (this.audioMuted) return;
    const ctx = this.ensureContext();
    const t = ctx.currentTime;

    const thwack = ctx.createOscillator();
    const g1 = ctx.createGain();
    thwack.type = 'sawtooth';
    thwack.frequency.setValueAtTime(170, t);
    thwack.frequency.exponentialRampToValueAtTime(52, t + 0.14);
    g1.gain.setValueAtTime(0.32, t);
    g1.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    thwack.connect(g1).connect(this.masterGain!);
    thwack.start(t);
    thwack.stop(t + 0.17);

    // Playful cartoon bonk ring
    const boing = ctx.createOscillator();
    const g2 = ctx.createGain();
    boing.type = 'sine';
    boing.frequency.setValueAtTime(340, t + 0.03);
    boing.frequency.exponentialRampToValueAtTime(620, t + 0.18);
    g2.gain.setValueAtTime(0.16, t + 0.03);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    boing.connect(g2).connect(this.masterGain!);
    boing.start(t + 0.03);
    boing.stop(t + 0.24);
  }

  public dispose() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.breezeStop) {
      this.breezeStop();
      this.breezeStop = null;
    }
    for (const id of Array.from(this.remotePeers.keys())) {
      this.detachRemoteStream(id);
    }
    if (this.rawMicStream) {
      for (const track of this.rawMicStream.getTracks()) track.stop();
      this.rawMicStream = null;
    }
    for (const fn of this.effectTeardowns) fn();
    this.effectTeardowns = [];
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

export const voiceEngine = new SpatialVoiceEngine();
