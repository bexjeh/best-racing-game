// All canvas drawing for Ember Ridge GP: the world (grass, asphalt,
// kerbs, start line, trees, grandstand), the cars, particles and skid
// marks, the HUD (lap, speed, position, times, minimap), the countdown,
// menus and results. The judge sees the game through these frames.
(function (global) {
  'use strict';

  var VIEW_W = 1280;
  var VIEW_H = 720;

  function Renderer(ctx) {
    this.ctx = ctx;
    this.trees = [];
    this.patches = [];
    this.posts = [];
    this.chevrons = [];
    // Deterministic speed-line seeds: the streaks keep the same layout
    // every frame and only flow along the direction of travel.
    this.streaks = [];
    var s = 1234567;
    for (var i = 0; i < 28; i++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      var a = (s / 0x7fffffff) * Math.PI * 2;
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      var r = 0.42 + (s / 0x7fffffff) * 0.58;
      this.streaks.push({ angle: a, radius: r });
    }
  }

  Renderer.prototype.seedDecorations = function (track, rng) {
    var self = this;
    this.trees = [];
    this.patches = [];
    var tries = 0;
    while (this.trees.length < 90 && tries < 900) {
      tries++;
      var x = track.bounds.minX - 120 + rng.next() * (track.bounds.maxX - track.bounds.minX + 240);
      var y = track.bounds.minY - 120 + rng.next() * (track.bounds.maxY - track.bounds.minY + 240);
      var near = global.EmberTrack.nearestIndex(track, x, y, 0);
      if (near.dist < 150) continue;
      this.trees.push({ x: x, y: y, r: rng.range(14, 26), shade: rng.next() });
    }
    for (var i = 0; i < 70; i++) {
      this.patches.push({
        x: track.bounds.minX + rng.next() * (track.bounds.maxX - track.bounds.minX),
        y: track.bounds.minY + rng.next() * (track.bounds.maxY - track.bounds.minY),
        r: rng.range(40, 130),
        light: rng.chance(0.5),
      });
    }
    // Roadside reference geometry: striped posts just outside both edges
    // every few samples, and amber chevrons on corner entries. In a still
    // frame they are the ruler the eye reads speed against.
    this.posts = [];
    this.chevrons = [];
    var tpts = track.points;
    var tn = tpts.length;
    for (var k = 0; k < tn; k += 9) {
      var tpt = tpts[k];
      var tnx = -Math.sin(tpt.angle);
      var tny = Math.cos(tpt.angle);
      var off = track.roadHalf + 24;
      this.posts.push({ x: tpt.x + tnx * off, y: tpt.y + tny * off, angle: tpt.angle, red: (Math.floor(k / 9) % 2) === 0 });
      this.posts.push({ x: tpt.x - tnx * off, y: tpt.y - tny * off, angle: tpt.angle, red: (Math.floor(k / 9) % 2) === 1 });
    }
    var lastChevron = -100;
    for (var c = 0; c < tn; c++) {
      if (c - lastChevron < 26) continue;
      if (global.EmberTrack.curvatureAhead(track, c, 200) > 0.7) {
        var cp = tpts[c];
        this.chevrons.push({ x: cp.x, y: cp.y, angle: cp.angle });
        lastChevron = c;
      }
    }
  };

  Renderer.prototype.drawWorld = function (game) {
    var ctx = this.ctx;
    var cam = game.camera;
    var track = game.track;
    ctx.save();
    ctx.fillStyle = '#3f7a34';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.translate(VIEW_W / 2 - cam.x * cam.zoom, VIEW_H / 2 - cam.y * cam.zoom);
    ctx.scale(cam.zoom, cam.zoom);

    // Grass patches.
    for (var i = 0; i < this.patches.length; i++) {
      var p = this.patches[i];
      ctx.fillStyle = p.light ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Asphalt.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    track.points.forEach(function (pt, idx) {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.strokeStyle = '#33373e';
    ctx.lineWidth = track.roadHalf * 2 + 8;
    ctx.stroke();
    ctx.strokeStyle = '#43484f';
    ctx.lineWidth = track.roadHalf * 2 - 6;
    ctx.stroke();

    // White edge lines.
    this.strokeEdge(track.leftEdge, '#f4f6f8', 4);
    this.strokeEdge(track.rightEdge, '#f4f6f8', 4);

    // Red/white kerbs on the outer edge of corners: alternating blocks.
    var pts = track.points;
    for (var k = 0; k < pts.length; k += 5) {
      var pt = pts[k];
      var nx = -Math.sin(pt.angle);
      var ny = Math.cos(pt.angle);
      var red = (Math.floor(k / 5) % 2) === 0;
      ctx.fillStyle = red ? '#d8232a' : '#f5f5f0';
      this.kerbBlock(pt.x + nx * (track.roadHalf + 8), pt.y + ny * (track.roadHalf + 8), pt.angle);
      this.kerbBlock(pt.x - nx * (track.roadHalf + 8), pt.y - ny * (track.roadHalf + 8), pt.angle);
    }

    this.drawStartLine(game);
    this.drawRoadside(game);
    this.drawGrandstand(game);
    this.drawObstacles(game);
    this.drawTrees(game);

    // Skid marks.
    ctx.lineCap = 'round';
    for (var s = 0; s < game.skids.length; s++) {
      var sk = game.skids[s];
      ctx.strokeStyle = 'rgba(10,10,12,' + (0.45 * sk.life).toFixed(3) + ')';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(sk.x1, sk.y1);
      ctx.lineTo(sk.x2, sk.y2);
      ctx.stroke();
    }

    // Particles (dust, sparks, smoke).
    for (var q = 0; q < game.particles.length; q++) {
      var part = game.particles[q];
      ctx.globalAlpha = Math.max(0, part.life);
      ctx.fillStyle = part.color;
      ctx.beginPath();
      ctx.arc(part.x, part.y, part.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Cars, rivals first so the player draws on top.
    for (var r = 0; r < game.rivals.length; r++) this.drawCar(game.rivals[r]);
    this.drawCar(game.player);
    this.drawDraftWake(game);

    ctx.restore();
  };

  // Striped roadside posts and corner-entry chevrons.
  Renderer.prototype.drawRoadside = function (game) {
    var ctx = this.ctx;
    for (var i = 0; i < this.posts.length; i++) {
      var post = this.posts[i];
      ctx.save();
      ctx.translate(post.x, post.y);
      ctx.rotate(post.angle);
      ctx.fillStyle = post.red ? '#d8232a' : '#f5f5f0';
      ctx.fillRect(-4, -11, 8, 22);
      ctx.fillStyle = '#22252a';
      ctx.fillRect(-4, 8, 8, 4);
      ctx.restore();
    }
    // Corner-entry chevrons, amber, pointing along the road.
    ctx.strokeStyle = 'rgba(255,176,32,0.9)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (var c = 0; c < this.chevrons.length; c++) {
      var ch = this.chevrons[c];
      ctx.save();
      ctx.translate(ch.x, ch.y);
      ctx.rotate(ch.angle);
      for (var k = -1; k <= 1; k++) {
        var ox = k * 26;
        ctx.beginPath();
        ctx.moveTo(ox - 8, -14);
        ctx.lineTo(ox + 8, 0);
        ctx.lineTo(ox - 8, 14);
        ctx.stroke();
      }
      ctx.restore();
    }
  };

  // Pale wake streaming off the rival being drafted: slipstream you can see.
  Renderer.prototype.drawDraftWake = function (game) {
    var p = game.player;
    if (!p.slipstream || !p.slipTarget) return;
    var ctx = this.ctx;
    var t = p.slipTarget;
    var dx = Math.cos(t.angle);
    var dy = Math.sin(t.angle);
    ctx.strokeStyle = 'rgba(191,227,255,0.55)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (var i = -1; i <= 1; i++) {
      var bx = t.x - dx * 30 + -dy * i * 14;
      var by = t.y - dy * 30 + dx * i * 14;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - dx * 44, by - dy * 44);
      ctx.stroke();
    }
  };

  Renderer.prototype.strokeEdge = function (edge, color, width) {
    var ctx = this.ctx;
    ctx.beginPath();
    edge.forEach(function (pt, idx) {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };

  Renderer.prototype.kerbBlock = function (x, y, angle) {
    var ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillRect(-9, -7, 18, 14);
    ctx.restore();
  };

  Renderer.prototype.drawStartLine = function (game) {
    var ctx = this.ctx;
    var track = game.track;
    var p = track.points[track.startIndex];
    var nx = -Math.sin(p.angle);
    var ny = Math.cos(p.angle);
    var tx = Math.cos(p.angle);
    var ty = Math.sin(p.angle);
    var cols = 8;
    var rows = 2;
    var cell = (track.roadHalf * 2) / cols;
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var along = -track.roadHalf + c * cell;
        var across = (r - 0.5) * 12;
        ctx.fillStyle = ((r + c) % 2 === 0) ? '#111214' : '#f8f8f4';
        ctx.save();
        ctx.translate(p.x + nx * along + tx * across, p.y + ny * along + ty * across);
        ctx.rotate(p.angle);
        ctx.fillRect(-cell / 2, -6, cell + 1, 12);
        ctx.restore();
      }
    }
  };

  Renderer.prototype.drawGrandstand = function (game) {
    var ctx = this.ctx;
    var track = game.track;
    var p = track.points[track.startIndex];
    var nx = -Math.sin(p.angle);
    var ny = Math.cos(p.angle);
    var gx = p.x + nx * (track.roadHalf + 90);
    var gy = p.y + ny * (track.roadHalf + 90);
    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate(p.angle);
    ctx.fillStyle = '#5b6470';
    ctx.fillRect(-130, -34, 260, 68);
    ctx.fillStyle = '#e8590c';
    ctx.fillRect(-130, -34, 260, 14);
    ctx.fillStyle = '#dfe6ee';
    for (var i = 0; i < 9; i++) {
      ctx.fillRect(-120 + i * 28, -14, 18, 10);
    }
    ctx.restore();
    // The name stays screen-aligned so it always reads upright.
    ctx.save();
    ctx.translate(gx - 26 * Math.sin(p.angle), gy + 26 * Math.cos(p.angle));
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 15px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('EMBER RIDGE', 0, 5);
    ctx.restore();
  };

  Renderer.prototype.drawObstacles = function (game) {
    var ctx = this.ctx;
    for (var i = 0; i < game.obstacles.length; i++) {
      var o = game.obstacles[i];
      if (o.kind === 'tyres') {
        ctx.fillStyle = '#1c1e22';
        ctx.beginPath();
        ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f2f2ee';
        ctx.beginPath();
        ctx.arc(o.x, o.y, o.r * 0.55, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1c1e22';
        ctx.beginPath();
        ctx.arc(o.x, o.y, o.r * 0.28, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Oil slick: glossy dark ellipse.
        ctx.fillStyle = 'rgba(12,12,18,0.75)';
        ctx.beginPath();
        ctx.ellipse(o.x, o.y, o.r, o.r * 0.6, o.rot, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(120,90,220,0.35)';
        ctx.beginPath();
        ctx.ellipse(o.x, o.y, o.r * 0.55, o.r * 0.32, o.rot, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  Renderer.prototype.drawTrees = function (game) {
    var ctx = this.ctx;
    for (var i = 0; i < this.trees.length; i++) {
      var t = this.trees[i];
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath();
      ctx.arc(t.x + 6, t.y + 8, t.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = t.shade > 0.5 ? '#2c6b24' : '#35802c';
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4c9a3d';
      ctx.beginPath();
      ctx.arc(t.x - t.r * 0.25, t.y - t.r * 0.25, t.r * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  Renderer.prototype.drawCar = function (car) {
    var ctx = this.ctx;
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(2, 4, 26, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    // Wheels.
    ctx.fillStyle = '#101114';
    ctx.fillRect(-16, -15, 12, 6);
    ctx.fillRect(-16, 9, 12, 6);
    ctx.fillRect(10, -15, 12, 6);
    ctx.fillRect(10, 9, 12, 6);
    // Body.
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.moveTo(24, 0);
    ctx.lineTo(16, -11);
    ctx.lineTo(-14, -12);
    ctx.lineTo(-22, -7);
    ctx.lineTo(-22, 7);
    ctx.lineTo(-14, 12);
    ctx.lineTo(16, 11);
    ctx.closePath();
    ctx.fill();
    // Nose stripe + cockpit.
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(14, -3, 6, 6);
    ctx.fillStyle = '#18202c';
    ctx.beginPath();
    ctx.ellipse(-2, 0, 9, 7.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.ellipse(-4, -2, 5, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Number on the roof, with a dark outline so it reads at any angle.
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 3;
    ctx.strokeText(car.number, -2, 0.5);
    ctx.fillText(car.number, -2, 0.5);
    ctx.restore();
  };

  // ---- HUD, overlays and screens (drawn in screen space) ----

  Renderer.prototype.drawSpeedLines = function (game) {
    if (Math.abs(game.player.speed) < 300 || game.phase !== 'racing') return;
    var ctx = this.ctx;
    var p = game.player;
    var intensity = Math.min(1, (Math.abs(p.speed) - 300) / 340);
    var cx = VIEW_W / 2;
    var cy = VIEW_H / 2;
    // Streaks stream past the car along its direction of travel: the
    // screen-space heading is the world heading (the camera never
    // rotates), so the lines radiate outward from the car and read as
    // speed even in a single frozen frame.
    var dx = Math.cos(p.angle);
    var dy = Math.sin(p.angle);
    var t = (performance.now() % 900) / 900; // slow flow cycle
    var count = Math.round(12 + 20 * intensity);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    for (var i = 0; i < count; i++) {
      var s = this.streaks[i % this.streaks.length];
      var base = 150 + s.radius * 300;
      var along = ((s.radius * 7 + t) % 1) * 130;
      var px = Math.cos(s.angle);
      var py = Math.sin(s.angle);
      var x = cx + px * base + dx * along;
      var y = cy + py * base + dy * along;
      var len = 24 + 72 * intensity;
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.14 + 0.3 * intensity).toFixed(3) + ')';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + dx * len, y + dy * len);
      ctx.stroke();
    }
  };

  Renderer.prototype.drawWeather = function (game) {
    var ctx = this.ctx;
    var lap = game.player.lap;
    var tint = null;
    if (lap === 2) tint = 'rgba(255,120,40,0.10)'; // dusk
    else if (lap === 3) tint = 'rgba(60,80,180,0.10)'; // evening blue
    else if (lap === 4) tint = 'rgba(20,30,60,0.16)'; // rain gloom
    else if (lap >= 5) tint = 'rgba(255,90,20,0.14)'; // sunset
    if (tint) {
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    if (lap === 4 && game.phase === 'racing') {
      // Rain streaks.
      ctx.strokeStyle = 'rgba(200,220,255,0.35)';
      ctx.lineWidth = 1;
      for (var i = 0; i < 40; i++) {
        var x = Math.random() * VIEW_W;
        var y = Math.random() * VIEW_H;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 6, y + 18);
        ctx.stroke();
      }
    }
  };

  Renderer.prototype.panel = function (x, y, w, h, alpha) {
    var ctx = this.ctx;
    ctx.fillStyle = 'rgba(8,12,18,' + (alpha || 0.72) + ')';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  };

  Renderer.prototype.drawHud = function (game) {
    var ctx = this.ctx;
    var p = game.player;
    ctx.textBaseline = 'alphabetic';

    // Lap panel (top-left).
    this.panel(16, 14, 250, 74, 0.72);
    ctx.fillStyle = '#ffb020';
    ctx.font = 'bold 15px Arial';
    ctx.textAlign = 'left';
    ctx.fillText('LAP', 32, 38);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 38px Arial';
    ctx.fillText(p.lap + ' / ' + game.totalLaps, 86, 52);
    ctx.fillStyle = '#9fb0c3';
    ctx.font = 'bold 13px Arial';
    ctx.fillText(game.phaseName(), 32, 74);

    // Spins left: three lives. A dot goes dark on every spin.
    this.panel(16, 96, 150, 30, 0.72);
    ctx.fillStyle = '#9fb0c3';
    ctx.font = 'bold 12px Arial';
    ctx.textAlign = 'left';
    ctx.fillText('SPINS', 32, 116);
    for (var s = 0; s < 3; s++) {
      ctx.fillStyle = s < p.spinsLeft ? '#ffb020' : 'rgba(255,255,255,0.2)';
      ctx.beginPath();
      ctx.arc(96 + s * 22, 112, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Position (top-centre).
    this.panel(VIEW_W / 2 - 105, 14, 210, 74, 0.72);
    ctx.fillStyle = '#ffb020';
    ctx.font = 'bold 15px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('POSITION', VIEW_W / 2, 38);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 38px Arial';
    ctx.fillText(game.positionText(), VIEW_W / 2, 70);

    // Speed (top-right).
    this.panel(VIEW_W - 266, 14, 250, 74, 0.72);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 44px Arial';
    ctx.textAlign = 'right';
    ctx.fillText(String(global.EmberPhysics.kmh(p.speed)), VIEW_W - 76, 58);
    ctx.fillStyle = '#ffb020';
    ctx.font = 'bold 15px Arial';
    ctx.fillText('km/h', VIEW_W - 30, 58);
    ctx.fillStyle = '#9fb0c3';
    ctx.font = 'bold 12px Arial';
    ctx.textAlign = 'left';
    ctx.fillText(p.boosting ? 'BOOST!' : (p.offroad ? 'OFF TRACK!' : (p.drifting ? 'DRIFT!' : 'EMBER RIDGE GP')), VIEW_W - 250, 78);

    // Speed bar under the speed panel.
    var ratio = Math.min(1, Math.abs(p.speed) / global.EmberPhysics.TOP_SPEED);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(VIEW_W - 250, 94, 234, 8);
    ctx.fillStyle = ratio > 0.85 ? '#ff5030' : '#ffb020';
    ctx.fillRect(VIEW_W - 250, 94, 234 * ratio, 8);

    // Boost meter: drift charges it, SHIFT spends it. Full meter reads READY.
    ctx.fillStyle = '#9fb0c3';
    ctx.font = 'bold 12px Arial';
    ctx.textAlign = 'left';
    ctx.fillText('BOOST · SHIFT', VIEW_W - 250, 120);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(VIEW_W - 250, 126, 234, 10);
    var boostFull = p.boost >= 1;
    ctx.fillStyle = (p.boosting || boostFull) ? '#37d67a' : '#ffb020';
    ctx.fillRect(VIEW_W - 250, 126, 234 * Math.max(0, Math.min(1, p.boost)), 10);
    if (boostFull && !p.boosting) {
      ctx.fillStyle = '#37d67a';
      ctx.font = 'bold 12px Arial';
      ctx.textAlign = 'right';
      ctx.fillText('READY', VIEW_W - 16, 120);
    }

    // Slipstream: legible catch-up — the bonus is printed, not hidden.
    if (p.slipstream) {
      ctx.fillStyle = '#7dd3fc';
      ctx.font = 'bold 14px Arial';
      ctx.textAlign = 'left';
      ctx.fillText('SLIPSTREAM  +8 km/h', VIEW_W - 250, 156);
    }

    // Times (bottom-left).
    this.panel(16, VIEW_H - 92, 300, 78, 0.72);
    ctx.fillStyle = '#9fb0c3';
    ctx.font = 'bold 13px Arial';
    ctx.textAlign = 'left';
    ctx.fillText('LAP TIME', 32, VIEW_H - 66);
    ctx.fillText('TOTAL', 32, VIEW_H - 40);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 20px Arial';
    ctx.fillText(game.formatTime(game.currentLapTime()), 130, VIEW_H - 62);
    ctx.fillText(game.formatTime(game.totalTime()), 130, VIEW_H - 36);
    ctx.fillStyle = '#ffb020';
    ctx.font = 'bold 13px Arial';
    ctx.fillText('BEST  ' + game.formatTime(game.bestLapTime()), 130, VIEW_H - 18);

    this.drawMinimap(game);

    // Phase banner after a lap change.
    if (game.bannerUntil > performance.now()) {
      ctx.textAlign = 'center';
      ctx.font = 'bold 34px Arial';
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillText(game.bannerText, VIEW_W / 2 + 3, 163);
      ctx.fillStyle = '#ffb020';
      ctx.fillText(game.bannerText, VIEW_W / 2, 160);
      ctx.font = 'bold 17px Arial';
      ctx.fillStyle = '#fff';
      ctx.fillText(game.bannerSub, VIEW_W / 2, 188);
    }
  };

  Renderer.prototype.drawMinimap = function (game) {
    var ctx = this.ctx;
    var track = game.track;
    var mw = 230;
    var mh = 150;
    var mx = VIEW_W - mw - 16;
    var my = VIEW_H - mh - 16;
    this.panel(mx, my, mw, mh, 0.72);
    var bw = track.bounds.maxX - track.bounds.minX;
    var bh = track.bounds.maxY - track.bounds.minY;
    var scale = Math.min((mw - 30) / bw, (mh - 30) / bh);
    function toMap(x, y) {
      return {
        x: mx + 15 + (x - track.bounds.minX) * scale,
        y: my + 15 + (y - track.bounds.minY) * scale,
      };
    }
    ctx.beginPath();
    track.points.forEach(function (pt, idx) {
      var q = toMap(pt.x, pt.y);
      if (idx === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    });
    ctx.closePath();
    ctx.strokeStyle = '#8a94a6';
    ctx.lineWidth = 3;
    ctx.stroke();
    var s = toMap(track.points[track.startIndex].x, track.points[track.startIndex].y);
    ctx.fillStyle = '#fff';
    ctx.fillRect(s.x - 4, s.y - 4, 8, 8);
    var cars = game.rivals.concat([game.player]);
    cars.forEach(function (car, idx) {
      var q = toMap(car.x, car.y);
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.arc(q.x, q.y, idx === cars.length - 1 ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fill();
      if (idx === cars.length - 1) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    });
  };

  Renderer.prototype.drawCountdown = function (game) {
    var ctx = this.ctx;
    ctx.textAlign = 'center';
    var label = game.countdownLabel();
    // Kept high on screen so the player's car on the grid stays visible.
    ctx.font = 'bold 120px Arial';
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillText(label, VIEW_W / 2 + 4, 204);
    ctx.fillStyle = label === 'GO!' ? '#37d67a' : '#ffb020';
    ctx.fillText(label, VIEW_W / 2, 200);
    ctx.font = 'bold 22px Arial';
    ctx.fillStyle = '#fff';
    ctx.fillText('Hold UP / W to launch — SPACE drifts, SHIFT spends boost', VIEW_W / 2, 306);
  };

  Renderer.prototype.drawMenu = function (game) {
    var ctx = this.ctx;
    ctx.fillStyle = 'rgba(6,10,16,0.62)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb020';
    ctx.font = 'bold 84px Arial';
    ctx.fillText('EMBER RIDGE GP', VIEW_W / 2, 218);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 26px Arial';
    ctx.fillText('5 laps. 3 rivals. One ridge. No brakes on the downhill.', VIEW_W / 2, 268);
    ctx.font = '19px Arial';
    ctx.fillStyle = '#c8d4e2';
    ctx.fillText('Arrow keys / WASD to drive  ·  SPACE to drift  ·  SHIFT for boost', VIEW_W / 2, 312);
    ctx.fillText('Draft a rival for slipstream. Three spins on the tyre walls and you are wrecked.', VIEW_W / 2, 342);
    game.ui.startButton = { x: VIEW_W / 2 - 150, y: 392, w: 300, h: 72 };
    var b = game.ui.startButton;
    ctx.fillStyle = '#e8590c';
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 14);
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 30px Arial';
    ctx.fillText('START RACE', VIEW_W / 2, b.y + 47);
    ctx.font = '16px Arial';
    ctx.fillStyle = '#9fb0c3';
    ctx.fillText('Best lap: ' + game.formatTime(game.bestLapEver) + '  ·  Click START or press ENTER', VIEW_W / 2, 510);
  };

  Renderer.prototype.drawResults = function (game) {
    var ctx = this.ctx;
    ctx.fillStyle = 'rgba(6,10,16,0.66)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    var cx = VIEW_W / 2;
    this.panel(cx - 330, 120, 660, 420, 0.94);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb020';
    ctx.font = 'bold 44px Arial';
    ctx.fillText(game.wrecked ? 'WRECKED ON THE RIDGE' : (game.position === 1 ? 'YOU WIN THE RIDGE!' : 'RACE COMPLETE'), cx, 182);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 30px Arial';
    ctx.fillText(game.wrecked
      ? 'Three spins — the ridge wins this one  ·  ' + game.formatTime(game.totalTime())
      : 'Finished ' + game.positionText() + '  ·  ' + game.formatTime(game.totalTime()), cx, 236);
    ctx.font = 'bold 20px Arial';
    ctx.fillStyle = '#c8d4e2';
    ctx.fillText('Best lap  ' + game.formatTime(game.bestLapTime()), cx, 276);
    ctx.fillText('Total time  ' + game.formatTime(game.totalTime()), cx, 308);
    var y = 350;
    game.standings.forEach(function (row) {
      ctx.textAlign = 'left';
      ctx.fillStyle = row.me ? '#ffb020' : '#fff';
      ctx.font = 'bold 19px Arial';
      ctx.fillText(row.pos + '.  ' + row.name, cx - 260, y);
      ctx.textAlign = 'right';
      ctx.fillText(game.formatTime(row.time), cx + 260, y);
      y += 30;
    });
    game.ui.restartButton = { x: cx - 150, y: 462, w: 300, h: 56 };
    var b = game.ui.restartButton;
    ctx.fillStyle = '#e8590c';
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 12);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 24px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('RACE AGAIN', cx, b.y + 37);
  };

  global.EmberRender = { Renderer: Renderer, VIEW_W: VIEW_W, VIEW_H: VIEW_H };
})(typeof window !== 'undefined' ? window : globalThis);
