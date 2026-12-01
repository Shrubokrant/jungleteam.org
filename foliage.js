/* Jungle foliage frame (side-oriented, layered, physical).
 *
 * Leaves hang from the canopy at the top of the page; below the first screen, big
 * side leaves grow inward from each gutter, sparse and small at first and denser and
 * wider the deeper the page goes. Each pivots around its stem. They scroll with the page, so new leaves come into view as you
 * go down, and they get darker the deeper they sit (DEPTH_DARK).
 * Several overlapping layers per side, every leaf full-colour with a hard
 * screen-space drop-shadow so overlapping shapes stay readable. Lianas hang from
 * the top corners. Nothing crosses into the content grid, and the overlay is
 * pointer-events:none so links stay clickable.
 *
 * Motion = one rAF loop per leaf:
 *   - idle: a gentle slow sine sway (randomised speed/phase)
 *   - scroll: scroll activity (0..1, fades when you stop) boosts that sine's amplitude, so
 *     leaves sway softly back and forth while scrolling — never pinned at a limit
 *   - mouse: leaves near the cursor are pushed away like wind (damped spring), then settle back
 *
 * Config (optional): set window.__JUNGLE_FOLIAGE__ before this script, e.g.
 *   { contentSelector: ".md-main__inner" }   // measure margins outside this element
 *   { contentMaxWidth: 1180 }                // or assume a centred column this wide
 */
(function () {
  "use strict";

  var SCRIPT = document.currentScript;
  var BASE = new URL("foliage/", SCRIPT.src);
  var REDUCE = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var CFG = window.__JUNGLE_FOLIAGE__ || {};
  var TARGET_SEL = CFG.contentSelector || ".md-main__inner";
  var CONTENT_MAXW = CFG.contentMaxWidth || 0;

  var LEAVES = ["leaf-trio", "monstera", "big-leaf", "philodendron"];
  // intrinsic aspect (height / width) of each motif's viewBox
  var ASPECT = {
    "leaf-trio": 0.834, "monstera": 1.009, "big-leaf": 1.256,
    "philodendron": 1.068, "liana-thick": 2.315
  };

  // depth layers, back -> front. No opacity (full colour); depth = size + brightness + shadow.
  var LAYERS = [
    { count: 6, sizeFrac: 0.70, bright: 0.80, z: 1 },
    { count: 5, sizeFrac: 0.84, bright: 0.91, z: 2 },
    { count: 4, sizeFrac: 0.97, bright: 1.00, z: 3 }
  ];

  // overridable per page via window.__JUNGLE_FOLIAGE__ (defaults tuned for the wide docs gutters)
  var MIN_GUTTER = CFG.minGutter != null ? CFG.minGutter : 120;  // px; thinner side is skipped
  var MOUSE_R = 280;        // px radius of cursor influence
  var EDGE_PUSH = CFG.edgePush != null ? CFG.edgePush : 70;       // px the stem is pushed off-screen
  var LEAF_SCALE = CFG.leafScale != null ? CFG.leafScale : 0.7;   // overall leaf size
  // torsion-spring constants (degrees, seconds)
  // brightness at the very bottom of the page, relative to the top (1 = no darkening)
  var DEPTH_DARK = CFG.depthDark != null ? CFG.depthDark : 0.42;
  // brightness at the very top of the page: sunlit canopy
  var TOP_LIT = CFG.topLit != null ? CFG.topLit : 1.25;
  var STIFF = 40, DAMP = 5, SCROLL_SWAY = 3.5, SCROLL_FREQ = 3.0, MOUSE_K = 200, MAX_SWING = 14;
  // while scrolling, leaves get an extra SCROLL_SWAY-deg oscillation at SCROLL_FREQ rad/s (~2s period)

  // RNG re-seeded randomly per page load → a fresh arrangement on every reload.
  // build() resets to this per-load seed so a resize keeps the same arrangement.
  var BASE_SEED = (Math.random() * 0x7fffffff) | 0;
  var seed = BASE_SEED;
  function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
  function rr(a, b) { return a + (b - a) * rnd(); }
  function pick(a) { return a[Math.floor(rnd() * a.length) % a.length]; }
  // quantised random: a multiple of `step` within +/- maxAbs (discrete buckets, no micro-jitter)
  function qStep(maxAbs, step) {
    var n = Math.round(maxAbs / step);
    return (Math.floor(rnd() * (2 * n + 1)) - n) * step;
  }

  // Worst-case INWARD horizontal extent of a motif, as a multiple of its reach,
  // over its whole sway range. Accounts for body width + base angle + max swing,
  // so we can size leaves to never cross the content edge even mid-sway.
  function maxInwardFactor(kind, aspect, dev) {
    var k = 1 / (2 * aspect);                      // half body-width / reach
    var swing = (MAX_SWING + 3) * Math.PI / 180;   // + idle headroom
    var d = dev * Math.PI / 180, m = 0;
    for (var p = d - swing; p <= d + swing + 1e-6; p += 0.04) {
      var a = Math.abs(p);
      var f = kind === "liana" ? (Math.sin(a) + k * Math.cos(a))
                               : (Math.cos(a) + k * Math.sin(a));
      if (f > m) m = f;
    }
    return m;
  }

  var root = null, items = [], raf = null, builtH = 0;

  function addItem(o) {
    var aspect = ASPECT[o.name];
    var W = o.reach / aspect, H = o.reach;     // displayed size; reach = stem->tip length
    var pivY = (o.kind === "liana") ? 0 : 1;   // leaves pivot at bottom stem, lianas at top
    var el = document.createElement("div");
    el.className = "jf-item";
    el.style.left = (o.anchorX - W / 2) + "px";
    el.style.top = (o.anchorY - H * pivY) + "px";
    el.style.width = W + "px";
    el.style.zIndex = o.z;
    // soft, screen-space shadow (wrapper isn't rotated) + per-layer brightness for depth
    var s = o.reach;
    el.style.filter = "drop-shadow(" + (s * 0.05).toFixed(1) + "px " + (s * 0.06).toFixed(1) +
      "px " + (s * 0.03).toFixed(1) + "px rgba(5,12,0,.6)) brightness(" + (o.bright * o.depth).toFixed(3) + ")";

    var img = document.createElement("img");
    img.src = new URL(o.name + ".svg", BASE).href;
    img.alt = ""; img.draggable = false;
    img.style.transformOrigin = o.pivot;       // stem (leaves: bottom; lianas: top)
    img.style.transform = "rotate(" + o.baseAngle + "deg)";  // correct orientation before first frame
    el.appendChild(img);
    root.appendChild(el);

    items.push({
      img: img, kind: o.kind, base: o.baseAngle,
      el: el, ax: o.anchorX, ay: o.anchorY, reach: o.reach,
      theta: 0, omega: 0,
      idleAmp: rr(1.4, 3.0), idleSpd: rr(0.4, 0.9), phase: rr(0, 6.28),
      kick: (rnd() * 2 - 1) * (0.6 + o.bright)   // front leaves react a bit more
    });
  }

  // tip direction (unit vector, screen coords y-down) for a given render angle
  function tipDir(it, angDeg) {
    var a = angDeg * Math.PI / 180;
    return it.kind === "liana"
      ? { x: -Math.sin(a), y: Math.cos(a) }    // hangs down at angle 0
      : { x: Math.sin(a), y: -Math.cos(a) };   // points up at angle 0
  }

  function build() {
    seed = BASE_SEED;       // same arrangement across resizes within a page load
    if (root) root.remove();
    items = [];
    var vw = window.innerWidth, vh = window.innerHeight;
    // measured before the layer exists, so the layer never feeds its own height back
    var docH = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight, vh);
    root = document.createElement("div");
    root.id = "jungle-foliage";
    root.style.height = docH + "px";
    document.body.appendChild(root);
    builtH = docH;
    var rect;
    var t = TARGET_SEL && document.querySelector(TARGET_SEL);
    if (t) { var r = t.getBoundingClientRect(); rect = { left: r.left, right: r.right }; }
    else if (CONTENT_MAXW) { var cw = Math.min(CONTENT_MAXW, vw); rect = { left: (vw - cw) / 2, right: (vw + cw) / 2 }; }
    else rect = { left: vw * 0.2, right: vw * 0.8 };

    var header = document.querySelector(".md-header");
    var headH = (header && header.offsetHeight) || 8;
    var gutterL = rect.left, gutterR = vw - rect.right;

    function leaves(isLeft) {
      var zone = isLeft ? gutterL : gutterR;
      if (zone < MIN_GUTTER) return;
      var orient = isLeft ? 90 : -90;                 // point inward
      var edge = isLeft ? 0 : vw;

      // size `desired` down until its worst-case inward extent fits the gutter
      function place(name, kind, layer, anchorX, anchorY, dev, desired) {
        var inset = isLeft ? (anchorX - edge) : (edge - anchorX);   // negative when pushed off-screen
        var budget = zone * 0.97 - inset - 8;                        // off-screen push frees inward budget
        var reach = Math.max(40, Math.min(desired, budget / (maxInwardFactor(kind, ASPECT[name], dev) + 0.05)));
        addItem({
          name: name, kind: kind, pivot: kind === "liana" ? "50% 0%" : "50% 100%",
          anchorX: anchorX, anchorY: anchorY, reach: reach,
          baseAngle: (kind === "liana" ? 0 : orient) + dev, bright: layer.bright, z: layer.z,
          depth: TOP_LIT + (DEPTH_DARK - TOP_LIT) * Math.pow(Math.min(1, Math.max(0, anchorY / docH)), 0.75)
        });
      }

      // Resolution-independent size: leaves are sized from the VIEWPORT (capped), not the leftover
      // gutter — so they don't balloon on ultrawide or vanish on laptops. place() still clamps to
      // the gutter so they never cross the content; count scales with viewport height for density.
      var baseReach = Math.min(Math.max(vh * 0.30, 150), 320);
      // Top of the page: only leaves hanging down from the canopy, stems along the top.
      var hang = Math.max(5, Math.round(zone / 35));
      for (var h = 0; h < hang; h++) {
        var hx = edge + (isLeft ? 1 : -1) * zone * (h + rr(0.1, 0.9)) / hang * 0.85;
        var hy = headH + rr(-30, vh * 0.18);
        var hl = LAYERS[Math.floor(rnd() * LAYERS.length) % LAYERS.length];
        place(pick(LEAVES), "leaf", hl, hx, hy, (isLeft ? 90 : -90) + qStep(25, 5),
              baseReach * hl.sizeFrac * LEAF_SCALE * rr(0.75, 1.15));
      }

      // Below the first screen, side leaves ramp in: rare and small near the top,
      // denser and reaching further into the gutter the deeper the page goes.
      var START = vh * 0.55;
      LAYERS.forEach(function (layer) {
        var count = Math.max(2, Math.round(layer.count * 1.5 * docH / 850));
        var span = docH / count;
        for (var i = 0; i < count; i++) {
          var anchorY = (i + 0.5) * span + rr(-span * 0.35, span * 0.35);
          if (anchorY < START) continue;
          var ramp = Math.min(1, (anchorY - START) / Math.max(1, docH * 0.75 - START));   // 0 near the top, 1 deep down
          if (rnd() > 0.2 + 0.8 * ramp) continue;                    // density
          var push = (EDGE_PUSH + rr(0, 60)) * LEAF_SCALE;           // hide the stem/base off-screen
          var anchorX = edge + (isLeft ? -push : push);
          var desired = baseReach * layer.sizeFrac * LEAF_SCALE * (0.6 + 0.7 * ramp) * (1 + qStep(0.20, 0.10));
          place(pick(LEAVES), "leaf", layer, anchorX, anchorY, qStep(30, 10), desired);
        }
      });

      // a few lianas hanging from the top of the gutter
      var n = Math.max(1, Math.round(zone / 200));
      for (var l = 0; l < n; l++) {
        var ax = edge + (isLeft ? rr(8, zone * 0.45) : -rr(8, zone * 0.45));
        var desiredL = Math.min(vh * 0.34, zone * 1.4) * (0.7 + 0.3 * rnd());
        place("liana-thick", "liana", LAYERS[2], ax, headH - 6, qStep(16, 8), desiredL);
      }
    }

    leaves(true);
    leaves(false);
  }

  // interaction state
  var mx = -1e4, my = -1e4, lastY = window.scrollY || 0, scrollAccum = 0, scrollActivity = 0;
  window.addEventListener("mousemove", function (e) { mx = e.clientX; my = e.clientY; }, { passive: true });
  window.addEventListener("mouseout", function (e) { if (!e.relatedTarget) { mx = -1e4; my = -1e4; } });
  // accumulate scroll distance; the frame loop turns it into a 0..1 "activity" that boosts the sway
  window.addEventListener("scroll", function () {
    var y = window.scrollY || 0; scrollAccum += Math.abs(y - lastY); lastY = y;
  }, { passive: true });

  var t0 = null, last = 0;
  function frame(ts) {
    if (t0 === null) { t0 = ts; last = ts; }
    var t = (ts - t0) / 1000;
    var dt = Math.min(0.05, Math.max(0.001, (ts - last) / 1000)); last = ts;
    // scroll activity: rises with scroll speed (0..1), fades smoothly when scrolling stops
    scrollActivity = Math.max(scrollActivity * 0.92, Math.min(1, scrollAccum / 45));
    scrollAccum = 0;

    var sy = window.scrollY || 0, vh = window.innerHeight, pmy = my + sy;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      // only leaves on or near the screen move; the rest keep their last pose
      if (it.ay + it.reach < sy - 200 || it.ay - it.reach > sy + vh + 200) continue;
      // torsion spring (mouse wind only): restoring + damping
      var accel = -STIFF * it.theta - DAMP * it.omega;
      it.omega += accel * dt;
      // mouse wind: push the tip away from the cursor
      if (mx > -9e3) {
        var dir = tipDir(it, it.base + it.theta);
        var ddx = (it.ax + dir.x * it.reach * 0.55) - mx, ddy = (it.ay + dir.y * it.reach * 0.55) - pmy;
        var d = Math.sqrt(ddx * ddx + ddy * ddy);
        if (d < MOUSE_R) {
          var f = 1 - d / MOUSE_R;
          var cross = dir.x * (pmy - it.ay) - dir.y * (mx - it.ax);
          it.omega += -(cross >= 0 ? 1 : -1) * f * MOUSE_K * dt;
        }
      }
      it.theta += it.omega * dt;
      if (it.theta > MAX_SWING) { it.theta = MAX_SWING; it.omega *= -0.3; }
      else if (it.theta < -MAX_SWING) { it.theta = -MAX_SWING; it.omega *= -0.3; }

      // slow ambient idle sway + a gentle faster oscillation that scrolling fades in/out
      var sway = it.idleAmp * Math.sin(t * it.idleSpd + it.phase)
               + scrollActivity * SCROLL_SWAY * Math.sin(t * SCROLL_FREQ + it.phase);
      var ang = it.base + it.theta + sway;
      it.img.style.transform = "rotate(" + ang.toFixed(2) + "deg)";
    }
    raf = requestAnimationFrame(frame);
  }

  function start() { if (!REDUCE && raf === null) { t0 = null; raf = requestAnimationFrame(frame); } }
  function stop() { if (raf) { cancelAnimationFrame(raf); raf = null; } }

  var rt = null;
  window.addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(build, 200); }, { passive: true });
  // the page grows as images and fonts load: rebuild when its height really changes
  if (window.ResizeObserver) new ResizeObserver(function () {
    var h = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
    if (root && Math.abs(h - builtH) > 40) { clearTimeout(rt); rt = setTimeout(build, 200); }
  }).observe(document.body);
  document.addEventListener("visibilitychange", function () { document.hidden ? stop() : start(); });

  function init() {
    build();
    if (REDUCE) { for (var i = 0; i < items.length; i++) items[i].img.style.transform = "rotate(" + items[i].base + "deg)"; return; }
    start();
  }
  if (document.readyState !== "loading") init();
  else document.addEventListener("DOMContentLoaded", init);
})();

/* Liana dividers: fills every .liana-sep with 2-3 bare woody vines on their own random
 * paths (smooth curves through random points, not a repeating wave): bark-brown, lit
 * along the upper edge and shaded underneath, swelling and pinching along its length,
 * with broken fibre streaks.
 * Redrawn when the width changes. */
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var STRANDS = [
    { w: 9, base: "#3b3220", lit: "#6e6040", ring: "#261f12" },
    { w: 6, base: "#352d1d", lit: "#5f5437", ring: "#231c10" },
    { w: 4, base: "#2f2819", lit: "#544a31", ring: null }
  ];
  function rr(a, b) { return a + (b - a) * Math.random(); }

  // smooth curve through points (Catmull-Rom converted to cubic Beziers)
  function curve(p) {
    var d = "M" + p[0][0].toFixed(1) + "," + p[0][1].toFixed(1);
    for (var i = 0; i < p.length - 1; i++) {
      var a = p[i - 1] || p[i], b = p[i], c = p[i + 1], e = p[i + 2] || c;
      d += " C" + (b[0] + (c[0] - a[0]) / 6).toFixed(1) + "," + (b[1] + (c[1] - a[1]) / 6).toFixed(1) +
           " " + (c[0] - (e[0] - b[0]) / 6).toFixed(1) + "," + (c[1] - (e[1] - b[1]) / 6).toFixed(1) +
           " " + c[0].toFixed(1) + "," + c[1].toFixed(1);
    }
    return d;
  }
  function el(tag, attrs, parent) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  function draw(box) {
    var W = box.clientWidth, H = box.clientHeight;
    if (!W) return;
    box.innerHTML = "";
    var svg = el("svg", { viewBox: "0 0 " + W + " " + H, preserveAspectRatio: "none" }, box);
    var n = 2 + (Math.random() < 0.6 ? 1 : 0);
    STRANDS.slice(0, n).reverse().forEach(function (st) {      // thin strands behind
      var pts = [], x = -rr(20, 120), y = rr(H * 0.25, H * 0.7);
      while (x < W + 120) {
        pts.push([x, y]);
        x += rr(140, 320);
        y = Math.min(H * 0.82, Math.max(H * 0.18, y + rr(-50, 50)));
      }
      pts.push([x, y]);
      var g = el("g", {}, svg);
      // sample the centre line, then build the vine as a filled shape whose thickness
      // swells and pinches along its length (three noise waves at different scales)
      var guide = el("path", { d: curve(pts), fill: "none" }, g);
      var len = guide.getTotalLength(), c = [];
      var f1 = rr(0, 6.3), f2 = rr(0, 6.3), f3 = rr(0, 6.3);
      for (var u = 0; u <= len; u += 4) {
        var q = guide.getPointAtLength(u), q2 = guide.getPointAtLength(Math.min(len, u + 2));
        var tx = q2.x - q.x, ty = q2.y - q.y, tl = Math.sqrt(tx * tx + ty * ty) || 1;
        var wv = st.w * (1 + 0.28 * Math.sin(u / 41 + f1) + 0.14 * Math.sin(u / 13 + f2) + 0.07 * Math.sin(u / 4.7 + f3));
        c.push({ x: q.x, y: q.y, nx: ty / tl, ny: -tx / tl, w: Math.max(st.w * 0.45, wv) });   // n points up
      }
      guide.remove();
      // closed shape between two offsets of the centre line (k = -0.5 upper edge .. 0.5 lower edge)
      function band(k0, k1) {
        var top = [], bot = [];
        for (var i = 0; i < c.length; i++) {
          var o = c[i];
          top.push((o.x + o.nx * o.w * -k0).toFixed(1) + "," + (o.y + o.ny * o.w * -k0).toFixed(1));
          bot.push((o.x + o.nx * o.w * -k1).toFixed(1) + "," + (o.y + o.ny * o.w * -k1).toFixed(1));
        }
        return "M" + top.join(" L") + " L" + bot.reverse().join(" L") + " Z";
      }
      el("path", { d: band(-0.5, 0.5), fill: st.base }, g);                     // body
      el("path", { d: band(-0.5, -0.18), fill: st.lit, opacity: ".75" }, g);    // lit upper side
      el("path", { d: band(0.22, 0.5), fill: st.ring || "#221c10", opacity: ".6" }, g);  // shaded underside
      // bark fibres: a few thin streaks running along the vine, broken at random lengths
      for (var f = 0; f < 3; f++) {
        var k = rr(-0.3, 0.3), dash = [], tot = 0;
        while (tot < len) { var on = rr(14, 70), off = rr(6, 40); dash.push(on.toFixed(0), off.toFixed(0)); tot += on + off; }
        var line = [];
        for (var i = 0; i < c.length; i++) line.push((c[i].x + c[i].nx * c[i].w * -k).toFixed(1) + "," + (c[i].y + c[i].ny * c[i].w * -k).toFixed(1));
        el("path", { d: "M" + line.join(" L"), fill: "none", stroke: f === 0 ? st.lit : (st.ring || "#221c10"),
                     "stroke-width": (st.w * rr(0.08, 0.16)).toFixed(2), "stroke-dasharray": dash.join(" "),
                     "stroke-linecap": "round", opacity: f === 0 ? ".45" : ".5" }, g);
      }
    });
    box.dataset.w = W;
  }

  function drawAll(force) {
    var boxes = document.querySelectorAll(".liana-sep");
    for (var i = 0; i < boxes.length; i++)
      if (force || +boxes[i].dataset.w !== boxes[i].clientWidth) draw(boxes[i]);
  }
  var t = null;
  window.addEventListener("resize", function () { clearTimeout(t); t = setTimeout(drawAll, 250); }, { passive: true });
  if (document.readyState !== "loading") drawAll(true);
  else document.addEventListener("DOMContentLoaded", function () { drawAll(true); });
})();
