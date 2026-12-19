// 背景の「流体オーロラ」— 生の WebGL フラグメントシェーダ(ライブラリなし)
const FRAG = `
precision highp float;
uniform vec2 uRes; uniform float uTime; uniform vec2 uMouse; uniform float uScroll;
uniform vec3 uA, uB, uC;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) { v += a*noise(p); p = m*p; a *= 0.5; }
  return v;
}
void main(){
  float mn = min(uRes.x, uRes.y);
  vec2 p = (gl_FragCoord.xy - 0.5*uRes) / mn;
  vec2 m = (uMouse - 0.5*uRes) / mn;
  vec2 d = p - m;
  float near = exp(-5.0*dot(d, d));
  p += d * near * 0.35;                 // ポインタが流れを押しのける
  p.y -= uScroll * 0.45;                // スクロールで景色が流れる
  float t = uTime * 0.05;
  vec2 q = vec2(fbm(p*1.3 + t), fbm(p*1.3 + vec2(5.2, 1.3) - t));
  vec2 r = vec2(fbm(p*1.3 + 3.0*q + vec2(1.7, 9.2) + t*1.6), fbm(p*1.3 + 3.0*q + vec2(8.3, 2.8) - t*1.3));
  float f = fbm(p*1.3 + 3.5*r);
  vec3 col = mix(uA, uB, clamp(f*f*3.4, 0.0, 1.0));
  col = mix(col, uC, clamp(length(q)*0.85, 0.0, 1.0) * smoothstep(0.35, 0.9, r.y));
  col += vec3(1.0) * pow(clamp(r.x, 0.0, 1.0), 5.0) * 0.35;
  col *= smoothstep(0.18, 0.95, f) * 0.95 + near * 0.12;
  vec2 uv = gl_FragCoord.xy / uRes;
  col *= 1.0 - 0.55*pow(length(uv - 0.5)*1.25, 2.2);
  col = mix(vec3(0.022, 0.026, 0.043), col, 0.82);
  gl_FragColor = vec4(col, 1.0);
}`;
const VERT = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }';

export const DEFAULT_PALETTE = [[0.07, 0.12, 0.52], [0.06, 0.74, 0.62], [1.0, 0.33, 0.42]];

export function initGL(canvas) {
  const noop = { setPalette() {} };
  if (!canvas) return noop;
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
  if (!gl) { canvas.remove(); return noop; }
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { canvas.remove(); return noop; }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = Object.fromEntries(['uRes', 'uTime', 'uMouse', 'uScroll', 'uA', 'uB', 'uC'].map(n => [n, gl.getUniformLocation(prog, n)]));

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let scale = 1, cur = DEFAULT_PALETTE.map(c => [...c]), target = DEFAULT_PALETTE;
  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  let scroll = 0, raf = 0;

  function resize() {
    scale = Math.min(devicePixelRatio || 1, 1.5) * 0.5; // 低解像度で描いて拡大(滑らかな模様なので十分)
    const w = Math.max(2, Math.round(innerWidth * scale)), h = Math.max(2, Math.round(innerHeight * scale));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
    if (!mouse.tx) { mouse.x = mouse.tx = w * 0.7; mouse.y = mouse.ty = h * 0.6; }
    if (reduce) draw(12);
  }
  function draw(time) {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) cur[i][j] += (target[i][j] - cur[i][j]) * (reduce ? 1 : 0.035);
    mouse.x += (mouse.tx - mouse.x) * 0.06; mouse.y += (mouse.ty - mouse.y) * 0.06;
    scroll += (scrollY / Math.max(innerHeight, 1) - scroll) * 0.08;
    gl.uniform2f(U.uRes, canvas.width, canvas.height);
    gl.uniform1f(U.uTime, time);
    gl.uniform2f(U.uMouse, mouse.x, mouse.y);
    gl.uniform1f(U.uScroll, reduce ? 0 : scroll);
    gl.uniform3fv(U.uA, cur[0]); gl.uniform3fv(U.uB, cur[1]); gl.uniform3fv(U.uC, cur[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const loop = ms => { draw(ms / 1000 + 12); raf = requestAnimationFrame(loop); };
  const start = () => { if (!reduce && !raf) raf = requestAnimationFrame(loop); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };

  addEventListener('resize', resize);
  addEventListener('pointermove', e => { mouse.tx = e.clientX * scale; mouse.ty = (innerHeight - e.clientY) * scale; }, { passive: true });
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
  resize(); start();

  return {
    setPalette(p) { target = p || DEFAULT_PALETTE; if (reduce) draw(12); },
  };
}
