// Ember Ridge circuit: a closed loop built from angle-ordered control
// points around a centre, smoothed with a Catmull-Rom spline and sampled
// into a dense centreline. The centreline drives everything: rendering,
// lap progress, AI steering, the minimap and obstacle placement.
(function (global) {
  'use strict';

  var CENTER_X = 1350;
  var CENTER_Y = 820;
  var ROAD_HALF = 58;
  var SAMPLES_PER_SEGMENT = 48;

  // Angle (deg) -> radius. Radius wobbles make the hairpin, the chicane
  // and the long sweep; angles stay ordered so the loop never crosses.
  var CONTROL = [
    [0, 820], [28, 760], [55, 640], [82, 700], [108, 860],
    [135, 830], [162, 690], [188, 620], [214, 780], [240, 880],
    [268, 820], [295, 660], [322, 640], [348, 740],
  ];

  function controlPoints() {
    return CONTROL.map(function (c) {
      var a = (c[0] * Math.PI) / 180;
      return { x: CENTER_X + c[1] * Math.cos(a), y: CENTER_Y + c[1] * Math.sin(a) };
    });
  }

  function catmullRom(p0, p1, p2, p3, t) {
    var t2 = t * t;
    var t3 = t2 * t;
    return {
      x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
      y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
    };
  }

  function buildTrack() {
    var pts = controlPoints();
    var n = pts.length;
    var samples = [];
    for (var i = 0; i < n; i++) {
      var p0 = pts[(i - 1 + n) % n];
      var p1 = pts[i];
      var p2 = pts[(i + 1) % n];
      var p3 = pts[(i + 2) % n];
      for (var s = 0; s < SAMPLES_PER_SEGMENT; s++) {
        samples.push(catmullRom(p0, p1, p2, p3, s / SAMPLES_PER_SEGMENT));
      }
    }
    // Cumulative length and heading per sample.
    var total = 0;
    for (var k = 0; k < samples.length; k++) {
      var a = samples[k];
      var b = samples[(k + 1) % samples.length];
      var dx = b.x - a.x;
      var dy = b.y - a.y;
      var seg = Math.sqrt(dx * dx + dy * dy);
      a.dist = total;
      a.angle = Math.atan2(dy, dx);
      total += seg;
    }
    var bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    samples.forEach(function (p) {
      bounds.minX = Math.min(bounds.minX, p.x);
      bounds.maxX = Math.max(bounds.maxX, p.x);
      bounds.minY = Math.min(bounds.minY, p.y);
      bounds.maxY = Math.max(bounds.maxY, p.y);
    });
    return {
      points: samples,
      length: total,
      roadHalf: ROAD_HALF,
      bounds: bounds,
      startIndex: startIndexOf(samples),
    };
  }

  // The start/finish line sits on the long bottom straight: the sample
  // with the largest y whose heading points mostly +x.
  function startIndexOf(samples) {
    var best = 0;
    var bestY = -Infinity;
    for (var i = 0; i < samples.length; i++) {
      var p = samples[i];
      if (Math.abs(Math.cos(p.angle)) > 0.85 && p.y > bestY) {
        bestY = p.y;
        best = i;
      }
    }
    return best;
  }

  // Nearest centreline sample to (x, y), searched in a window around a
  // previous index so it stays cheap and never jumps across the loop.
  function nearestIndex(track, x, y, hint) {
    var pts = track.points;
    var n = pts.length;
    var window = 90;
    var best = hint;
    var bestD = Infinity;
    for (var o = -window; o <= window; o++) {
      var i = (hint + o + n) % n;
      var dx = pts[i].x - x;
      var dy = pts[i].y - y;
      var d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
    // If the hint was stale, fall back to a full scan once.
    if (bestD > 400 * 400) {
      for (var j = 0; j < n; j++) {
        var ex = pts[j].x - x;
        var ey = pts[j].y - y;
        var dd = ex * ex + ey * ey;
        if (dd < bestD) { bestD = dd; best = j; }
      }
    }
    return { index: best, dist: Math.sqrt(bestD) };
  }

  // Signed lateral offset from the centreline at sample i (+ = left of travel).
  function lateralOffset(track, index, x, y) {
    var p = track.points[index];
    var nx = -Math.sin(p.angle);
    var ny = Math.cos(p.angle);
    return (x - p.x) * nx + (y - p.y) * ny;
  }

  // Curvature ahead: how sharply the road turns in the next metres.
  function curvatureAhead(track, index, aheadMetres) {
    var pts = track.points;
    var n = pts.length;
    var i0 = index;
    var i1 = (index + Math.round((aheadMetres / track.length) * n)) % n;
    var a0 = pts[i0].angle;
    var a1 = pts[i1].angle;
    var d = a1 - a0;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return Math.abs(d);
  }

  global.EmberTrack = {
    buildTrack: buildTrack,
    nearestIndex: nearestIndex,
    lateralOffset: lateralOffset,
    curvatureAhead: curvatureAhead,
  };
})(typeof window !== 'undefined' ? window : globalThis);
