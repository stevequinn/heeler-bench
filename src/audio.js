// Small synthesized voice for Mottle: barks, huffs, a sneeze, a cheeky toot and the collar tag's jingle.
export function createAudio() {
  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let muted = false;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 20;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.18;
    master.connect(comp).connect(ctx.destination);

    const len = Math.floor(ctx.sampleRate * 0.85);
    noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return ctx;
  }

  function env(gainNode, t0, attack, hold, release, peak) {
    const g = gainNode.gain;
    g.cancelScheduledValues(t0);
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(peak, t0 + attack);
    g.setValueAtTime(peak, t0 + attack + hold);
    g.exponentialRampToValueAtTime(0.0001, t0 + attack + hold + release);
  }

  function noiseBurst({ t0, dur, freq, q = 1, gain = 0.2, type = 'bandpass' }) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = ctx.createGain();
    env(g, t0, 0.004, dur * 0.2, dur * 0.8, gain);
    src.connect(filter).connect(g).connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  function bark(pitch = 1) {
    if (!ensure() || muted) return;
    const t0 = ctx.currentTime + 0.01;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const f = 195 * pitch;
    osc.frequency.setValueAtTime(f * 1.25, t0);
    osc.frequency.exponentialRampToValueAtTime(f * 0.72, t0 + 0.07);
    osc.frequency.exponentialRampToValueAtTime(f * 0.42, t0 + 0.19);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1350, t0);
    lp.frequency.exponentialRampToValueAtTime(420, t0 + 0.2);
    lp.Q.value = 1.6;
    const g = ctx.createGain();
    env(g, t0, 0.012, 0.045, 0.16, 0.16);
    osc.connect(lp).connect(g).connect(master);
    osc.start(t0);
    osc.stop(t0 + 0.3);
    noiseBurst({ t0, dur: 0.16, freq: 720 * pitch, q: 0.8, gain: 0.12 });
    noiseBurst({ t0: t0 + 0.005, dur: 0.06, freq: 2100, q: 1.2, gain: 0.045, type: 'highpass' });
  }

  function huff() {
    if (!ensure() || muted) return;
    const t0 = ctx.currentTime + 0.01;
    noiseBurst({ t0, dur: 0.22, freq: 380, q: 0.7, gain: 0.075 });
    noiseBurst({ t0: t0 + 0.02, dur: 0.12, freq: 900, q: 0.6, gain: 0.03 });
  }

  function sneeze() {
    if (!ensure() || muted) return;
    const t0 = ctx.currentTime + 0.01;
    noiseBurst({ t0, dur: 0.2, freq: 1500, q: 0.6, gain: 0.14, type: 'highpass' });
    noiseBurst({ t0: t0 + 0.02, dur: 0.16, freq: 700, q: 1.1, gain: 0.09 });
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, t0);
    osc.frequency.exponentialRampToValueAtTime(190, t0 + 0.12);
    const g = ctx.createGain();
    env(g, t0, 0.006, 0.02, 0.1, 0.05);
    osc.connect(g).connect(master);
    osc.start(t0);
    osc.stop(t0 + 0.2);
  }

  function jingle(strength = 1) {
    if (!ensure() || muted) return;
    const t0 = ctx.currentTime + 0.01;
    const notes = [1780, 2340, 2960, 3520];
    for (let i = 0; i < notes.length; i++) {
      const t = t0 + i * 0.035 + Math.random() * 0.012;
      const osc = ctx.createOscillator();
      osc.type = i % 2 ? 'triangle' : 'sine';
      osc.frequency.value = notes[i] * (0.96 + Math.random() * 0.08);
      const g = ctx.createGain();
      env(g, t, 0.003, 0.01, 0.22 + Math.random() * 0.1, 0.025 * strength);
      osc.connect(g).connect(master);
      osc.start(t);
      osc.stop(t + 0.4);
    }
    noiseBurst({ t0, dur: 0.18, freq: 4200, q: 2, gain: 0.018 * strength, type: 'highpass' });
  }

  let fartIndex = 0;

  function fart() {
    if (!ensure() || muted) return;
    const t0 = ctx.currentTime + 0.01;
    // Rotate through three comedic toot profiles with slight pitch jitter
    const style = fartIndex % 3;
    fartIndex += 1;
    const jitter = 0.94 + Math.random() * 0.12;

    const dur = style === 0 ? 0.46 : style === 1 ? 0.32 : 0.58;
    const startF = (style === 0 ? 112 : style === 1 ? 138 : 84) * jitter;
    const midF = (style === 0 ? 68 : style === 1 ? 92 : 52) * jitter;
    const endF = (style === 0 ? 50 : style === 1 ? 148 : 42) * jitter;
    const flutterHz = (style === 0 ? 29 : style === 1 ? 36 : 21) * jitter;

    // Main rubbery raspberry oscillator
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(startF, t0);
    osc.frequency.exponentialRampToValueAtTime(midF, t0 + dur * 0.55);
    osc.frequency.exponentialRampToValueAtTime(endF, t0 + dur);

    // Sub-body oscillator for comedic low-end warmth
    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(startF * 0.5, t0);
    sub.frequency.exponentialRampToValueAtTime(midF * 0.5, t0 + dur * 0.55);
    sub.frequency.exponentialRampToValueAtTime(endF * 0.5, t0 + dur);

    // Flutter LFO modulating both pitch and filter cutoff ("pff-brrr-bpt")
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(flutterHz * 1.15, t0);
    lfo.frequency.linearRampToValueAtTime(flutterHz * 0.72, t0 + dur);

    const lfoPitchGain = ctx.createGain();
    lfoPitchGain.gain.setValueAtTime(startF * 0.18, t0);
    lfoPitchGain.gain.linearRampToValueAtTime(midF * 0.11, t0 + dur);
    lfo.connect(lfoPitchGain).connect(osc.frequency);

    // Resonant vocal-tract style lowpass filter
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = style === 1 ? 5.2 : 4.1;
    filter.frequency.setValueAtTime(style === 1 ? 620 : 440, t0);
    filter.frequency.exponentialRampToValueAtTime(style === 1 ? 740 : 210, t0 + dur);

    const lfoFilterGain = ctx.createGain();
    lfoFilterGain.gain.value = 140;
    lfo.connect(lfoFilterGain).connect(filter.frequency);

    // Amplitude stutter so it flaps instead of buzzing flatly
    const ampMod = ctx.createGain();
    ampMod.gain.value = 0.76;
    const lfoAmpGain = ctx.createGain();
    lfoAmpGain.gain.value = 0.24;
    lfo.connect(lfoAmpGain).connect(ampMod.gain);

    const bodyGain = ctx.createGain();
    env(bodyGain, t0, 0.018, dur * 0.55, dur * 0.45, 0.28);

    const subGain = ctx.createGain();
    subGain.gain.value = 0.42;

    osc.connect(filter);
    sub.connect(subGain).connect(filter);
    filter.connect(ampMod).connect(bodyGain).connect(master);

    osc.start(t0);
    sub.start(t0);
    lfo.start(t0);
    osc.stop(t0 + dur + 0.08);
    sub.stop(t0 + dur + 0.08);
    lfo.stop(t0 + dur + 0.08);

    // Airy puff bursts at onset and tail
    noiseBurst({ t0, dur: dur * 0.65, freq: 520 * jitter, q: 1.1, gain: 0.11 });
    noiseBurst({ t0: t0 + 0.02, dur: dur * 0.85, freq: 210, q: 0.9, gain: 0.085, type: 'lowpass' });

    // Little trailing pop on the rumbling variant
    if (style === 2) {
      const popT = t0 + dur + 0.04;
      const pop = ctx.createOscillator();
      pop.type = 'sawtooth';
      pop.frequency.setValueAtTime(125 * jitter, popT);
      pop.frequency.exponentialRampToValueAtTime(62 * jitter, popT + 0.075);
      const popLp = ctx.createBiquadFilter();
      popLp.type = 'lowpass';
      popLp.frequency.value = 380;
      popLp.Q.value = 3.5;
      const popG = ctx.createGain();
      env(popG, popT, 0.008, 0.02, 0.06, 0.18);
      pop.connect(popLp).connect(popG).connect(master);
      pop.start(popT);
      pop.stop(popT + 0.11);
      noiseBurst({ t0: popT, dur: 0.08, freq: 640, q: 1.4, gain: 0.07 });
    }
  }

  return {
    unlock() { ensure(); },
    get muted() { return muted; },
    setMuted(v) {
      muted = !!v;
      if (master && ctx) {
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.05);
      }
    },
    bark,
    huff,
    sneeze,
    jingle,
    fart,
  };
}
