// Ember Ridge GP — game orchestration: the state machine (menu, countdown,
// racing, finished), the fixed-timestep loop, lap and position tracking,
// five difficulty phases, obstacles, collisions, particles, the camera,
// and the automation hooks (?shot=, ?autoplay=, window.__ember).
(function (global) {
  'use strict';

  var STEP = 1 / 60;
  var TOTAL_LAPS = 5;
  var RIVAL_DEFS = [
    { name: 'Vex', number: '12', color: '#2f9e44', basePace: 562, lapGain: 14, lateral: -24, lookAhead: 150 },
    { name: 'Mara', number: '23', color: '#e8590c', basePace: 548, lapGain: 16, lateral: 22, lookAhead: 140 },
    { name: 'Ivo', number: '31', color: '#7048e8', basePace: 534, lapGain: 18, lateral: 0, lookAhead: 160 },
  ];
  var PHASE_NAMES = {
    1: 'CLEAR SKIES',
    2: 'DUSK · OIL ON TRACK',
    3: 'EVENING · TYRE WALLS',
    4: 'RAIN · LOW GRIP',
    5: 'SUNSET · FINAL LAP',
  };
  var PHASE_BANNERS = {
    2: ['LAP 2 — DUSK', 'Oil slicks on the racing line. Steer around the shine.'],
    3: ['LAP 3 — TYRE WALLS', 'Tyre stacks guard the corners now. The rivals get faster.'],
    4: ['LAP 4 — RAIN', 'Rain on the ridge. Grip is down — brake earlier.'],
    5: ['FINAL LAP — SUNSET', 'Last lap. Everything you have, all the way home.'],
  };

  function loadBestLap() {
    try {
      var v = global.localStorage && global.localStorage.getItem('ember-ridge-best-lap');
      return v ? parseFloat(v) : 0;
    } catch (e) {
      return 0;
    }
  }

  function saveBestLap(t) {
    try {
      if (global.localStorage) global.localStorage.setItem('ember-ridge-best-lap', String(t));
    } catch (e) { /* storage unavailable; best lap lives in memory only */ }
  }

  function Game(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.renderer = new global.EmberRender.Renderer(this.ctx);
    this.input = new global.EmberInput.Input();
    this.audio = new global.EmberAudio.SoundEngine();
    this.track = global.EmberTrack.buildTrack();
    this.rng = global.EmberRng.makeRng(20261202);
    this.renderer.seedDecorations(this.track, global.EmberRng.makeRng(77));
    this.buildEdges();
    this.phase = 'menu';
    this.totalLaps = TOTAL_LAPS;
    this.player = null;
    this.rivals = [];
    this.obstacles = [];
    this.particles = [];
    this.skids = [];
    this.camera = { x: 0, y: 0, zoom: 0.92 };
    this.shake = 0;
    this.raceTime = 0;
    this.lapStartTime = 0;
    this.lapTimes = [];
    this.bestLapValue = 0;
    this.bestLapEver = loadBestLap();
    this.totalTimeValue = 0;
    this.position = 4;
    this.standings = [];
    this.bannerText = '';
    this.bannerSub = '';
    this.bannerUntil = 0;
    this.countdownLeft = 0;
    this.countdownShown = 0;
    this.autopilot = false;
    this.frozen = false;
    this.ui = { startButton: null, restartButton: null };
    this._acc = 0;
    this._last = 0;
    this._lastBeep = 0;
    this._pairCool = {};
    this.resetRace();
    this.bindInput();
  }

  // Offset polylines for the white edge lines, computed once.
  Game.prototype.buildEdges = function () {
    var track = this.track;
    track.leftEdge = [];
    track.rightEdge = [];
    track.points.forEach(function (p) {
      var nx = -Math.sin(p.angle);
      var ny = Math.cos(p.angle);
      var inset = track.roadHalf - 4;
      track.leftEdge.push({ x: p.x + nx * inset, y: p.y + ny * inset });
      track.rightEdge.push({ x: p.x - nx * inset, y: p.y - ny * inset });
    });
  };

  Game.prototype.placeOnGrid = function (car, back, lateral) {
    var track = this.track;
    var idx = (track.startIndex - back + track.points.length) % track.points.length;
    var p = track.points[idx];
    var nx = -Math.sin(p.angle);
    var ny = Math.cos(p.angle);
    car.x = p.x + nx * lateral;
    car.y = p.y + ny * lateral;
    car.angle = p.angle;
    car.trackIndex = idx;
    car.lateral = lateral;
    car.span = -back; // samples behind the start line
    car.prevIndex = idx;
    car.speed = 0;
    car.lap = 1;
    car.finished = false;
    car.finishTime = 0;
  };

  Game.prototype.resetRace = function () {
    var track = this.track;
    this.player = global.EmberPhysics.makeCar({
      x: 0, y: 0, angle: 0, color: '#ff2e3e', name: 'YOU', number: '7',
    });
    this.player.topSpeed = global.EmberPhysics.TOP_SPEED;
    this.player.colorName = function () { return colorNameOf('#ff2e3e'); };
    this.placeOnGrid(this.player, 12, -18);
    this.rivals = RIVAL_DEFS.map(function (def, i) {
      var car = global.EmberAI.makeRival({
        x: 0, y: 0, angle: 0, color: def.color, name: def.name, number: def.number,
        basePace: def.basePace, lapGain: def.lapGain, aggression: 0.5 + i * 0.2,
      });
      car.def = def;
      car.colorName = function () { return colorNameOf(def.color); };
      return car;
    });
    var self = this;
    this.rivals.forEach(function (r, i) {
      self.placeOnGrid(r, 34 + i * 22, (i % 2 === 0 ? 20 : -20));
    });
    this.buildObstacles();
    this.particles = [];
    this.skids = [];
    this.raceTime = 0;
    this.lapStartTime = 0;
    this.lapTimes = [];
    this.bestLapValue = 0;
    this.totalTimeValue = 0;
    this.position = 4;
    this.standings = [];
    this.bannerUntil = 0;
    this.shake = 0;
    this.wrecked = false;
    this._boostFull = false;
    this._wasBoosting = false;
    this.camera.zoom = 0.92;
    this.updateCamera(1);
  };

  Game.prototype.buildObstacles = function () {
    var track = this.track;
    var rng = global.EmberRng.makeRng(4242);
    var spots = [
      { frac: 0.16, kind: 'oil', minLap: 2, lat: -10 },
      { frac: 0.34, kind: 'oil', minLap: 2, lat: 18 },
      { frac: 0.52, kind: 'oil', minLap: 3, lat: -22 },
      { frac: 0.71, kind: 'oil', minLap: 2, lat: 6 },
      { frac: 0.93, kind: 'oil', minLap: 4, lat: -14 },
      { frac: 0.38, kind: 'tyres', minLap: 3, lat: 34 },
      { frac: 0.58, kind: 'tyres', minLap: 3, lat: -36 },
      { frac: 0.73, kind: 'tyres', minLap: 4, lat: 30 },
      { frac: 0.86, kind: 'tyres', minLap: 5, lat: -30 },
    ];
    var n = track.points.length;
    this.obstacles = spots.map(function (s) {
      var idx = Math.floor(s.frac * n);
      var p = track.points[idx];
      var nx = -Math.sin(p.angle);
      var ny = Math.cos(p.angle);
      return {
        kind: s.kind,
        minLap: s.minLap,
        x: p.x + nx * s.lat,
        y: p.y + ny * s.lat,
        r: s.kind === 'tyres' ? 20 : 26,
        rot: rng.range(0, Math.PI),
        trackIndex: idx,
      };
    });
  };

  Game.prototype.phaseName = function () {
    return PHASE_NAMES[this.player.lap] || PHASE_NAMES[1];
  };

  Game.prototype.positionText = function () {
    var n = this.position;
    if (n === 1) return '1st';
    if (n === 2) return '2nd';
    if (n === 3) return '3rd';
    return n + 'th';
  };

  Game.prototype.formatTime = function (t) {
    if (!t || t <= 0) return '--:--.--';
    var m = Math.floor(t / 60);
    var s = t - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
  };

  Game.prototype.currentLapTime = function () {
    return this.phase === 'racing' || this.phase === 'finished'
      ? this.raceTime - this.lapStartTime : 0;
  };

  Game.prototype.totalTime = function () {
    return this.phase === 'finished' ? this.totalTimeValue : this.raceTime;
  };

  Game.prototype.bestLapTime = function () {
    return this.bestLapValue || this.bestLapEver;
  };

  Game.prototype.countdownLabel = function () {
    if (this.countdownLeft > 0.6) return String(Math.ceil(this.countdownLeft - 0.6));
    return 'GO!';
  };

  Game.prototype.bindInput = function () {
    var self = this;
    this.input.attach(this.canvas);
    this.input.onFirstGesture = function () {
      self.audio.ensure();
    };
  };

  Game.prototype.startRace = function () {
    this.resetRace();
    this.phase = 'countdown';
    this.countdownLeft = 3.6; // 3, 2, 1, then GO!
    this.countdownShown = 4;
    this._lastBeep = 4;
    this.audio.ensure();
  };

  Game.prototype.updateCamera = function (dt) {
    var p = this.player;
    var look = Math.min(1, Math.abs(p.speed) / 640) * 130;
    var tx = p.x + Math.cos(p.angle) * look;
    var ty = p.y + Math.sin(p.angle) * look;
    var k = 1 - Math.exp(-4.5 * dt);
    this.camera.x += (tx - this.camera.x) * k;
    this.camera.y += (ty - this.camera.y) * k;
    // FOV stretch: the camera pulls back as speed rises, so a still frame
    // at 300 km/h reads wider and faster than one at 100 km/h. Boost
    // kicks it a touch further. Smooth-lerped like the position.
    var speedRatio = Math.min(1, Math.abs(p.speed) / 640);
    var targetZoom = 0.92 - 0.14 * speedRatio - (p.boosting ? 0.03 : 0);
    this.camera.zoom += (targetZoom - this.camera.zoom) * (1 - Math.exp(-3 * dt));
    if (this.shake > 0) {
      this.camera.x += (Math.random() - 0.5) * this.shake;
      this.camera.y += (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-6 * dt);
      if (this.shake < 0.4) this.shake = 0;
    }
  };

  Game.prototype.spawnDust = function (car, color, count) {
    for (var i = 0; i < count; i++) {
      this.particles.push({
        x: car.x - Math.cos(car.angle) * 20 + (Math.random() - 0.5) * 16,
        y: car.y - Math.sin(car.angle) * 20 + (Math.random() - 0.5) * 16,
        vx: (Math.random() - 0.5) * 30,
        vy: (Math.random() - 0.5) * 30,
        size: 3 + Math.random() * 7,
        life: 0.5 + Math.random() * 0.5,
        color: color,
      });
    }
  };

  Game.prototype.spawnSparks = function (car) {
    for (var i = 0; i < 14; i++) {
      this.particles.push({
        x: car.x + (Math.random() - 0.5) * 24,
        y: car.y + (Math.random() - 0.5) * 24,
        vx: (Math.random() - 0.5) * 160,
        vy: (Math.random() - 0.5) * 160,
        size: 1.5 + Math.random() * 2.5,
        life: 0.3 + Math.random() * 0.3,
        color: '#ffd23e',
      });
    }
  };

  // Boost flames streaming from the exhaust while the meter burns.
  Game.prototype.spawnFlames = function (car) {
    for (var i = 0; i < 3; i++) {
      this.particles.push({
        x: car.x - Math.cos(car.angle) * 24 + (Math.random() - 0.5) * 12,
        y: car.y - Math.sin(car.angle) * 24 + (Math.random() - 0.5) * 12,
        vx: -Math.cos(car.angle) * 60 + (Math.random() - 0.5) * 40,
        vy: -Math.sin(car.angle) * 60 + (Math.random() - 0.5) * 40,
        size: 3 + Math.random() * 5,
        life: 0.25 + Math.random() * 0.2,
        color: Math.random() < 0.5 ? '#ff9f1a' : '#ffd23e',
      });
    }
  };

  // Pale streaks in the gap between the player and the rival being drafted.
  Game.prototype.spawnDraft = function (car) {
    var t = car.slipTarget;
    if (!t) return;
    this.particles.push({
      x: (car.x + t.x) / 2 + (Math.random() - 0.5) * 24,
      y: (car.y + t.y) / 2 + (Math.random() - 0.5) * 24,
      vx: -Math.cos(car.angle) * 120,
      vy: -Math.sin(car.angle) * 120,
      size: 2 + Math.random() * 3,
      life: 0.3,
      color: '#bfe3ff',
    });
  };

  Game.prototype.playerControl = function (now) {
    if (this.autopilot) {
      var ctl = global.EmberAI.drive(this.player, this.track, {
        lookAhead: 170, lateral: 0, avoid: this.activeTyres(),
        traffic: this.rivals,
      });
      // Autopilot spends a full meter on the straights, like a player would.
      ctl.boost = this.player.boost >= 0.95 && Math.abs(this.player.speed) > 400;
      return ctl;
    }
    var input = this.input;
    return {
      steer: input.steer(),
      throttle: input.throttle(),
      brake: input.brake(),
      drift: input.driftHeld() || input.pressed('Space', now),
      boost: input.boostPressed(now),
    };
  };

  // Tyre barriers active in the current lap, as { index, lateral } hints
  // for the autopilot's avoidance steering.
  Game.prototype.activeTyres = function () {
    var lapNow = this.player.lap;
    var track = this.track;
    var out = [];
    for (var i = 0; i < this.obstacles.length; i++) {
      var ob = this.obstacles[i];
      if (ob.kind !== 'tyres' || ob.minLap > lapNow) continue;
      out.push({
        index: ob.trackIndex,
        lateral: global.EmberTrack.lateralOffset(track, ob.trackIndex, ob.x, ob.y),
      });
    }
    return out;
  };

  Game.prototype.advanceSpan = function (car) {
    var n = this.track.points.length;
    var d = car.trackIndex - car.prevIndex;
    while (d > n / 2) d -= n;
    while (d < -n / 2) d += n;
    car.span += d;
    car.prevIndex = car.trackIndex;
    var lap = Math.floor(car.span / n) + 1;
    if (lap < 1) lap = 1;
    return lap;
  };

  Game.prototype.onLapCrossed = function (car, newLap) {
    if (car !== this.player) return;
    var lapTime = this.raceTime - this.lapStartTime;
    if (newLap > 1 && lapTime > 5) {
      this.lapTimes.push(lapTime);
      if (!this.bestLapValue || lapTime < this.bestLapValue) {
        this.bestLapValue = lapTime;
        if (lapTime < this.bestLapEver || !this.bestLapEver) {
          this.bestLapEver = lapTime;
          saveBestLap(lapTime);
        }
      }
      this.lapStartTime = this.raceTime;
      this.audio.lapChime();
    }
    if (newLap <= TOTAL_LAPS && PHASE_BANNERS[newLap]) {
      this.bannerText = PHASE_BANNERS[newLap][0];
      this.bannerSub = PHASE_BANNERS[newLap][1];
      this.bannerUntil = performance.now() + 3200;
    }
    // Rain lap: grip drops.
    this.player.topSpeed = global.EmberPhysics.TOP_SPEED * (newLap >= 4 ? 0.94 : 1);
  };

  // A hard hit on a tyre wall at speed spins the car: one of three lives.
  // The third spin wrecks the car and ends the race.
  Game.prototype.startSpin = function (now) {
    var p = this.player;
    if (p.spinning || this.phase !== 'racing') return;
    p.spinsLeft -= 1;
    if (p.spinsLeft <= 0) {
      p.spinsLeft = 0;
      this.finishRace(true);
      return;
    }
    p.spinning = true;
    p.spinUntil = now + 900;
    this.shake = Math.max(this.shake, 12);
    this.audio.thud();
    this.bannerText = 'SPIN!  ' + p.spinsLeft + (p.spinsLeft === 1 ? ' LIFE LEFT' : ' LIVES LEFT');
    this.bannerSub = 'Tyre wall at speed — keep it on the asphalt.';
    this.bannerUntil = performance.now() + 2200;
  };

  Game.prototype.finishRace = function (wrecked) {
    this.phase = 'finished';
    this.wrecked = !!wrecked;
    this.player.finished = true;
    this.player.finishTime = this.raceTime;
    this.totalTimeValue = this.raceTime;
    if (!wrecked) this.audio.finishFanfare();
    else this.audio.thud();
    this.audio.setEngine(0, false);
    this.audio.setSkid(0);
    var all = this.rivals.concat([this.player]);
    var self = this;
    if (wrecked) {
      // Wrecked: standings by progress on the road, not by finish time.
      all.sort(function (a, b) { return b.span - a.span; });
      this.standings = all.map(function (car, i) {
        return { pos: i + 1, name: car.name + ' — ' + car.colorName(), time: self.raceTime, me: car === self.player };
      });
    } else {
      all.forEach(function (car) {
        if (!car.finished) {
          // Estimate a rival's finish from its gap behind the player.
          var gapSamples = self.player.span - car.span;
          var gapSeconds = Math.max(0.4, (gapSamples / self.track.points.length) * self.track.length / Math.max(200, car.speed));
          car.finishTime = self.raceTime + gapSeconds;
        }
      });
      all.sort(function (a, b) { return a.finishTime - b.finishTime; });
      this.standings = all.map(function (car, i) {
        return { pos: i + 1, name: car.name + ' — ' + car.colorName(), time: car.finishTime, me: car === self.player };
      });
    }
    this.position = this.standings.findIndex(function (r) { return r.me; }) + 1;
  };

  Game.prototype.update = function (dt, now) {
    this.input.prune(now);
    // Menu / results clicks and keys.
    var clicks = this.input.takeClicks();
    if (this.phase === 'menu') {
      for (var i = 0; i < clicks.length; i++) {
        var c = clicks[i];
        var b = this.ui.startButton;
        if (b && c.x >= b.x && c.x <= b.x + b.w && c.y >= b.y && c.y <= b.y + b.h) {
          this.startRace();
        }
      }
      if (this.input.consumePress('Enter', now)) this.startRace();
      return;
    }
    if (this.phase === 'finished') {
      for (var j = 0; j < clicks.length; j++) {
        var c2 = clicks[j];
        var rb = this.ui.restartButton;
        if (rb && c2.x >= rb.x && c2.x <= rb.x + rb.w && c2.y >= rb.y && c2.y <= rb.y + rb.h) {
          this.startRace();
        }
      }
      if (this.input.consumePress('KeyR', now)) this.startRace();
      return;
    }
    if (this.input.consumePress('KeyM', now)) this.audio.toggleMute();
    if (this.input.consumePress('KeyR', now)) { this.startRace(); return; }

    if (this.phase === 'countdown') {
      this.countdownLeft -= dt;
      var shown = Math.ceil(this.countdownLeft - 0.6);
      if (shown !== this._lastBeep && shown >= 0) {
        this._lastBeep = shown;
        this.audio.countdownBeep(shown === 0);
      }
      if (this.countdownLeft <= 0) {
        this.phase = 'racing';
        this.raceTime = 0;
        this.lapStartTime = 0;
        this.bannerText = 'LAP 1 — CLEAR SKIES';
        this.bannerSub = 'Five laps. Make the ridge yours.';
        this.bannerUntil = performance.now() + 3000;
      }
      this.updateCamera(dt);
      return;
    }

    // --- racing ---
    this.raceTime += dt;

    // Slipstream: a rival directly ahead within ~170 px, on our line,
    // gives a visible +8% top-speed bonus (legible catch-up, no hidden
    // rubber-band). The HUD and a draft wake behind the rival show it.
    var slip = null;
    var sfx = Math.cos(this.player.angle);
    var sfy = Math.sin(this.player.angle);
    for (var ri = 0; ri < this.rivals.length; ri++) {
      var rv = this.rivals[ri];
      var sdx = rv.x - this.player.x;
      var sdy = rv.y - this.player.y;
      var sfwd = sdx * sfx + sdy * sfy;
      var slat = sdx * -sfy + sdy * sfx;
      if (sfwd > 20 && sfwd < 170 && Math.abs(slat) < 48) { slip = rv; break; }
    }
    this.player.slipstream = !!slip;
    this.player.slipTarget = slip;

    // A spin locks the wheel for 0.9 s: the car pirouettes, speed bleeds
    // off, rivals keep racing. The race clock keeps running.
    var spinning = this.player.spinning && now < this.player.spinUntil;
    if (this.player.spinning && !spinning) this.player.spinning = false;
    var ctl;
    if (spinning) {
      this.player.angle += 9 * dt;
      this.player.speed *= Math.max(0, 1 - 2.2 * dt);
      ctl = { steer: 0, throttle: false, brake: false, drift: false, boost: false };
    } else {
      ctl = this.playerControl(now);
    }

    // Oil slicks cut steering grip for a moment.
    var oily = this.player.oilUntil && now < this.player.oilUntil;
    if (oily) {
      ctl.steer *= 0.35;
      ctl.drift = false;
    }
    var events = global.EmberPhysics.stepCar(this.player, ctl, dt, this.track);
    if (events.drifted) {
      this.addSkid(this.player);
      this.spawnDust(this.player, '#cfc8bd', 2);
    }
    if (events.boosted) {
      this.audio.boostWhoosh();
      this.spawnSparks(this.player);
    }
    if (this.player.boosting) this.spawnFlames(this.player);
    if (this.player.slipstream && Math.random() < 0.6) this.spawnDraft(this.player);
    // Meter-full chime, once per fill.
    if (this.player.boost >= 1 && !this._boostFull) {
      this._boostFull = true;
      this.audio.boostReady();
    } else if (this.player.boost < 0.95) {
      this._boostFull = false;
    }
    if (this.player.offroad && Math.abs(this.player.speed) > 120) {
      this.spawnDust(this.player, '#8a7a4a', 1);
    }
    if (events.scraped) this.spawnSparks(this.player);

    // Rivals.
    var self = this;
    this.rivals.forEach(function (rival) {
      rival.topSpeed = global.EmberAI.paceFor(rival, self.player, rival.lap);
      var rctl = global.EmberAI.drive(rival, self.track, {
        lookAhead: rival.def.lookAhead,
        lateral: rival.def.lateral,
        driftOk: true,
        avoid: self.activeTyres(),
        traffic: [self.player].concat(self.rivals.filter(function (o) { return o !== rival; })),
      });
      global.EmberPhysics.stepCar(rival, rctl, dt, self.track);
      if (rival.drifting) self.addSkid(rival);
    });

    // Lap bookkeeping for every car.
    var playerLap = this.advanceSpan(this.player);
    if (playerLap !== this.player.lap) {
      var prev = this.player.lap;
      this.player.lap = Math.min(playerLap, TOTAL_LAPS);
      if (playerLap > prev) this.onLapCrossed(this.player, playerLap);
    }
    this.rivals.forEach(function (rival) {
      var l = self.advanceSpan(rival);
      rival.lap = Math.min(l, TOTAL_LAPS);
      if (!rival.finished && l > TOTAL_LAPS) {
        rival.finished = true;
        rival.finishTime = self.raceTime;
      }
    });

    // Finish: player completes lap 5.
    if (this.player.span >= TOTAL_LAPS * this.track.points.length) {
      this.finishRace();
      return;
    }

    // Position by total progress.
    var order = this.rivals.concat([this.player]).sort(function (a, b) {
      return b.span - a.span;
    });
    this.position = order.indexOf(this.player) + 1;

    // Car-to-car collisions: always separate positions, but exchange
    // speed at most once per pair per half second, so a side-by-side rub
    // never grinds both cars to a crawl.
    var cars = [this.player].concat(this.rivals);
    for (var a = 0; a < cars.length; a++) {
      for (var bIdx = a + 1; bIdx < cars.length; bIdx++) {
        var touching = global.EmberPhysics.separateCars(cars[a], cars[bIdx]);
        if (!touching) continue;
        var key = cars[a].name + '|' + cars[bIdx].name;
        if ((this._pairCool[key] || 0) > now) continue;
        this._pairCool[key] = now + 500;
        global.EmberPhysics.bumpCars(cars[a], cars[bIdx]);
        if (cars[a] === this.player || cars[bIdx] === this.player) {
          this.audio.thud();
          this.shake = Math.max(this.shake, 7);
          this.spawnSparks(this.player);
        }
      }
    }

    // Obstacles active from their lap onward.
    var lapNow = this.player.lap;
    for (var o = 0; o < this.obstacles.length; o++) {
      var ob = this.obstacles[o];
      if (ob.minLap > lapNow) continue;
      var dx = this.player.x - ob.x;
      var dy = this.player.y - ob.y;
      var d2 = dx * dx + dy * dy;
      if (ob.kind === 'tyres') {
        var hitSpeed = Math.abs(this.player.speed);
        if (global.EmberPhysics.collideBarrier(this.player, ob)) {
          if (hitSpeed > 280 && !this.player.spinning) {
            // Hard hit on a tyre wall at speed: one of three lives.
            this.startSpin(now);
          } else {
            this.audio.thud();
            this.shake = Math.max(this.shake, 10);
            this.spawnSparks(this.player);
          }
        }
        this.rivals.forEach(function (rival) {
          global.EmberPhysics.collideBarrier(rival, ob);
        });
      } else if (d2 < ob.r * ob.r && Math.abs(this.player.speed) > 100) {
        if (!this.player.oilUntil || now >= this.player.oilUntil) {
          this.player.oilUntil = now + 900;
          this.spawnDust(this.player, '#5a4a8a', 6);
        }
      }
    }

    // Particles and skids age.
    for (var pi = this.particles.length - 1; pi >= 0; pi--) {
      var pt = this.particles[pi];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt * 0.9;
      pt.size += dt * 6;
      if (pt.life <= 0) this.particles.splice(pi, 1);
    }
    for (var si = this.skids.length - 1; si >= 0; si--) {
      this.skids[si].life -= dt * 0.12;
      if (this.skids[si].life <= 0) this.skids.splice(si, 1);
    }

    // Sound follows the drive.
    var ratio = Math.min(1, Math.abs(this.player.speed) / global.EmberPhysics.TOP_SPEED);
    this.audio.setEngine(ratio, true);
    this.audio.setSkid(this.player.drifting ? 0.1 : 0);

    this.updateCamera(dt);
  };

  Game.prototype.addSkid = function (car) {
    var bx = car.x - Math.cos(car.angle) * 18;
    var by = car.y - Math.sin(car.angle) * 18;
    var px = -Math.sin(car.angle);
    var py = Math.cos(car.angle);
    this.skids.push({
      x1: bx + px * 11, y1: by + py * 11,
      x2: bx + px * 11 - Math.cos(car.angle) * car.speed * 0.016,
      y2: by + py * 11 - Math.sin(car.angle) * car.speed * 0.016,
      life: 1,
    });
    this.skids.push({
      x1: bx - px * 11, y1: by - py * 11,
      x2: bx - px * 11 - Math.cos(car.angle) * car.speed * 0.016,
      y2: by - py * 11 - Math.sin(car.angle) * car.speed * 0.016,
      life: 1,
    });
    if (this.skids.length > 500) this.skids.splice(0, this.skids.length - 500);
  };

  Game.prototype.render = function () {
    var ctx = this.ctx;
    ctx.clearRect(0, 0, global.EmberRender.VIEW_W, global.EmberRender.VIEW_H);
    if (this.phase === 'menu') {
      // Menu shows the track from above with the cars on the grid.
      this.renderer.drawWorld(this);
      this.renderer.drawMenu(this);
      return;
    }
    this.renderer.drawWorld(this);
    this.renderer.drawSpeedLines(this);
    this.renderer.drawWeather(this);
    if (this.phase === 'racing' || this.phase === 'finished' || this.phase === 'countdown') this.renderer.drawHud(this);
    if (this.phase === 'countdown') this.renderer.drawCountdown(this);
    if (this.phase === 'finished') this.renderer.drawResults(this);
  };

  Game.prototype.frame = function (now) {
    var self = this;
    if (!this._last) this._last = now;
    var elapsed = Math.min(0.25, (now - this._last) / 1000);
    this._last = now;
    if (!this.frozen) {
      this._acc += elapsed;
      var steps = 0;
      while (this._acc >= STEP && steps < 5) {
        this.update(STEP, now);
        this._acc -= STEP;
        steps++;
      }
      if (steps === 5) this._acc = 0;
    }
    this.render();
    global.requestAnimationFrame(function (t) { self.frame(t); });
  };

  // Colour names for the results table (kept beside the colour itself).
  function colorNameOf(color) {
    var names = {
      '#ff2e3e': 'Ember #7',
      '#2f9e44': 'Fern #12',
      '#e8590c': 'Solar #23',
      '#7048e8': 'Violet #31',
    };
    return names[color] || color;
  }

  function boot() {
    var canvas = document.getElementById('game');
    var game = new Game(canvas);
    // Attach readable colour names used by the standings table.
    [game.player].concat(game.rivals).forEach(function (car) {
      car.colorName = function () { return colorNameOf(car.color); };
    });
    var params = new URLSearchParams(global.location.search);
    if (params.get('autoplay') === '1') game.autopilot = true;
    var shot = parseInt(params.get('shot') || '', 10);
    if (shot >= 1 && shot <= 4) {
      global.EmberScenes.applyShotScene(game, shot);
      game.frozen = true;
    }
    // Automation hook for playtests and screenshots (state only, no cheats
    // beyond what the URL parameters already expose).
    global.__ember = {
      game: game,
      phase: function () { return game.phase; },
      lap: function () { return game.player.lap; },
      speedKmh: function () { return global.EmberPhysics.kmh(game.player.speed); },
      position: function () { return game.position; },
      finished: function () { return game.phase === 'finished'; },
      totalTime: function () { return game.totalTime(); },
      start: function () { game.startRace(); },
      setAutopilot: function (on) { game.autopilot = !!on; },
      boost: function () { return game.player.boost; },
      boosting: function () { return !!game.player.boosting; },
      spins: function () { return game.player.spinsLeft; },
      slipstream: function () { return !!game.player.slipstream; },
      wrecked: function () { return !!game.wrecked; },
      speed: function () { return game.player.speed; },
    };
    global.requestAnimationFrame(function (t) { game.frame(t); });
    return game;
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  }

  global.EmberGame = { Game: Game, boot: boot };
})(typeof window !== 'undefined' ? window : globalThis);
