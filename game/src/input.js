// Keyboard + mouse input with an input buffer: every press is timestamped
// and kept briefly, so a drift tap or brake pressed just before a corner
// still registers even if the fixed-timestep loop reads it a frame late.
// Mouse clicks hit-test canvas buttons (menu / results) and also wake audio.
(function (global) {
  'use strict';

  var BUFFER_MS = 180;

  function Input() {
    this.keys = {};
    this.buffer = []; // { code, at }
    this.clicks = []; // { x, y, at } in canvas coordinates
    this.onFirstGesture = null;
    this._gestured = false;
  }

  Input.prototype.attach = function (canvas) {
    var self = this;
    global.addEventListener('keydown', function (e) {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(e.code) >= 0) {
        e.preventDefault();
      }
      if (!e.repeat) {
        self.keys[e.code] = true;
        self.buffer.push({ code: e.code, at: performance.now() });
        self.wake();
      }
    });
    global.addEventListener('keyup', function (e) {
      self.keys[e.code] = false;
    });
    global.addEventListener('blur', function () {
      self.keys = {};
    });
    canvas.addEventListener('pointerdown', function (e) {
      var rect = canvas.getBoundingClientRect();
      var x = ((e.clientX - rect.left) / rect.width) * canvas.width;
      var y = ((e.clientY - rect.top) / rect.height) * canvas.height;
      self.clicks.push({ x: x, y: y, at: performance.now() });
      self.wake();
    });
  };

  Input.prototype.wake = function () {
    if (!this._gestured) {
      this._gestured = true;
      if (this.onFirstGesture) this.onFirstGesture();
    }
  };

  Input.prototype.prune = function (now) {
    var cutoff = now - BUFFER_MS;
    while (this.buffer.length && this.buffer[0].at < cutoff) this.buffer.shift();
    while (this.clicks.length && this.clicks[0].at < now - 1000) this.clicks.shift();
  };

  // True if the key is held, or was pressed within the buffer window.
  Input.prototype.pressed = function (code, now) {
    if (this.keys[code]) return true;
    for (var i = this.buffer.length - 1; i >= 0; i--) {
      if (this.buffer[i].code === code && this.buffer[i].at >= now - BUFFER_MS) return true;
    }
    return false;
  };

  Input.prototype.consumePress = function (code, now) {
    for (var i = this.buffer.length - 1; i >= 0; i--) {
      if (this.buffer[i].code === code && this.buffer[i].at >= now - BUFFER_MS) {
        this.buffer.splice(i, 1);
        return true;
      }
    }
    return this.keys[code] === true;
  };

  Input.prototype.takeClicks = function () {
    var out = this.clicks;
    this.clicks = [];
    return out;
  };

  Input.prototype.steer = function () {
    var left = this.keys.ArrowLeft || this.keys.KeyA;
    var right = this.keys.ArrowRight || this.keys.KeyD;
    return (right ? 1 : 0) - (left ? 1 : 0);
  };

  Input.prototype.throttle = function () {
    return !!(this.keys.ArrowUp || this.keys.KeyW);
  };

  Input.prototype.brake = function () {
    return !!(this.keys.ArrowDown || this.keys.KeyS);
  };

  Input.prototype.driftHeld = function () {
    return !!this.keys.Space;
  };

  // Boost is a buffered press (SHIFT or B): a tap just before the
  // straight still spends the meter.
  Input.prototype.boostHeld = function () {
    return !!(this.keys.ShiftLeft || this.keys.ShiftRight || this.keys.KeyB);
  };

  Input.prototype.boostPressed = function (now) {
    return this.pressed('ShiftLeft', now) || this.pressed('ShiftRight', now) || this.pressed('KeyB', now);
  };

  global.EmberInput = { Input: Input };
})(typeof window !== 'undefined' ? window : globalThis);
