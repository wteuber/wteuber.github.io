/* A small WebGL2 painter for The River Returns.

   Every piece of artwork is a textured quad ("sprite") baked once at load.
   Per frame only numbers change: transforms, opacity, the timeline time.

   Brush reveals cost nothing per frame: at load each brushed sprite gets a
   time map (rendered on the GPU), which stores for every pixel the timeline
   time at which the brush reaches it, and the softness of the brush head
   there. The fragment shader shows a pixel once the timeline has passed it.

   Layers are drawn into offscreen buffers and blended onto the paper with the
   same maths as CSS mix-blend-mode (multiply, screen), so the look matches the
   DOM version. */
"use strict";
const Paint = (() => {
  const canvas = document.querySelector("canvas.gl");
  const gl = canvas.getContext("webgl2", {
    alpha: false, antialias: false, depth: false, stencil: false,
    premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: "high-performance",
  });
  if (!gl) { document.documentElement.classList.add("nogl"); throw new Error("WebGL2 is not available"); }
  const floatRT = !!gl.getExtension("EXT_color_buffer_float");
  const MAXTEX = gl.getParameter(gl.MAX_TEXTURE_SIZE);

  /* ---------- programs ---------- */
  function program(vs, fs) {
    const mk = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, "#version 300 es\nprecision highp float;\n" + src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { p, u, a: (name) => gl.getAttribLocation(p, name) };
  }

  // sprites: colour texture, optional time map (reveal), optional wipe (river)
  const spriteProg = program(`
    in vec2 aPos; in vec2 aUV; in vec2 aTUV; in vec4 aP; in float aB;
    uniform vec4 uView;
    out vec2 vUV; out vec2 vTUV; out vec4 vP; out float vY; out float vB;
    void main() {
      vUV = aUV; vTUV = aTUV; vP = aP; vY = aPos.y; vB = aB;
      gl_Position = vec4(aPos.x * uView.x + uView.y, aPos.y * uView.z + uView.w, 0.0, 1.0);
    }`, `
    uniform sampler2D uTex; uniform sampler2D uTM;
    in vec2 vUV; in vec2 vTUV; in vec4 vP; in float vY; in float vB;
    out vec4 o;
    // how far the brush has uncovered this pixel: the time map holds the time
    // the brush gets here and the head's softness (in time)
    float shown(vec2 uv) {
      vec2 tm = texture(uTM, uv).rg;
      return smoothstep(-0.5, 0.5, (vP.y - tm.x) / max(tm.y, 1e-3));
    }
    void main() {
      vec4 c = texture(uTex, vUV);
      float r;
      if (vB <= 0.0) r = shown(vTUV);
      else { // while painting: a soft brush, a Gaussian blur of sigma vB texels (the
        // DOM version blurred its brush mask the same way). Taps fill a disc of
        // 2.5 sigma evenly (Vogel spiral) and are weighted by the Gaussian.
        // The spiral is turned by a different angle at every pixel (interleaved
        // gradient noise): fixed taps would add up to shifted copies of a hard
        // brush head (visible ghost edges); turned, they average to fine grain.
        vec2 px = 2.5 * vB / vec2(textureSize(uTM, 0));
        float rot = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float ws = 0.0;
        r = 0.0;
        for (int i = 0; i < 32; i++) {
          float f = (float(i) + 0.5) / 32.0, th = float(i) * 2.39996 + rot, d = sqrt(f);
          float w = exp(-3.125 * f); // exp(-(2.5 d)^2 / 2)
          r += w * shown(vTUV + vec2(cos(th), sin(th)) * d * px);
          ws += w;
        }
        r /= ws;
      }
      float a = vP.x * r;
      a *= clamp((vP.z - vY) / vP.w, 0.0, 1.0);     // wipe: shown above cut y, soft over w
      o = c * a;
    }`);

  // a whole buffer, blended onto the target by the GL blend state
  const FSQ_VS = `in vec2 aPos; out vec2 vUV; void main() { vUV = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;
  const compProg = program(FSQ_VS, `
    uniform sampler2D uTex; uniform float uA; in vec2 vUV; out vec4 o;
    void main() { o = texture(uTex, vUV) * uA; }`);

  // the river multiplies onto the washes inside the world (CSS multiply with a
  // backdrop that is itself partly transparent), at group opacity uK
  const riverProg = program(FSQ_VS, `
    uniform sampler2D uA; uniform sampler2D uB; uniform float uK; in vec2 vUV; out vec4 o;
    void main() {
      vec4 b = texture(uA, vUV), s = texture(uB, vUV) * uK;
      o = vec4(s.rgb * (1.0 - b.a) + s.rgb * b.rgb + b.rgb * (1.0 - s.a), s.a + b.a * (1.0 - s.a));
    }`);

  // paper: colour x baked tooth x warm vignette (multiply commutes, so the
  // paint layers can multiply on top of this afterwards)
  const baseProg = program(FSQ_VS, `
    uniform sampler2D uGrain; uniform vec3 uPaper; uniform vec2 uCss; uniform float uPx;
    uniform float uTile; uniform float uOff; uniform float uHasGrain;
    in vec2 vUV; out vec4 o;
    void main() {
      vec2 css = vec2(vUV.x, 1.0 - vUV.y) * uCss;
      vec3 g = mix(vec3(1.0), texture(uGrain, vec2(css.x, css.y - uOff) / uTile).rgb, uHasGrain);
      vec2 d = (css - uCss * 0.5) / (uCss * 0.5 * 1.41421356);
      float s = length(d), va = 0.16 * clamp((s - 0.55) / 0.45, 0.0, 1.0);
      vec3 vig = mix(vec3(1.0), vec3(120.0, 95.0, 60.0) / 255.0, va);
      o = vec4(uPaper * g * vig, 1.0);
    }`);

  // time maps: thick polylines and discs, earliest time wins (depth test)
  const tmProg = program(`
    in vec2 aPos; in vec4 aAB; in vec4 aT; in vec4 aN; in float aK;
    uniform vec4 uView;
    out vec2 vW; flat out vec4 vAB; flat out vec4 vT; flat out vec4 vN; flat out float vK;
    void main() {
      vW = aPos; vAB = aAB; vT = aT; vN = aN; vK = aK;
      gl_Position = vec4(aPos.x * uView.x + uView.y, aPos.y * uView.z + uView.w, 0.0, 1.0);
    }`, `
    uniform float uBase; uniform float uSpan;
    in vec2 vW; flat in vec4 vAB; flat in vec4 vT; flat in vec4 vN; flat in float vK;
    out vec4 o;
    void main() {
      float t;
      if (vK < 0.5) {                       // segment a-b, times ta..tb, half width
        vec2 a = vAB.xy, b = vAB.zw, ba = b - a, pa = vW - a;
        float h = dot(pa, ba) / max(dot(ba, ba), 1e-6);
        // Beyond its ends a segment only fills the round join's wedge on the
        // outside of a bend, as a canvas stroke does: past b only what still
        // lies behind the next segment's start (vN.zw: its direction), before
        // a only what lies past the previous segment's end (vN.xy). Nothing
        // reaches ahead of the brush head. At a stroke's ends vN holds the
        // segment's own direction (flat end) or zero (round end).
        if (h > 1.0 && dot(vN.zw, vN.zw) > 0.0 && dot(vW - b, vN.zw) >= 0.0) discard;
        if (h < 0.0 && dot(vN.xy, vN.xy) > 0.0 && dot(pa, vN.xy) <= 0.0) discard;
        h = clamp(h, 0.0, 1.0);
        if (length(pa - ba * h) > vT.z) discard;
        t = mix(vT.x, vT.y, h);
      } else {                              // disc: centre, radius; grows from t0 over dur
        float u = length(vW - vAB.xy) / vAB.z;
        if (u > 1.0) discard;
        float e = vK < 1.5 ? u : asin(u) * 0.63661977; // linear, or inverse of sine.out
        t = vT.x + vT.y * e;
      }
      t -= uBase;
      gl_FragDepth = clamp(t / uSpan, 0.0, 1.0);
      o = vec4(t, vT.w, 0.0, 1.0);
    }`);

  // closes gaps in a time map: a texel the strokes missed, with painted texels
  // around it within uR texels, takes the latest of their times (so it is
  // uncovered once the strokes on either side are). The DOM version's blurred
  // brush mask filled such gaps in the same way.
  const closeProg = program(FSQ_VS, `
    uniform sampler2D uTex; uniform float uR; in vec2 vUV; out vec4 o;
    void main() {
      vec4 c = texture(uTex, vUV);
      if (c.r < 30000.0 || uR <= 0.0) { o = c; return; }
      vec2 px = uR / vec2(textureSize(uTex, 0));
      float best = -1.0, soft = 0.0; int hit = 0;
      for (int i = 0; i < 32; i++) {
        float f = float(i) + 0.5, th = f * 2.39996;
        vec4 q = texture(uTex, vUV + vec2(cos(th), sin(th)) * sqrt(f / 32.0) * px);
        if (q.r < 30000.0) { hit++; if (q.r > best) { best = q.r; soft = q.g; } }
      }
      o = hit >= 4 ? vec4(best, soft, 0.0, 1.0) : c;
    }`);

  /* ---------- buffers ---------- */
  const FL = 11, MAXQ = 8000;
  const vdata = new Float32Array(MAXQ * 4 * FL);
  const spriteVAO = gl.createVertexArray();
  gl.bindVertexArray(spriteVAO);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, vdata.byteLength, gl.DYNAMIC_DRAW);
  [["aPos", 2, 0], ["aUV", 2, 2], ["aTUV", 2, 4], ["aP", 4, 6], ["aB", 1, 10]].forEach(([n, size, off]) => {
    const l = spriteProg.a(n);
    gl.enableVertexAttribArray(l);
    gl.vertexAttribPointer(l, size, gl.FLOAT, false, FL * 4, off * 4);
  });
  const idx = new Uint16Array(MAXQ * 6);
  for (let i = 0; i < MAXQ; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);

  const fsqVAO = gl.createVertexArray();
  gl.bindVertexArray(fsqVAO);
  const fsq = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, fsq);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  for (const P of [compProg, riverProg, baseProg, closeProg]) {
    const l = P.a("aPos");
    if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0); }
  }
  gl.bindVertexArray(null);

  /* ---------- textures ---------- */
  let texBytes = 0;
  // A canvas source is emptied after the upload (width and height 0): Safari on
  // iOS counts every live canvas against a hard memory limit and frees them
  // only when it collects garbage, which a long bake doesn't wait for.
  function texFrom(src, { repeat = false, mip = true, keep = false } = {}) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const w = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w);
    t.w = src.width; t.h = src.height;
    texBytes += (t.bytes = src.width * src.height * 4 * (mip ? 1.33 : 1));
    if (!keep && src instanceof HTMLCanvasElement) src.width = src.height = 0;
    return t;
  }
  // give a texture (or a time map's) back, for art that is rebuilt
  function free(t) {
    if (!t) return;
    texBytes -= t.bytes || 0;
    gl.deleteTexture(t);
  }
  // "always revealed": a 1x1 time map at minus infinity
  function tm1(v) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, 1, 1, 0, gl.RG, gl.HALF_FLOAT, new Uint16Array([v, 0]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return t;
  }
  const TM_NONE = tm1(0xfbff); // -65504 (half float)

  /* ---------- render targets ---------- */
  function target() {
    const t = gl.createTexture(), f = gl.createFramebuffer();
    return { t, f, w: 0, h: 0 };
  }
  function sizeTarget(T, w, h) {
    if (T.w === w && T.h === h) return;
    T.w = w; T.h = h;
    gl.bindTexture(gl.TEXTURE_2D, T.t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T.t, 0);
  }
  const G = target(), A = target(), B = target(), S = target();

  /* ---------- time maps ---------- */
  // box: {x, y, w, h} in the sprite's own coordinates; res: texels per unit.
  // prims: { P: [[x, y]...], T: [t...], hw, soft, butt: flat ends } (a thick polyline whose
  // time runs along it) or { disc: [x, y, r], t0, dur, ease: 0 linear | 1
  // sine.out, soft }. Returns { tex, base } or null.
  let tmFBO = null, tmDepth = null, tmFailures = 0;
  function timeMap(box, res, prims, close = 0) {
    if (!floatRT || !prims.length) return null;
    const pw = Math.max(1, Math.min(2048, MAXTEX, Math.ceil(box.w * res)));
    const ph = Math.max(1, Math.min(2048, MAXTEX, Math.ceil(box.h * res)));
    let t0 = Infinity, t1 = -Infinity, soft = 0;
    const V = [];
    const N0 = [0, 0, 0, 0];
    const push = (x, y, ab, T, k, N = N0) => V.push(x, y, ab[0], ab[1], ab[2], ab[3], T[0], T[1], T[2], T[3], N[0], N[1], N[2], N[3], k);
    for (const p of prims) {
      soft = Math.max(soft, p.soft);
      if (p.disc) {
        const [x, y, r] = p.disc, T = [p.t0, p.dur, 0, p.soft], ab = [x, y, r, 0], k = p.ease ? 2 : 1;
        t0 = Math.min(t0, p.t0); t1 = Math.max(t1, p.t0 + p.dur);
        push(x - r, y - r, ab, T, k); push(x + r, y - r, ab, T, k); push(x + r, y + r, ab, T, k);
        push(x - r, y - r, ab, T, k); push(x + r, y + r, ab, T, k); push(x - r, y + r, ab, T, k);
        continue;
      }
      const h = p.hw, P = [], T0 = [];
      // drop repeated points, so every segment has a direction
      p.P.forEach((q, i) => { if (!P.length || Math.hypot(q[0] - P[P.length - 1][0], q[1] - P[P.length - 1][1]) > 1e-6) { P.push(q); T0.push(p.T[i]); } });
      const dirs = [];
      for (let i = 1; i < P.length; i++) {
        const l = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
        dirs.push([(P[i][0] - P[i - 1][0]) / l, (P[i][1] - P[i - 1][1]) / l]);
      }
      for (let i = 1; i < P.length; i++) {
        const a = P[i - 1], b = P[i], [tx, ty] = dirs[i - 1];
        const nx = -ty * h, ny = tx * h, ex = tx * h, ey = ty * h;
        const ab = [a[0], a[1], b[0], b[1]], T = [T0[i - 1], T0[i], h, p.soft];
        t0 = Math.min(t0, T[0], T[1]); t1 = Math.max(t1, T[0], T[1]);
        const end = p.butt ? [tx, ty] : [0, 0];
        const prev = i > 1 ? dirs[i - 2] : end, next = i < P.length - 1 ? dirs[i] : end;
        const N = [prev[0], prev[1], next[0], next[1]];
        const c = [[a[0] - ex + nx, a[1] - ey + ny], [b[0] + ex + nx, b[1] + ey + ny], [b[0] + ex - nx, b[1] + ey - ny], [a[0] - ex - nx, a[1] - ey - ny]];
        for (const j of [0, 1, 2, 0, 2, 3]) push(c[j][0], c[j][1], ab, T, 0, N);
      }
    }
    if (!V.length) return null;
    const mkTex = (filter) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, pw, ph, 0, gl.RG, gl.HALF_FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    const closeR = 2.5 * close * (pw / box.w); // in texels: as far as the brush blur (sigma close) reaches
    const tex = mkTex(closeR > 0.5 ? gl.NEAREST : gl.LINEAR);
    texBytes += pw * ph * 4;
    if (!tmFBO) { tmFBO = gl.createFramebuffer(); tmDepth = gl.createRenderbuffer(); tmDepth.w = tmDepth.h = 0; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, tmFBO);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    // the depth buffer must have exactly the texture's size: with any other
    // size the framebuffer is incomplete and nothing is drawn (the map stays 0)
    if (tmDepth.w !== pw || tmDepth.h !== ph) {
      tmDepth.w = pw; tmDepth.h = ph;
      gl.bindRenderbuffer(gl.RENDERBUFFER, tmDepth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, pw, ph);
    }
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, tmDepth);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      tmFailures++;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteTexture(tex);
      return null;
    }
    gl.viewport(0, 0, pw, ph);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true);
    gl.clearColor(60000, 0, 0, 0); gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(tmProg.p);
    // texel row 0 is box top: map y straight (no flip)
    gl.uniform4f(tmProg.u.uView, 2 / box.w, -1 - (2 * box.x) / box.w, 2 / box.h, -1 - (2 * box.y) / box.h);
    gl.uniform1f(tmProg.u.uBase, t0);
    gl.uniform1f(tmProg.u.uSpan, Math.max(1e-3, t1 - t0));
    const vao = gl.createVertexArray(), buf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.STATIC_DRAW);
    [["aPos", 2, 0], ["aAB", 4, 2], ["aT", 4, 6], ["aN", 4, 10], ["aK", 1, 14]].forEach(([n, size, off]) => {
      const l = tmProg.a(n);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, 15 * 4, off * 4);
    });
    gl.drawArrays(gl.TRIANGLES, 0, V.length / 15);
    gl.bindVertexArray(null);
    gl.deleteBuffer(buf); gl.deleteVertexArray(vao);
    gl.disable(gl.DEPTH_TEST);
    let out = tex;
    if (closeR > 0.5) {
      out = mkTex(gl.LINEAR);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0);
      gl.useProgram(closeProg.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(closeProg.u.uTex, 0); gl.uniform1f(closeProg.u.uR, closeR);
      gl.bindVertexArray(fsqVAO);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.bindVertexArray(null);
      gl.deleteTexture(tex);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    out.bytes = pw * ph * 4; // counted above; free() takes it off again
    return { tex: out, base: t0, end: t1, soft, pw, ph };
  }

  /* ---------- transform nodes ---------- */
  // affine [a b c d e f] as in SVG: x' = a x + c y + e, y' = b x + d y + f
  let frameNo = 0;
  const mul = (p, q) => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3],
    p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]];
  class Node {
    constructor(parent = null) { this.parent = parent; this.l = [1, 0, 0, 1, 0, 0]; this.w = this.l; this.f = -1; this.hidden = false; }
    // translate (x, y), then about origin (ox, oy): rotate (degrees) and scale
    set(x = 0, y = 0, rot = 0, sx = 1, ox = 0, oy = 0, sy = sx) {
      const r = (rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
      const a = c * sx, b = s * sx, cc = -s * sy, d = c * sy;
      this.l = [a, b, cc, d, x + ox - a * ox - cc * oy, y + oy - b * ox - d * oy];
    }
    mat(m) { this.l = m; }
    world() {
      if (this.f === frameNo) return this.w;
      this.f = frameNo;
      this.w = this.parent ? mul(this.parent.world(), this.l) : this.l;
      return this.w;
    }
    off() { for (let n = this; n; n = n.parent) if (n.hidden) return true; return false; }
  }

  /* ---------- drawing ---------- */
  let vw = 1, vh = 1, pr = 1, cur = null; // CSS size, device px per CSS px, bound target
  let nq = 0, bTex = null, bTM = null, view = null, drawCalls = 0, quads = 0;
  function bind(T) { cur = T; gl.bindFramebuffer(gl.FRAMEBUFFER, T ? T.f : null); }
  function flush() {
    if (!nq) return;
    gl.useProgram(spriteProg.p);
    gl.bindVertexArray(spriteVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, vdata, 0, nq * 4 * FL);
    gl.uniform4f(spriteProg.u.uView, (2 * view.sx) / vw, (2 * view.tx) / vw - 1, (-2 * view.sy) / vh, 1 - (2 * view.ty) / vh);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, bTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, bTM);
    gl.uniform1i(spriteProg.u.uTex, 0); gl.uniform1i(spriteProg.u.uTM, 1);
    gl.drawElements(gl.TRIANGLES, nq * 6, gl.UNSIGNED_SHORT, 0);
    drawCalls++; quads += nq; nq = 0;
  }
  // corners of a sprite in layer space, or null when it is off screen
  const C = new Float32Array(8);
  let curT = 0, bb = null;
  function corners(s) {
    const m = s.node ? s.node.world() : null, x0 = s.x, y0 = s.y, x1 = s.x + s.w, y1 = s.y + s.h, oy = s.oy || 0;
    if (m) {
      C[0] = m[0] * x0 + m[2] * y0 + m[4]; C[1] = m[1] * x0 + m[3] * y0 + m[5] + oy;
      C[2] = m[0] * x1 + m[2] * y0 + m[4]; C[3] = m[1] * x1 + m[3] * y0 + m[5] + oy;
      C[4] = m[0] * x1 + m[2] * y1 + m[4]; C[5] = m[1] * x1 + m[3] * y1 + m[5] + oy;
      C[6] = m[0] * x0 + m[2] * y1 + m[4]; C[7] = m[1] * x0 + m[3] * y1 + m[5] + oy;
    } else {
      C[0] = x0; C[1] = y0 + oy; C[2] = x1; C[3] = y0 + oy; C[4] = x1; C[5] = y1 + oy; C[6] = x0; C[7] = y1 + oy;
    }
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (let i = 0; i < 8; i += 2) {
      const X = C[i] * view.sx + view.tx, Y = C[i + 1] * view.sy + view.ty;
      if (X < a) a = X; if (X > c) c = X; if (Y < b) b = Y; if (Y > d) d = Y;
    }
    if (c < 0 || a > vw || d < 0 || b > vh) return false;
    if (bb) { bb[0] = Math.min(bb[0], a); bb[1] = Math.min(bb[1], b); bb[2] = Math.max(bb[2], c); bb[3] = Math.max(bb[3], d); }
    return true;
  }
  function sprite(s) {
    if (!s.tex || s.alpha <= 0.001 || (s.node && s.node.off())) return;
    let tnow = 1e6, blur = 0;
    if (s.tm) {
      const T = s.time ? s.time(curT) : curT;
      if (T < s.tm.base - s.tm.soft - (s.blurT || 0)) return; // nothing revealed yet
      tnow = T - s.tm.base;
      // soft brush while painting (and a little after, so its edge settles)
      if (s.blur && T < s.tm.end + s.tm.soft + (s.blurT || 0)) blur = (s.blur * s.tm.pw) / s.w;
    } else if (s.tmLate !== undefined) {       // no float render targets: show once half done
      const T = s.time ? s.time(curT) : curT;
      if (T < s.tmLate) return;
    }
    if (s.cut !== undefined && s.cut <= s.y) return;
    if (!corners(s)) return;
    const tm = s.tm ? s.tm.tex : TM_NONE;
    if (s.tex !== bTex || tm !== bTM || nq >= MAXQ) { flush(); bTex = s.tex; bTM = tm; }
    const u0 = s.u0 ?? 0, v0 = s.v0 ?? 0, u1 = s.u1 ?? 1, v1 = s.v1 ?? 1;
    const cut = s.cut ?? 1e9, soft = s.cutSoft ?? 1;
    let o = nq * 4 * FL;
    const put = (i, u, v, tu, tv) => {
      vdata[o++] = C[i]; vdata[o++] = C[i + 1]; vdata[o++] = u; vdata[o++] = v; vdata[o++] = tu; vdata[o++] = tv;
      vdata[o++] = s.alpha; vdata[o++] = tnow; vdata[o++] = cut; vdata[o++] = soft; vdata[o++] = blur;
    };
    put(0, u0, v0, 0, 0); put(2, u1, v0, 1, 0); put(4, u1, v1, 1, 1); put(6, u0, v1, 0, 1);
    nq++;
  }
  function fullscreen(prog) {
    gl.useProgram(prog.p);
    gl.bindVertexArray(fsqVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    drawCalls++;
  }
  function scissorCss(r) {
    const x = Math.max(0, Math.floor(r[0] * pr) - 1), y = Math.max(0, Math.floor((vh - r[3]) * pr) - 1);
    const X = Math.min(canvas.width, Math.ceil(r[2] * pr) + 1), Y = Math.min(canvas.height, Math.ceil((vh - r[1]) * pr) + 1);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x, y, Math.max(0, X - x), Math.max(0, Y - y));
  }
  // a group with its own opacity: its children are drawn into a scratch buffer
  // first, so where they overlap they do not show through each other
  function group(g) {
    if (g.alpha <= 0.001) return;
    if (g.alpha >= 0.999) { list(g.items); return; }
    const outer = bb, box = [Infinity, Infinity, -Infinity, -Infinity];
    bb = box;
    let any = false;
    for (const s of g.items) if (s.tex && !(s.node && s.node.off()) && corners(s)) any = true;
    bb = outer;
    if (!any) return;
    if (outer) { outer[0] = Math.min(outer[0], box[0]); outer[1] = Math.min(outer[1], box[1]); outer[2] = Math.max(outer[2], box[2]); outer[3] = Math.max(outer[3], box[3]); }
    flush();
    const back = cur;
    bind(S);
    scissorCss(box);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    list(g.items);
    flush();
    bind(back);
    gl.useProgram(compProg.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, S.t);
    gl.uniform1i(compProg.u.uTex, 0); gl.uniform1f(compProg.u.uA, g.alpha);
    fullscreen(compProg);
    gl.disable(gl.SCISSOR_TEST);
  }
  function list(items) {
    for (const s of items) {
      if (s.items) group(s);
      else sprite(s);
    }
  }

  /* ---------- frame ---------- */
  let renderScale = 1;
  function resize(cssW, cssH, dpr) {
    vw = cssW; vh = cssH;
    pr = Math.max(0.25, dpr * renderScale);
    const w = Math.max(1, Math.round(cssW * pr)), h = Math.max(1, Math.round(cssH * pr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    for (const T of [G, A, B, S]) sizeTarget(T, w, h);
    pr = w / cssW;
  }
  // F: { T, paper: {col, grain, tile, off}, layers: [...] }. A layer is
  // { items, view, mode: "multiply" | "screen", alpha } or, for the world,
  // { world: true, washes, river, riverK, details, view, alpha }.
  function frame(F) {
    frameNo++; drawCalls = 0; quads = 0; curT = F.T;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.SCISSOR_TEST);
    bind(null);
    gl.disable(gl.BLEND);
    const P = F.paper;
    gl.useProgram(baseProg.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, P.grain || TM_NONE);
    gl.uniform1i(baseProg.u.uGrain, 0);
    gl.uniform3f(baseProg.u.uPaper, P.col[0], P.col[1], P.col[2]);
    gl.uniform2f(baseProg.u.uCss, vw, vh);
    gl.uniform1f(baseProg.u.uTile, P.tile); gl.uniform1f(baseProg.u.uOff, P.off);
    gl.uniform1f(baseProg.u.uHasGrain, P.grain ? 1 : 0);
    fullscreen(baseProg);
    gl.enable(gl.BLEND);
    for (const L of F.layers) {
      if (L.alpha <= 0.001) continue;
      view = L.view;
      let src;
      if (L.world) {
        // washes into A; river into G; A + river -> B; details onto B
        bind(A); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        bb = null; list(L.washes); flush();
        bind(G); gl.clear(gl.COLOR_BUFFER_BIT);
        list(L.river); flush();
        bind(B);
        gl.disable(gl.BLEND);
        gl.useProgram(riverProg.p);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, A.t);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, G.t);
        gl.uniform1i(riverProg.u.uA, 0); gl.uniform1i(riverProg.u.uB, 1); gl.uniform1f(riverProg.u.uK, L.riverK);
        fullscreen(riverProg);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        list(L.details); flush();
        src = B;
      } else {
        bind(G); gl.clearColor(0, 0, 0, 0);
        bb = [Infinity, Infinity, -Infinity, -Infinity];
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        // cleared every frame, also when nothing ends up drawn
        gl.clear(gl.COLOR_BUFFER_BIT);
        list(L.items); flush();
        if (bb[0] > bb[2]) { bb = null; continue; } // nothing on screen
        scissorCss(bb); bb = null;
        src = G;
      }
      bind(null);
      if (L.mode === "screen") gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
      else gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA); // multiply
      gl.useProgram(compProg.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.t);
      gl.uniform1i(compProg.u.uTex, 0); gl.uniform1f(compProg.u.uA, L.alpha);
      fullscreen(compProg);
      gl.disable(gl.SCISSOR_TEST);
    }
    gl.disable(gl.BLEND);
  }

  return {
    gl, canvas, floatRT, MAXTEX, Node, texFrom, free, timeMap, resize, frame,
    setScale(k) { renderScale = k; },
    tmFailures: () => tmFailures,
    stats: () => ({ drawCalls, quads, texMB: +(texBytes / 1048576).toFixed(1), px: canvas.width + "x" + canvas.height }),
  };
})();
