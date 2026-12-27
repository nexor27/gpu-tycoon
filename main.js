/* GPU Tycoon, the page for friends.
   1. small things on the page: which computer, the film, the power button, the start-up race
   2. the circuit board behind everything: WebGL, drawn from scratch, no library */
(() => {
  'use strict';

  const root = document.documentElement;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* ---------- 1. the page ---------- */

  // Which computer is this? Only used to make one of the two buttons the stronger one.
  const platform = ((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '') + ' ' + navigator.userAgent;
  const touchOnly = /Android|iPhone|iPad|iPod|Mobile/i.test(platform) || (/Mac/i.test(platform) && navigator.maxTouchPoints > 1);
  const os = touchOnly ? 'phone' : /Win/i.test(platform) ? 'windows' : /Mac/i.test(platform) ? 'mac' : 'other';
  root.dataset.os = os;

  // The addresses of the two files stand once in index.html. The other buttons borrow them.
  for (const link of $$('[data-same]')) {
    const first = document.getElementById(link.dataset.same);
    if (first) link.href = first.getAttribute('href');
  }

  // The tab of the part of the page that is being read lights up, like in the game.
  const tabs = $$('.bar nav a');
  if ('IntersectionObserver' in window && tabs.length) {
    const seen = new IntersectionObserver((list) => {
      for (const e of list) {
        const tab = tabs.find((a) => a.hash === '#' + e.target.id);
        if (!tab) continue;
        if (e.isIntersecting) tab.setAttribute('aria-current', 'true');
        else tab.removeAttribute('aria-current');
      }
    }, { rootMargin: '-45% 0px -54% 0px' });
    for (const a of tabs) { const s = $(a.hash); if (s) seen.observe(s); }
  }

  // The gameplay film gets a large play button. Without this script the browser's own controls do the work.
  const film = $('#film');
  const play = $('#play');
  if (film && play) {
    play.hidden = false;
    play.addEventListener('click', () => { const p = film.play(); if (p) p.catch(() => {}); film.focus(); });
    film.addEventListener('play', () => { play.hidden = true; });
    film.addEventListener('ended', () => { play.hidden = false; });
  }
  const filmRuns = () => film && !film.paused && !film.ended;

  // The power button of the monitor stops everything that moves on the page.
  const monitor = $('#monitor');
  const hero = $('#hero-film');
  const power = $('#power');
  let on = !calm.matches;
  const setPower = (next) => {
    on = next;
    monitor.classList.toggle('off', !on);
    power.setAttribute('aria-pressed', String(on));
    power.title = on ? 'Turn the monitor and the board off' : 'Turn the monitor and the board on';
    if (on) { const p = hero.play(); if (p) p.catch(() => {}); } else hero.pause();
    if (board) board.wake();
  };
  let board = null;
  if (power) {
    power.hidden = false;
    if (calm.matches) { hero.removeAttribute('autoplay'); hero.pause(); power.setAttribute('aria-pressed', 'false'); power.title = 'Play the film on the monitor'; }
    power.addEventListener('click', () => {
      if (calm.matches) { if (hero.paused) hero.play().catch(() => {}); else hero.pause(); power.setAttribute('aria-pressed', String(!hero.paused)); return; }
      setPower(!on);
    });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([e]) => {
        if (calm.matches) return;
        if (e.isIntersecting && on) hero.play().catch(() => {}); else hero.pause();
      }).observe(monitor);
    }
  }

  // The race: all seven boards are switched on at once, 15 times faster than in life.
  const race = $('#race');
  const go = $('#race-go');
  if (race && go) {
    const rows = $$('li', race).map((el) => ({ el, s: +el.dataset.s, clock: $('.time', el), text: $('.time', el).textContent }));
    const longest = Math.max(...rows.map((r) => r.s));
    const say = $('#race-say');
    let raf = 0;
    go.hidden = false;
    const finish = () => {
      cancelAnimationFrame(raf); raf = 0;
      for (const r of rows) { r.el.className = 'up'; r.el.style.removeProperty('--p'); r.clock.textContent = r.text; }
      go.textContent = 'Again';
    };
    go.addEventListener('click', () => {
      if (raf) { finish(); return; }
      if (calm.matches) { finish(); return; }
      const t0 = performance.now();
      go.textContent = 'Stop';
      say.textContent = '';
      for (const r of rows) r.el.className = 'run';
      const step = (now) => {
        const t = (now - t0) / 1000 * 15;
        for (const r of rows) {
          if (r.el.className === 'up') continue;
          if (t >= r.s) { r.el.className = 'up'; r.el.style.removeProperty('--p'); r.clock.textContent = r.text; continue; }
          r.el.style.setProperty('--p', (t / longest).toFixed(4));
          r.clock.textContent = t < 60 ? Math.floor(t) + ' s' : Math.floor(t / 60) + ' min ' + Math.floor(t % 60) + ' s';
        }
        if (t >= longest) { finish(); say.textContent = 'All seven boards have started.'; return; }
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    });
  }

  /* ---------- 2. the board ---------- */

  const SCROLL = 0.86;      // the board lies a little deeper than the page
  const SPEED = 640;        // how fast a trace is drawn, pixels a second
  const LIFE = 24;          // seconds until a trace that was added later is taken back
  const DIR = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

  const LIGHT = `
    uniform vec4 uLamp[4];   // x, y, one over the reach, unused
    uniform vec3 uTint[4];
    uniform vec4 uQuiet[4];  // places with text: x0, y0, x1, y1
    uniform vec2 uView;
    uniform float uDpr;
    vec2 here() { return vec2(gl_FragCoord.x, uView.y * uDpr - gl_FragCoord.y) / uDpr; }
    float quiet(vec2 p) {
      float k = 1.0;
      for (int i = 0; i < 4; i++) {
        vec2 c = (uQuiet[i].xy + uQuiet[i].zw) * 0.5, h = (uQuiet[i].zw - uQuiet[i].xy) * 0.5;
        float d = length(max(abs(p - c) - h, 0.0));
        if (h.x > 0.0) k *= mix(0.14, 1.0, smoothstep(0.0, 130.0, d));
      }
      return k;
    }
  `;

  const PROJECT = `
    uniform vec2 uView; uniform vec2 uTilt; uniform float uScroll;
    vec4 project(vec2 p, float z) {
      vec2 s = vec2(p.x, p.y - uScroll), c = uView * 0.5;
      s = c + (s - c) * (900.0 / (900.0 - z)) + uTilt * z;
      return vec4((s / uView * 2.0 - 1.0) * vec2(1.0, -1.0), 0.0, 1.0);
    }
  `;

  const FLAT_V = `attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }`;
  const FLAT_F = `precision highp float; ${LIGHT}
    float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
    void main() {
      vec2 p = here();
      vec3 c = vec3(0.027, 0.029, 0.031);
      for (int i = 0; i < 4; i++) {
        float d = length(p - uLamp[i].xy) * uLamp[i].z;
        c += uTint[i] * vec3(0.046, 0.054, 0.052) * (exp(-d * d * 2.4) + 0.5 * exp(-d * 2.0));
      }
      c *= mix(0.55, 1.0, quiet(p));
      c += (noise(gl_FragCoord.xy) - 0.5) / 160.0;
      gl_FragColor = vec4(c, 1.0);
    }`;

  const LINE_V = `
    attribute vec4 a0; // middle of the line and the way to its edge
    attribute vec4 a1; // side, way from the start, start time, phase
    attribute vec3 a2; // how lively, warm or cold, half width
    ${PROJECT}
    uniform float uZ; uniform float uWide;
    varying vec4 v1; varying vec3 v2; varying vec2 vN;
    void main() {
      float reach = a2.z + uWide;
      v1 = vec4(a1.x * reach, a1.yzw); v2 = a2; vN = normalize(a0.zw);
      gl_Position = project(a0.xy + a0.zw * a1.x * reach, uZ);
    }`;
  const LINE_F = `precision highp float; ${LIGHT}
    uniform float uT; uniform float uBorn; uniform float uLife; uniform float uDim; uniform float uPulse; uniform float uSoft;
    varying vec4 v1; varying vec3 v2; varying vec2 vN;
    void main() {
      float age = uT - uBorn - v1.z;
      float grown = age * ${SPEED}.0 - v1.y;
      if (grown < 0.0) discard;
      float gone = (age - uLife) * ${SPEED}.0 - v1.y;
      if (gone > 0.0) discard;
      float x = abs(v1.x), hw = v2.z;
      float core = 1.0 - smoothstep(hw - uSoft, hw + uSoft, x);
      vec2 p = here();
      vec2 n = vN * sign(v1.x);
      float edge = smoothstep(0.15, 0.9, x / hw);
      vec3 light = vec3(0.13, 0.135, 0.15);
      for (int i = 0; i < 4; i++) {
        vec2 to = uLamp[i].xy - p;
        float l = length(to), d = l * uLamp[i].z;
        float bevel = dot(n, to / max(l, 1.0));
        light += uTint[i] * exp(-d * d * 1.25) * (0.40 + edge * bevel * 0.62);
      }
      vec3 c = vec3(0.50, 0.36, 0.25) * light * uDim;
      float q = quiet(p);
      // light that runs along the trace
      float run = mod(uT * (150.0 + 90.0 * fract(v1.w * 7.13)) + v1.w * 1700.0 - v1.y, 1700.0);
      float pulse = exp(-run / 60.0) * smoothstep(0.0, 5.0, run) * v2.x * uPulse;
      float head = exp(-grown / 45.0) * 0.8 + (uLife < 1000.0 ? exp(gone / 45.0) * 0.5 : 0.0);
      vec3 warm = vec3(1.0, 0.56, 0.22), cold = vec3(0.50, 0.72, 1.0);
      vec3 tint = mix(cold, warm, v2.y);
      float shine = (pulse + head) * uDim * mix(0.22, 1.0, q);
      float halo = exp(-x * x / (hw * hw * 5.0));
      vec3 glow = tint * shine * (halo * 0.34 + core * 0.75);
      gl_FragColor = vec4(c * core * q + glow, core * mix(0.7, 1.0, q));
    }`;

  const SOLID_V = `
    attribute vec4 b0; // x, y, z, time
    attribute vec4 b1; // place inside the shape, half size
    attribute vec4 b2; // corner, hole, u, v
    attribute vec4 b3; // color, kind
    ${PROJECT}
    varying vec4 w1; varying vec4 w2; varying vec4 w3; varying float vAt;
    void main() { w1 = b1; w2 = b2; w3 = b3; vAt = b0.w; gl_Position = project(b0.xy, b0.z); }`;
  // kinds: 0 shape, 1 side of a box, 2 shadow, 3 printed text
  const SOLID_F = `precision highp float; ${LIGHT}
    uniform float uT; uniform float uBorn; uniform float uSoft; uniform sampler2D uInk;
    varying vec4 w1; varying vec4 w2; varying vec4 w3; varying float vAt;
    void main() {
      float a = smoothstep(0.0, 0.3, uT - uBorn - vAt);
      if (a <= 0.0) discard;
      vec2 p = here(), k = abs(w1.xy) - w1.zw + w2.x;
      float sd = length(max(k, 0.0)) + min(max(k.x, k.y), 0.0) - w2.x;
      vec3 light = vec3(0.10, 0.105, 0.115), rim = vec3(0.0);
      vec2 out2 = normalize(w1.xy / max(w1.zw, vec2(1.0)) + 0.0001);
      for (int i = 0; i < 4; i++) {
        vec2 to = uLamp[i].xy - p;
        float l = length(to), d = l * uLamp[i].z, f = exp(-d * d * 1.25);
        light += uTint[i] * f * 0.62;
        rim += uTint[i] * f * max(dot(out2, to / max(l, 1.0)), 0.0);
      }
      vec3 c = w3.rgb * light;
      if (w3.a < 0.5) {
        a *= 1.0 - smoothstep(-uSoft, uSoft, sd);
        if (w2.y > 0.0) a *= smoothstep(-uSoft, uSoft, length(w1.xy) - w2.y);
        float line = smoothstep(-1.9, -0.7, sd);
        c += (rim * 0.30 + 0.035) * line * (0.35 + w3.rgb);
      } else if (w3.a < 1.5) {
        c *= 0.6;
      } else if (w3.a < 2.5) {
        a *= (1.0 - smoothstep(-14.0, 0.0, sd)) * 0.55; c = vec3(0.0);
      } else {
        a *= texture2D(uInk, w2.zw).a; c = w3.rgb * (light * 1.1 + 0.03);
      }
      float q = quiet(p);
      a *= mix(0.12, 1.0, q);
      gl_FragColor = vec4(c * a, a);
    }`;

  class Board {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: false });
      if (!gl) throw new Error('no webgl');
      this.gl = gl;
      const high = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
      if (!high || !high.precision) throw new Error('no precision');
      this.flat = this.program(FLAT_V, FLAT_F);
      this.line = this.program(LINE_V, LINE_F);
      this.solid = this.program(SOLID_V, SOLID_F);
      this.quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      // one list of corners for all the quads
      const idx = new Uint16Array(16380 * 6);
      const n = idx.length / 6;
      for (let i = 0; i < n; i++) { const v = i * 4; idx.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i * 6); }
      this.most = n;
      this.index = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.index);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      this.ink();
      this.chunks = [];
      this.level = 0;
      this.t = 0;
      this.glow = 0;
      this.tilt = [0, 0]; this.aim = [0, 0];
      this.mouse = [0, 0, 0];
      this.scroll = window.scrollY;
      this.last = 0; this.busy = 0; this.dirty = true;
      this.slow = { n: 0, sum: 0, prev: 0 };
      this.nextOwn = 6;
      this.measure();
      this.build();
    }

    program(v, f) {
      const gl = this.gl, p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link');
      const u = {}, a = {};
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
        const name = gl.getActiveUniform(p, i).name; u[name.replace('[0]', '')] = gl.getUniformLocation(p, name);
      }
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i++) {
        const name = gl.getActiveAttrib(p, i).name; a[name] = gl.getAttribLocation(p, name);
      }
      return { p, u, a };
    }

    // The words printed on the board, drawn once into a small picture.
    ink() {
      const gl = this.gl, c = document.createElement('canvas');
      c.width = 512; c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.textBaseline = 'middle';
      this.words = {};
      let x = 2, y = 2;
      const put = (key, size, weight) => {
        g.font = `${weight} ${size}px Inter, Helvetica, Arial, sans-serif`;
        const w = Math.ceil(g.measureText(key).width) + 4, h = size + 6;
        if (x + w > 510) { x = 2; y += h; }
        g.fillText(key, x + 2, y + h / 2);
        this.words[key] = { u0: x / 512, v0: y / 256, u1: (x + w) / 512, v1: (y + h) / 256, w: w / 2, h: h / 2 };
        x += w + 2;
      };
      for (const k of ['U1', 'U2', 'U3', 'U4', 'U7', 'U12', 'R4', 'R18', 'R71', 'C2', 'C9', 'C27', 'C40', 'L1', 'L3', 'Q5', 'Y1', 'J2']) put(k, 18, 500);
      x = 2; y += 28;
      for (const k of ['GT-071', 'VRM', 'CORE', 'MEM', 'PWR', 'I/O', 'CLK', 'BIOS']) put(k, 26, 600);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    // Where on the page stand the monitor, the lamps and the texts?
    measure() {
      const at = (el) => { const r = el.getBoundingClientRect(); return { x0: r.left, y0: r.top + scrollY, x1: r.right, y1: r.bottom + scrollY }; };
      this.w = root.clientWidth; this.h = Math.max(1, this.canvas.clientHeight);
      this.page = root.scrollHeight;
      this.screen = at(monitor); this.screen.y1 = at($('.chin', monitor)).y1;
      this.lamps = $$('[data-lamp]').map((el) => ({ ...at(el), tint: el.dataset.lamp.split(' ').map(Number), power: el === monitor }));
      this.quiet = $$('[data-quiet]').map(at);
      this.resize();
    }

    resize() {
      const best = Math.min(window.devicePixelRatio || 1, 1.5);
      this.dpr = Math.max(0.6, best * [1, 0.78, 0.6][Math.min(this.level, 2)]);
      const w = Math.round(this.w * this.dpr), h = Math.round(this.h * this.dpr);
      if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
      this.dirty = true;
    }

    /* ----- making the board ----- */

    build() {
      const gl = this.gl;
      for (const c of this.chunks) for (const b of [c.deep, c.top, c.parts]) if (b) gl.deleteBuffer(b.buf);
      let seed = 7107;
      this.rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      this.small = this.w < 700;
      this.G = this.small ? 13 : 12;
      this.left = -132; // the board is wider than the window, for the depth
      this.cols = Math.ceil((this.w + 264) / this.G);
      this.tall = (this.page - this.h) * SCROLL + this.h + 120;
      this.rows = Math.ceil((this.tall + 120) / this.G);
      this.top = -120;
      this.made = { w: this.w, page: this.page };
      const size = 720;
      this.chunks = [];
      for (let y = 0; y < this.tall; y += size) this.chunks.push({ y0: y, y1: Math.min(y + size, this.tall), born: -1, lo: y, hi: y + size, D: [], L: [], S: [] });

      // the layer below: a few wide, dim traces
      this.occ = new Uint8Array(this.cols * this.rows);
      for (const c of this.chunks) {
        const runs = Math.round(this.w * size / 95000);
        for (let i = 0; i < runs; i++) this.free(c, c.D, { deep: true });
      }
      // the upper layer
      this.occ = new Uint8Array(this.cols * this.rows);
      const s = this.screen, G = this.G;
      this.block(s.x0 + 2.5 * G, s.y0 + 2.5 * G, s.x1 - 2.5 * G, s.y1 - 2.5 * G);
      this.monitorPorts(this.chunks[0]);
      for (const c of this.chunks) {
        const chips = this.small ? 1 : Math.max(2, Math.round(this.w * size / 420000));
        for (let i = 0; i < chips; i++) this.chip(c);
      }
      for (const c of this.chunks) {
        for (const later of c.after || []) later();
        const runs = Math.round(this.w * size / (this.small ? 30000 : 26000));
        for (let i = 0; i < runs; i++) this.free(c, c.L, {});
      }
      for (const c of this.chunks) {
        c.deep = this.upload(c.D, 11); c.top = this.upload(c.L, 11); c.parts = this.upload(c.S, 16);
        c.D = c.L = c.S = c.after = null;
      }
      this.own = [];
      this.extra = { L: [], S: [] };
      this.dirty = true;
    }

    upload(data, stride) {
      const gl = this.gl, buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      return { buf, n: Math.min(data.length / stride / 4, this.most) };
    }

    cx(px) { return Math.round((px - this.left) / this.G); }
    cy(py) { return Math.round((py - this.top) / this.G); }
    px(c) { return this.left + c * this.G; }
    py(r) { return this.top + r * this.G; }
    isFree(c, r) { return c >= 0 && r >= 0 && c < this.cols && r < this.rows && !this.occ[r * this.cols + c]; }
    block(x0, y0, x1, y1) {
      for (let r = this.cy(y0); r <= this.cy(y1); r++) for (let c = this.cx(x0); c <= this.cx(x1); c++) if (c >= 0 && r >= 0 && c < this.cols && r < this.rows) this.occ[r * this.cols + c] = 1;
    }

    // Goes from cell to cell and stops in front of anything that is already there.
    walk(c, r, plan) {
      const pts = [[c, r]], cells = [];
      const take = (x, y) => { this.occ[y * this.cols + x] = 1; cells.push(y * this.cols + x); };
      if (!this.isFree(c, r)) return null;
      take(c, r);
      let steps = 0;
      for (const [dir, n] of plan) {
        const [dx, dy] = DIR[dir & 7];
        let moved = 0;
        for (let i = 0; i < n; i++) {
          const x = c + dx, y = r + dy;
          if (!this.isFree(x, y)) break;
          if (dx && dy && !this.isFree(c + dx, r) && !this.isFree(c, r + dy)) break;
          c = x; r = y; take(c, r); moved++; steps++;
        }
        if (moved) pts.push([c, r]);
        if (moved < n) break;
      }
      if (steps < 3) { for (const i of cells) this.occ[i] = 0; return null; }
      return { pts, cells, steps };
    }

    // A bundle of n neighbours turns together, so that its traces stay parallel.
    plans(dir, n, far) {
      const R = this.rnd, all = Array.from({ length: n }, () => []);
      let legs = 1 + Math.floor(R() * 3);
      const straight = () => 3 + Math.floor(R() * R() * far);
      let s = straight();
      for (const p of all) p.push([dir, s]);
      while (legs--) {
        const t = R() < 0.5 ? 1 : -1, slope = 2 + Math.floor(R() * 12), whole = R() < 0.4;
        s = straight();
        all.forEach((p, i) => {
          p.push([dir + t + 8, slope + (whole ? (t > 0 ? n - 1 - i : i) : 0)]);
          p.push([dir + (whole ? 2 * t : 0) + 8, s]);
        });
        if (whole) dir = (dir + 2 * t + 8) & 7;
      }
      return all;
    }

    // starts: cells in the order of the direction dir + 2
    bundle(chunk, list, starts, dir, o) {
      const R = this.rnd, plans = this.plans(dir, starts.length, o.far || (this.small ? 46 : 70));
      const warm = R() < 0.62 ? 1 : 0;
      const made = [];
      starts.forEach(([c, r], i) => {
        const w = this.walk(c, r, plans[i]);
        if (!w) return;
        const delay = (o.delay || 0) + i * 0.035;
        const live = o.deep ? 0 : R() < (o.live || 0.2) ? 0.55 + R() * 0.45 : 0;
        const len = this.trace(chunk, list, w.pts, delay, R(), live, warm, o.deep ? 1.7 : o.wide ? 1.7 : 0.95);
        made.push({ ...w, len, delay });
        if (o.deep) return;
        const end = w.pts[w.pts.length - 1];
        this.via(o.solids || chunk.S, end, delay + len / SPEED);
        if (!o.pinned) this.via(o.solids || chunk.S, w.pts[0], delay);
      });
      return made;
    }

    trace(chunk, out, cells, delay, phase, live, warm, hw) {
      const p = cells.map(([c, r]) => [this.px(c), this.py(r)]);
      let d = 0, prev = null;
      const N = p.length;
      for (let i = 0; i < N; i++) {
        const a = p[Math.max(i - 1, 0)], b = p[i], c = p[Math.min(i + 1, N - 1)];
        const n1 = i ? this.normal(a, b) : this.normal(b, c), n2 = i < N - 1 ? this.normal(b, c) : n1;
        let mx = n1[0] + n2[0], my = n1[1] + n2[1];
        const k = 2 / (mx * mx + my * my); mx *= k; my *= k;
        if (i) d += Math.hypot(b[0] - a[0], b[1] - a[1]);
        const row = (side) => [b[0], b[1], mx, my, side, d, delay, phase, live, warm, hw];
        const now = [row(-1), row(1)];
        if (prev) out.push(...prev[0], ...prev[1], ...now[0], ...now[1]);
        prev = now;
        if (chunk) { chunk.lo = Math.min(chunk.lo, b[1]); chunk.hi = Math.max(chunk.hi, b[1]); }
      }
      return d;
    }
    normal(a, b) { const x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y) || 1; return [-y / l, x / l]; }

    face(out, x, y, hx, hy, z, o) {
      const { at = 0, r = 0, hole = 0, col = [1, 1, 1], kind = 0, uv } = o;
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const u = uv ? (sx < 0 ? uv.u0 : uv.u1) : 0, v = uv ? (sy < 0 ? uv.v0 : uv.v1) : 0;
        out.push(x + sx * hx, y + sy * hy, z, at, sx * hx, sy * hy, hx, hy, r, hole, u, v, col[0], col[1], col[2], kind);
      }
    }
    box(out, x, y, hx, hy, z, o) {
      const at = o.at || 0, side = o.side || o.col;
      const wall = (x0, y0, x1, y1) => {
        for (const [px, py, pz] of [[x0, y0, 0], [x1, y1, 0], [x0, y0, z], [x1, y1, z]]) out.push(px, py, pz, at, 0, 0, 9, 9, 0, 0, 0, 0, side[0], side[1], side[2], 1);
      };
      if (o.shadow) this.face(out, x + 3, y + 5, hx + 12, hy + 12, 0, { at, r: 14, kind: 2 });
      const e = o.r ? o.r * 0.3 : 0;
      wall(x - hx + e, y - hy, x + hx - e, y - hy); wall(x - hx + e, y + hy, x + hx - e, y + hy);
      wall(x - hx, y - hy + e, x - hx, y + hy - e); wall(x + hx, y - hy + e, x + hx, y + hy - e);
      this.face(out, x, y, hx, hy, z, o);
    }
    word(out, key, x, y, z, at, col, scale = 1) {
      const w = this.words[key];
      this.face(out, x, y, w.w / 2 * scale, w.h / 2 * scale, z, { at, uv: w, col, kind: 3 });
    }
    via(out, [c, r], at) { this.face(out, this.px(c), this.py(r), 4, 4, 0, { at, r: 4, hole: 1.7, col: [0.52, 0.42, 0.26] }); }

    monitorPorts(chunk) {
      const s = this.screen, R = this.rnd;
      const c0 = this.cx(s.x0) + 1, c1 = this.cx(s.x1) - 1, r0 = this.cy(s.y0), r1 = this.cy(s.y1) - 1;
      const go = (starts, dir, delay) => this.bundle(chunk, chunk.L, starts, dir, { pinned: true, delay, live: 0.5, far: 90 });
      if (s.x0 > 60) for (let r = r1 - 3; r > r0 + 8; r -= 9 + Math.floor(R() * 4)) go(Array.from({ length: 5 }, (_, i) => [c0, r - i]), 4, 0.55 + R() * 0.3);
      for (let c = c1 - 3; c > c0 + 8; c -= 10 + Math.floor(R() * 7)) go(Array.from({ length: 6 }, (_, i) => [c - i, r1]), 2, 0.6 + R() * 0.4);
      for (let c = c0 + 5; c < c1 - 8; c += 12 + Math.floor(R() * 9)) go(Array.from({ length: 5 }, (_, i) => [c + i, r0 + 1]), 6, 0.6 + R() * 0.4);
    }

    chip(chunk) {
      const R = this.rnd, G = this.G;
      const kinds = this.small ? [[8, 8], [10, 7]] : [[8, 8], [11, 11], [15, 10], [18, 18], [9, 14]];
      for (let tries = 0; tries < 26; tries++) {
        const [nw, nh] = kinds[Math.floor(R() * kinds.length)];
        // rather near the edges than in the middle, where the texts are
        let u = R(); u = 0.5 + Math.sign(u - 0.5) * Math.pow(Math.abs(u - 0.5) * 2, 0.55) / 2;
        const c = Math.floor(8 + u * (this.cols - nw - 16)), r = this.cy(chunk.y0 + 40 + R() * (chunk.y1 - chunk.y0 - 80 - nh * G));
        let ok = true;
        for (let y = r - 4; y <= r + nh + 4 && ok; y++) for (let x = c - 4; x <= c + nw + 4; x++) if (!this.isFree(x, y)) { ok = false; break; }
        const X0 = this.px(c), Y0 = this.py(r), X1 = this.px(c + nw), Y1 = this.py(r + nh);
        if (ok && chunk.y0 === 0) for (const q of [...this.quiet, this.screen]) if (X1 > q.x0 - 30 && X0 < q.x1 + 30 && Y1 > q.y0 - 30 && Y0 < q.y1 + 30) ok = false;
        if (!ok) continue;
        this.block(X0, Y0, X1, Y1);
        const S = chunk.S, at = 0.05 + R() * 0.35, x = (X0 + X1) / 2, y = (Y0 + Y1) / 2, hx = (X1 - X0) / 2, hy = (Y1 - Y0) / 2;
        const big = nw > 13 && nh > 13, names = ['CORE', 'MEM', 'PWR', 'I/O', 'CLK', 'BIOS', 'VRM'];
        const metal = [0.62, 0.63, 0.66], late = [];
        // legs, and traces that start under them
        const side = (cells, dir, vertical) => {
          for (const [cc, rr] of cells) this.face(S, this.px(cc) - DIR[dir][0] * 5, this.py(rr) - DIR[dir][1] * 5, vertical ? 1.9 : 7, vertical ? 7 : 1.9, 1, { at: at + 0.1, r: 0.8, col: metal });
          for (let i = 0; i < cells.length;) {
            const n = 3 + Math.floor(R() * 5), part = cells.slice(i, i + n); i += n + (R() < 0.35 ? 1 : 0);
            if (part.length > 1) late.push(() => this.bundle(chunk, chunk.L, part, dir, { pinned: true, delay: at + 0.35 + R() * 0.3, live: 0.24 }));
          }
        };
        const line = (n, f) => Array.from({ length: n - 1 }, (_, i) => f(i + 1));
        side(line(nh, (i) => [c + nw + 1, r + i]), 0, false);
        side(line(nw, (i) => [c + nw - i, r + nh + 1]), 2, true);
        side(line(nh, (i) => [c - 1, r + nh - i]), 4, false);
        side(line(nw, (i) => [c + i, r - 1]), 6, true);
        (chunk.after = chunk.after || []).push(...late);
        const dark = [0.12, 0.125, 0.135];
        this.box(S, x, y, hx, hy, big ? 13 : 10, { at, r: 3, col: dark, side: [0.09, 0.09, 0.1], shadow: true });
        if (big) this.box(S, x, y, hx - 26, hy - 26, 20, { at: at + 0.1, r: 10, col: [0.50, 0.51, 0.54], side: [0.3, 0.3, 0.32] });
        const top = big ? 20 : 10;
        this.word(S, big ? 'GT-071' : names[Math.floor(R() * names.length)], x, y, top, at + 0.15, big ? [0.12, 0.12, 0.13] : [0.75, 0.76, 0.79], big ? 1.5 : 1);
        this.face(S, X0 + 10, Y0 + 10, 2.4, 2.4, big ? 13 : 10, { at, r: 2.4, col: [0.35, 0.36, 0.38] });
        this.around(chunk, c, r, nw, nh, at);
        return;
      }
    }

    // small parts next to a chip: capacitors and resistors
    around(chunk, c, r, nw, nh, at) {
      const R = this.rnd, S = chunk.S, G = this.G;
      let n = this.small ? 3 : 7;
      for (let t = 0; t < 40 && n; t++) {
        const flat = R() < 0.5, x = c + Math.floor(R() * (nw + 16)) - 8, y = r + Math.floor(R() * (nh + 16)) - 8;
        let ok = true;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (!this.isFree(x + i, y + j)) ok = false;
        if (!ok) continue;
        n--;
        const X = this.px(x), Y = this.py(y), black = R() < 0.45, h = black ? 3 : 6;
        this.block(X - (flat ? G : 0), Y - (flat ? 0 : G), X + (flat ? G : 0), Y + (flat ? 0 : G));
        const a = at + 0.2 + R() * 0.3, tin = [0.72, 0.73, 0.75], body = black ? [0.09, 0.09, 0.1] : [0.52, 0.38, 0.24];
        this.box(S, X, Y, flat ? 11 : 5.5, flat ? 5.5 : 11, h, { at: a, r: 1, col: tin });
        this.box(S, X, Y, flat ? 6.5 : 5.6, flat ? 5.6 : 6.5, h + 0.5, { at: a, r: 0.5, col: body });
        if (flat && this.isFree(x, y - 1)) this.word(S, (black ? ['R4', 'R18', 'R71'] : ['C2', 'C9', 'C27', 'C40'])[Math.floor(R() * 3)], X, Y - 13, 0, a, [0.55, 0.56, 0.58], 0.9);
      }
    }

    // a bundle somewhere on the free board
    free(chunk, list, o) {
      const R = this.rnd;
      for (let t = 0; t < 8; t++) {
        const c = Math.floor(R() * this.cols), r = this.cy(chunk.y0 + R() * (chunk.y1 - chunk.y0));
        if (!this.isFree(c, r)) continue;
        const dir = Math.floor(R() * 4) * 2, n = o.deep ? 2 + Math.floor(R() * 4) : 2 + Math.floor(R() * R() * 9), [px, py] = DIR[(dir + 2) & 7];
        const starts = [];
        for (let i = 0; i < n; i++) if (this.isFree(c + px * i, r + py * i)) starts.push([c + px * i, r + py * i]); else break;
        this.bundle(chunk, list, starts, dir, { ...o, delay: 0.2 + R() * 1.5, wide: R() < 0.12 });
        return;
      }
    }

    /* ----- traces that are added while one looks ----- */

    // rays: from one point in all directions (a click); otherwise a bundle in one direction
    add(x, y, rays) {
      let c = this.cx(x), r = this.cy(y), best = null;
      for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) if (this.isFree(c + i, r + j) && (!best || i * i + j * j < best[2])) best = [c + i, r + j, i * i + j * j];
      if (!best || this.own.length > 14) return false;
      [c, r] = best;
      const it = { born: this.t, L: [], S: [], cells: [] };
      const o = { delay: this.t, live: 1, far: 34, solids: it.S, pinned: rays };
      let made = [];
      if (rays) {
        this.occ[r * this.cols + c] = 1; it.cells.push(r * this.cols + c);
        this.face(it.S, this.px(c), this.py(r), 8, 8, 0, { at: this.t, r: 8, hole: 3.4, col: [0.95, 0.72, 0.38] });
        for (let d = 0; d < 8; d++) {
          const s = [c + DIR[d][0], r + DIR[d][1]];
          if (this.isFree(...s)) made = made.concat(this.bundle(null, it.L, [s], d, o));
        }
      } else {
        const d = Math.floor(this.rnd() * 4) * 2, [px, py] = DIR[(d + 2) & 7], starts = [];
        for (let i = 0; i < 4; i++) if (this.isFree(c + px * i, r + py * i)) starts.push([c + px * i, r + py * i]); else break;
        made = this.bundle(null, it.L, starts, d, o);
      }
      if (!made.length) { for (const i of it.cells) this.occ[i] = 0; return false; }
      for (const m of made) it.cells.push(...m.cells);
      it.end = this.t + LIFE + Math.max(...made.map((m) => m.len)) / SPEED;
      this.own.push(it);
      this.remake();
      return true;
    }
    remake() {
      for (const b of [this.extra.top, this.extra.parts]) if (b) this.gl.deleteBuffer(b.buf);
      const L = [], S = [];
      for (const it of this.own) { for (const v of it.L) L.push(v); for (const v of it.S) S.push(v); }
      this.extra = { top: this.upload(L, 11), parts: this.upload(S, 16) };
    }

    /* ----- drawing ----- */

    lights(still) {
      const w = this.w, h = this.h, sy = this.scroll, pos = new Float32Array(16), tint = new Float32Array(12);
      const near = this.lamps.map((l) => {
        const x = (l.x0 + l.x1) / 2, y = (l.y0 + l.y1) / 2 - sy, size = Math.max(l.x1 - l.x0, 260);
        const away = Math.max(0, -(l.y1 - sy), l.y0 - sy - h);
        return { x, y, size, tint: l.tint, k: Math.max(0, 1 - away / 420) * (l.power ? this.glow : 1) };
      }).sort((a, b) => b.k - a.k);
      const breath = still ? 1 : 1 + 0.045 * Math.sin(this.t * 0.9) + 0.03 * Math.sin(this.t * 2.3);
      for (let i = 0; i < 2; i++) {
        const l = near[i]; if (!l) continue;
        pos.set([l.x, l.y, 1 / (l.size * 0.62 + 170), 0], i * 4);
        tint.set(l.tint.map((v) => v * l.k * breath), i * 3);
      }
      const t = still ? 8 : this.t * 0.07, awake = 0.35 + 0.65 * this.glow;
      pos.set([w * (0.5 + 0.55 * Math.sin(t)), h * (0.35 + 0.4 * Math.cos(t * 1.37)), 1 / Math.max(420, w * 0.34), 0], 8);
      tint.set([0.62 * awake, 0.76 * awake, 0.98 * awake], 6);
      pos.set([this.mouse[0], this.mouse[1], 1 / 210, 0], 12);
      const m = this.mouse[2] * awake; tint.set([0.75 * m, 0.70 * m, 0.62 * m], 9);
      const q = new Float32Array(16); let n = 0;
      for (const r of this.quiet) if (n < 4 && r.y1 - sy > -90 && r.y0 - sy < h + 90) q.set([r.x0, r.y0 - sy, r.x1, r.y1 - sy], 4 * n++);
      for (; n < 4; n++) q.set([0, 0, 0, 0], 4 * n);
      return { pos, tint, q };
    }

    draw(still) {
      const gl = this.gl, L = this.lights(still), y = this.scroll * SCROLL;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.index);
      const use = (P) => {
        gl.useProgram(P.p);
        const u = P.u;
        gl.uniform2f(u.uView, this.w, this.h); gl.uniform1f(u.uDpr, this.canvas.height / this.h);
        gl.uniform4fv(u.uLamp, L.pos); gl.uniform3fv(u.uTint, L.tint); gl.uniform4fv(u.uQuiet, L.q);
        if (u.uTilt) { gl.uniform2f(u.uTilt, this.tilt[0], this.tilt[1]); gl.uniform1f(u.uScroll, y); gl.uniform1f(u.uT, still ? 1e4 : this.t); gl.uniform1f(u.uSoft, 0.75 / this.dpr); }
        return u;
      };
      const attribs = (P, buf, sizes) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        const stride = sizes.reduce((s, [, n]) => s + n, 0) * 4; let at = 0;
        for (const [name, n] of sizes) { const loc = P.a[name]; if (loc >= 0) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride, at); } at += n * 4; }
      };
      const quads = (b) => gl.drawElements(gl.TRIANGLES, b.n * 6, gl.UNSIGNED_SHORT, 0);
      for (let i = 0; i < 4; i++) gl.disableVertexAttribArray(i);
      gl.disable(gl.BLEND);
      use(this.flat); attribs(this.flat, this.quad, [['a', 2]]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const seen = this.chunks.filter((c) => c.hi > y - 160 && c.lo < y + this.h + 160);
      for (const c of seen) if (c.born < 0 && c.y1 > y + 40 && c.y0 < y + this.h - 60) c.born = still ? 0 : this.t;
      const shown = seen.filter((c) => c.born >= 0);
      const line = [['a0', 4], ['a1', 4], ['a2', 3]], part = [['b0', 4], ['b1', 4], ['b2', 4], ['b3', 4]];
      let u = use(this.line);
      gl.uniform1f(u.uLife, 1e9);
      gl.uniform1f(u.uZ, -64); gl.uniform1f(u.uDim, 0.34); gl.uniform1f(u.uPulse, 0); gl.uniform1f(u.uWide, 1);
      for (const c of shown) if (c.deep.n) { gl.uniform1f(u.uBorn, c.born); attribs(this.line, c.deep.buf, line); quads(c.deep); }
      gl.uniform1f(u.uZ, 0); gl.uniform1f(u.uDim, 1); gl.uniform1f(u.uPulse, still ? 0 : this.glow); gl.uniform1f(u.uWide, this.level > 1 ? 1 : 5);
      for (const c of shown) if (c.top.n) { gl.uniform1f(u.uBorn, c.born); attribs(this.line, c.top.buf, line); quads(c.top); }
      const extra = !still && this.extra.top && this.own.length;
      if (extra) { gl.uniform1f(u.uBorn, 0); gl.uniform1f(u.uLife, LIFE); attribs(this.line, this.extra.top.buf, line); quads(this.extra.top); }
      for (let i = 0; i < 4; i++) gl.disableVertexAttribArray(i);
      u = use(this.solid);
      for (const c of shown) if (c.parts.n) { gl.uniform1f(u.uBorn, c.born); attribs(this.solid, c.parts.buf, part); quads(c.parts); }
      if (extra && this.extra.parts.n) { gl.uniform1f(u.uBorn, 0); attribs(this.solid, this.extra.parts.buf, part); quads(this.extra.parts); }
    }

    /* ----- time ----- */

    wake() { this.dirty = true; if (!this.raf && !document.hidden) { this.last = 0; this.slow.prev = 0; this.raf = requestAnimationFrame((t) => this.frame(t)); } }
    sleep() { cancelAnimationFrame(this.raf); this.raf = 0; }

    frame(now) {
      this.raf = 0;
      if (document.hidden) return;
      const still = calm.matches || this.level > 2;
      const paused = (filmRuns() && now > this.busy) || !!document.fullscreenElement;
      const settled = !on && this.glow < 0.004 && now > this.busy;
      if ((still || paused || settled) && !this.dirty) return; // sleeps until something wakes it
      this.raf = requestAnimationFrame((t) => this.frame(t));

      // Too slow for this computer? Then a coarser picture, and in the end a still one.
      const s = this.slow;
      if (s.prev && !still) {
        const gap = now - s.prev;
        if (gap < 200) { s.n++; s.sum += gap; }
        if (s.n >= 70) { if (s.sum / s.n > 25 && this.t > 2) { this.level++; this.resize(); } s.n = s.sum = 0; }
      }
      s.prev = now;

      // 30 pictures a second, up to 60 while one scrolls or moves the mouse
      if (now - this.last < (now < this.busy ? 15 : 32)) return;
      const dt = this.last ? Math.min((now - this.last) / 1000, 0.1) : 0.016;
      this.last = now;
      this.dirty = false;
      this.scroll = window.scrollY;
      if (still) { this.glow = 1; this.draw(true); return; }
      if (!paused) this.t += dt;
      const k = 1 - Math.exp(-dt * 5);
      this.glow += ((on && this.t > 0.45 ? 1 : 0) - this.glow) * (1 - Math.exp(-dt * 3.2));
      this.tilt[0] += (this.aim[0] - this.tilt[0]) * k; this.tilt[1] += (this.aim[1] - this.tilt[1]) * k;
      if (this.own.length && this.own[0].end < this.t) {
        this.own = this.own.filter((it) => { if (it.end >= this.t) return true; for (const i of it.cells) this.occ[i] = 0; return false; });
        this.remake();
      }
      // now and then the board lays a new trace by itself
      if (on && this.t > this.nextOwn) {
        this.nextOwn = this.t + (this.small ? 5 : 2.6) + Math.random() * 3;
        this.add(Math.random() * this.w, this.scroll * SCROLL + Math.random() * this.h, false);
      }
      this.draw(false);
    }
  }

  const canvas = $('#board');
  const start = () => {
    if (!canvas || !monitor) return;
    try { board = new Board(canvas); } catch (e) { root.classList.add('no-gl'); board = null; return; }
    root.classList.add('gl');
    const touch = (ms) => { board.busy = performance.now() + ms; board.wake(); };
    addEventListener('scroll', () => touch(250), { passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) board.sleep(); else board.wake(); });
    document.addEventListener('fullscreenchange', () => board.wake());
    if (film) for (const n of ['pause', 'ended']) film.addEventListener(n, () => board && board.wake());
    calm.addEventListener('change', () => { if (calm.matches && !hero.paused) hero.pause(); board.wake(); });
    if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
      addEventListener('pointermove', (e) => {
        if (calm.matches) return;
        board.aim = [(0.5 - e.clientX / board.w) * 0.9, (0.5 - e.clientY / board.h) * 0.7];
        board.mouse = [e.clientX, e.clientY, 0.75];
        if (on && !filmRuns()) touch(200);
      }, { passive: true });
      root.addEventListener('pointerleave', () => { board.mouse[2] = 0; board.aim = [0, 0]; board.wake(); });
    }
    // A click on the free board routes traces from that place.
    document.addEventListener('click', (e) => {
      if (calm.matches || !on || board.level > 2 || e.target.closest('a, button, video, input, .panel, figure, .monitor, p, h1, h2, h3, li, dl')) return;
      if (String(getSelection())) return;
      board.add(e.clientX, e.clientY + scrollY * SCROLL, true); board.wake();
    });
    // The page changes its size: measure again, and make a new board only when it does not fit any more.
    let timer = 0;
    const fit = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const w = root.clientWidth, h = canvas.clientHeight, page = root.scrollHeight;
        if (w === board.w && h === board.h && Math.abs(page - board.page) < 2) return;
        board.measure();
        if (Math.abs(board.made.w - board.w) > 1 || page > board.made.page + 60) { const t = board.t; board.build(); if (t > 2) for (const c of board.chunks) if (c.y0 < board.scroll * SCROLL + board.h) c.born = t - 1; }
        board.wake();
      }, 160);
    };
    addEventListener('resize', fit);
    if ('ResizeObserver' in window) new ResizeObserver(fit).observe(document.body);
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); board.sleep(); board.frame = () => {}; root.classList.remove('gl'); root.classList.add('no-gl'); });
    board.wake();
  };
  // The font first: the measures of the page and the words on the chips depend on it.
  let begun = false;
  const once = () => { if (!begun) { begun = true; start(); } };
  if (document.fonts && document.fonts.load) { document.fonts.load('600 26px Inter').then(once, once); setTimeout(once, 1200); } else once();
})();
