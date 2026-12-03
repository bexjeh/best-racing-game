// All sound is synthesised with WebAudio oscillators and filtered noise:
// no audio files, nothing loaded over the network. The engine is a pair of
// detuned sawtooth oscillators whose pitch follows speed; one-shots cover
// countdown beeps, lap chimes, collisions and the finish fanfare.
(function (global) {
  'use strict';

  function SoundEngine() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.skidGain = null;
    this.skidSrc = null;
    this.started = false;
  }

  SoundEngine.prototype.ensure = function () {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    var AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC();
    } catch (e) {
      return false;
    }
    this.buildEngineLoop();
    this.buildSkidLoop();
    this.started = true;
    return true;
  };

  SoundEngine.prototype.buildEngineLoop = function () {
    var ctx = this.ctx;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 900;
    this.engineOsc1 = ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc1.frequency.value = 55;
    this.engineOsc2 = ctx.createOscillator();
    this.engineOsc2.type = 'square';
    this.engineOsc2.frequency.value = 82;
    var g2 = ctx.createGain();
    g2.gain.value = 0.4;
    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(g2);
    g2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(ctx.destination);
    this.engineOsc1.start();
    this.engineOsc2.start();
  };

  SoundEngine.prototype.buildSkidLoop = function () {
    var ctx = this.ctx;
    var len = ctx.sampleRate;
    var buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.skidSrc = ctx.createBufferSource();
    this.skidSrc.buffer = buffer;
    this.skidSrc.loop = true;
    var filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    filter.Q.value = 0.8;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    this.skidSrc.connect(filter);
    filter.connect(this.skidGain);
    this.skidGain.connect(ctx.destination);
    this.skidSrc.start();
  };

  // Called every frame while racing: engine pitch + volume follow speed.
  SoundEngine.prototype.setEngine = function (speedRatio, racing) {
    if (!this.ctx || this.muted) return;
    var t = this.ctx.currentTime;
    var target = racing ? 0.05 + 0.075 * speedRatio : 0;
    this.engineGain.gain.setTargetAtTime(target, t, 0.08);
    var freq = 52 + 165 * speedRatio;
    this.engineOsc1.frequency.setTargetAtTime(freq, t, 0.06);
    this.engineOsc2.frequency.setTargetAtTime(freq * 1.5 + 3, t, 0.06);
    this.engineFilter.frequency.setTargetAtTime(700 + 2600 * speedRatio, t, 0.1);
  };

  SoundEngine.prototype.setSkid = function (amount) {
    if (!this.ctx || this.muted) return;
    this.skidGain.gain.setTargetAtTime(Math.max(0, Math.min(0.12, amount)), this.ctx.currentTime, 0.05);
  };

  SoundEngine.prototype.blip = function (freq, dur, type, vol, when) {
    if (!this.ctx || this.muted) return;
    var ctx = this.ctx;
    var t0 = ctx.currentTime + (when || 0);
    var osc = ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol || 0.2, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  };

  SoundEngine.prototype.thud = function () {
    if (!this.ctx || this.muted) return;
    var ctx = this.ctx;
    var t0 = ctx.currentTime;
    var osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, t0);
    osc.frequency.exponentialRampToValueAtTime(45, t0 + 0.18);
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(0.5, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.25);
  };

  // Rising sweep when the boost meter is spent.
  SoundEngine.prototype.boostWhoosh = function () {
    if (!this.ctx || this.muted) return;
    var ctx = this.ctx;
    var t0 = ctx.currentTime;
    var osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(180, t0);
    osc.frequency.exponentialRampToValueAtTime(920, t0 + 0.4);
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(0.22, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.5);
  };

  // Two-note chime when the boost meter fills.
  SoundEngine.prototype.boostReady = function () {
    this.blip(880, 0.12, 'sine', 0.18);
    this.blip(1318, 0.2, 'sine', 0.16, 0.09);
  };

  SoundEngine.prototype.countdownBeep = function (final) {
    this.blip(final ? 880 : 440, final ? 0.5 : 0.16, 'square', 0.16);
  };

  SoundEngine.prototype.lapChime = function () {
    this.blip(660, 0.18, 'sine', 0.22);
    this.blip(990, 0.3, 'sine', 0.2, 0.12);
  };

  SoundEngine.prototype.finishFanfare = function () {
    var notes = [523, 659, 784, 1047, 784, 1047];
    for (var i = 0; i < notes.length; i++) {
      this.blip(notes[i], 0.32, 'triangle', 0.22, i * 0.14);
    }
  };

  SoundEngine.prototype.toggleMute = function () {
    this.muted = !this.muted;
    if (this.ctx) {
      this.engineGain.gain.value = 0;
      this.skidGain.gain.value = 0;
    }
    return this.muted;
  };

  global.EmberAudio = { SoundEngine: SoundEngine };
})(typeof window !== 'undefined' ? window : globalThis);
