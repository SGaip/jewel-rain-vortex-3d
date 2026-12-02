import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ============================================================
// Jewel Changi — HSBC Rain Vortex (realistic pass, v2)
// ============================================================
const LOW = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;
const VEG = LOW ? 0.55 : 1.0;          // vegetation density
const container = document.getElementById('canvas-container');
const loadingEl = document.getElementById('loading');

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------
// 1. Renderer / scene / camera / post
// ------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, LOW ? 1.25 : 1.75));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.8;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);
const maxAniso = renderer.capabilities.getMaxAnisotropy();

const scene = new THREE.Scene();
const WALK = [];                      // walkable surfaces for the game's ground test
scene.fog = new THREE.FogExp2(0xcfdbe3, 0.005);

const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 3000);
camera.position.set(0.0, 8.2, 16.2);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxDistance = 42;
controls.minDistance = 4;
controls.maxPolarAngle = Math.PI * 0.62;
controls.target.set(0.0, 9.8, -1.5);
controls.enabled = false;

const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: LOW ? 0 : 4 });
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(renderer.getPixelRatio());
composer.setSize(window.innerWidth, window.innerHeight);
composer.addPass(new RenderPass(scene, camera));
// Ambient occlusion: soft contact shadow where things meet (desktop only)
const AO_ON = false;   // ambient occlusion off: it left dark smudges around plants
let aoPass = null;
if (AO_ON) {
  aoPass = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
  aoPass.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.4, thickness: 1.2, scale: 1.0, samples: 12 });
  aoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
  aoPass.blendIntensity = 0.9;
  // leaf cards, glass, water and particles would show up as solid shapes in the AO buffer: leave them out
  const baseOverride = aoPass.overrideVisibility.bind(aoPass);
  aoPass.overrideVisibility = function () {
    baseOverride();
    this.scene.traverse((o) => { const m = o.material; if (m && !Array.isArray(m) && (m.transparent || m.alphaTest > 0 || m.isShaderMaterial)) o.visible = false; });
  };
  composer.addPass(aoPass);
}
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.12, 0.4, 0.92);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// ------------------------------------------------------------
// 2. Physical sky + image-based lighting
// ------------------------------------------------------------
const sky = new Sky();
sky.scale.setScalar(1500);
scene.add(sky);

const envScene = new THREE.Scene();
const envSky = new Sky();
envSky.scale.setScalar(1500);
envScene.add(envSky);
const pmrem = new THREE.PMREMGenerator(renderer);
let envRT = null;

const sunDir = new THREE.Vector3();
function updateSky(cfg) {
  const phi = THREE.MathUtils.degToRad(90 - cfg.elevation);
  const theta = THREE.MathUtils.degToRad(cfg.azimuth);
  sunDir.setFromSphericalCoords(1, phi, theta);
  for (const s of [sky, envSky]) {
    const u = s.material.uniforms;
    u.turbidity.value = cfg.turbidity;
    u.rayleigh.value = cfg.rayleigh;
    u.mieCoefficient.value = 0.005;
    u.mieDirectionalG.value = 0.8;
    u.sunPosition.value.copy(sunDir);
  }
  if (envRT) envRT.dispose();
  envRT = pmrem.fromScene(envScene, 0.02, 0.1, 3000);
  scene.environment = envRT.texture;
  scene.environmentIntensity = cfg.envIntensity;
}

// ------------------------------------------------------------
// 3. Lights
// ------------------------------------------------------------
const hemiLight = new THREE.HemisphereLight(0xdfefff, 0x3a4a2e, 0.35);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff3e0, 3.2);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(LOW ? 1024 : 2048, LOW ? 1024 : 2048);
sunLight.shadow.camera.left = -34;
sunLight.shadow.camera.right = 34;
sunLight.shadow.camera.top = 34;
sunLight.shadow.camera.bottom = -34;
sunLight.shadow.camera.near = 1;
sunLight.shadow.camera.far = 160;
sunLight.shadow.bias = -0.0004;
sunLight.shadow.normalBias = 0.04;
sunLight.shadow.radius = 3;
sunLight.shadow.intensity = 0.5;      // the glass roof scatters light: keep roof-frame shadows faint
sunLight.shadow.blurSamples = 16;
scene.add(sunLight);
scene.add(sunLight.target);
sunLight.target.position.set(0, 6, 0);

const vortexLights = [
  new THREE.PointLight(0xbfe6ff, 0, 30, 1.6),
  new THREE.PointLight(0xbfe6ff, 0, 28, 1.6),
  new THREE.PointLight(0xbfe6ff, 0, 24, 1.6),
];
vortexLights[0].position.set(0, 16.5, 0);
vortexLights[1].position.set(0, 8.5, 0);
vortexLights[2].position.set(0, 1.5, 0);
vortexLights.forEach((l) => scene.add(l));

// ------------------------------------------------------------
// 4. Procedural textures
// ------------------------------------------------------------
function canvasTex(w, h, draw, { srgb = true, repeat = 1 } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = maxAniso;
  return t;
}

function speckle(g, w, h, base, cols, n, rnd, maxR = 3) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    g.fillStyle = cols[(rnd() * cols.length) | 0];
    g.globalAlpha = 0.05 + rnd() * 0.25;
    const r = 0.5 + rnd() * maxR;
    g.beginPath(); g.arc(rnd() * w, rnd() * h, r, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
}

const concreteTex = canvasTex(512, 512, (g, w, h) => {
  const r = mulberry32(11);
  speckle(g, w, h, '#b9b6ae', ['#8f8c85', '#d2cfc8', '#a7a39b', '#6f6c66'], 9000, r, 2.5);
  for (let i = 0; i < 40; i++) {
    g.globalAlpha = 0.04; g.fillStyle = r() > 0.5 ? '#ffffff' : '#555';
    g.beginPath(); g.arc(r() * w, r() * h, 30 + r() * 80, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
}, { repeat: 4 });

const soilTex = canvasTex(512, 512, (g, w, h) => {
  const r = mulberry32(5);
  speckle(g, w, h, '#3b3a24', ['#2a3d1c', '#4d5a2a', '#5a4a33', '#23301a', '#6b7a3a'], 14000, r, 3);
}, { repeat: 6 });

const tileTex = canvasTex(512, 512, (g, w, h) => {
  const r = mulberry32(3);
  speckle(g, w, h, '#cfc9bf', ['#bdb6aa', '#ddd8cf', '#b0a99c'], 6000, r, 2);
  g.strokeStyle = 'rgba(80,70,60,0.35)'; g.lineWidth = 2;
  for (let i = 0; i <= 4; i++) {
    g.beginPath(); g.moveTo(i * w / 4, 0); g.lineTo(i * w / 4, h); g.stroke();
    g.beginPath(); g.moveTo(0, i * h / 4); g.lineTo(w, i * h / 4); g.stroke();
  }
}, { repeat: 14 });

const leafTex = canvasTex(256, 256, (g, w, h) => {
  const r = mulberry32(7);
  g.clearRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {
    const rad = Math.pow(r(), 0.65) * 100;
    const a = r() * Math.PI * 2;
    const x = 128 + Math.cos(a) * rad, y = 128 + Math.sin(a) * rad;
    const len = 22 + r() * 28, wd = len * (0.28 + r() * 0.16);
    g.save(); g.translate(x, y); g.rotate(a + (r() - 0.5) * 1.3);
    g.fillStyle = `hsl(${85 + r() * 25}, ${18 + r() * 18}%, ${52 + r() * 32}%)`;
    g.beginPath(); g.moveTo(-len / 2, 0);
    g.quadraticCurveTo(0, -wd, len / 2, 0); g.quadraticCurveTo(0, wd, -len / 2, 0); g.fill();
    g.strokeStyle = 'rgba(30,45,20,0.35)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-len / 2, 0); g.lineTo(len / 2, 0); g.stroke();
    g.restore();
  }
}, { repeat: 1 });

const frondTex = canvasTex(128, 512, (g, w, h) => {
  const r = mulberry32(9);
  g.clearRect(0, 0, w, h);
  g.strokeStyle = 'hsl(90,25%,55%)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(w / 2, h); g.lineTo(w / 2, 4); g.stroke();
  for (let y = h - 30; y > 10; y -= 9) {
    const t = y / h;
    const L = (w / 2 - 4) * Math.sin(Math.PI * Math.min(1, (1 - t) * 1.15 + 0.08));
    for (const s of [-1, 1]) {
      g.strokeStyle = `hsl(${88 + r() * 20}, ${22 + r() * 15}%, ${55 + r() * 25}%)`;
      g.lineWidth = 3 + r() * 2;
      g.beginPath(); g.moveTo(w / 2, y);
      g.quadraticCurveTo(w / 2 + s * L * 0.5, y - 6, w / 2 + s * L, y - 14 - r() * 6); g.stroke();
    }
  }
}, { repeat: 1 });

// Tileable water normal map from a sum of integer-frequency waves
const waterNormalTex = (() => {
  const N = 256;
  const c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'); const img = g.createImageData(N, N);
  const r = mulberry32(21);
  const waves = Array.from({ length: 14 }, () => ({
    a: Math.round((r() - 0.5) * 16), b: Math.round((r() - 0.5) * 16),
    amp: 0.4 + r(), ph: r() * Math.PI * 2,
  }));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let dx = 0, dy = 0;
    for (const wv of waves) {
      const k = (2 * Math.PI) / N;
      const c0 = Math.cos(k * (wv.a * x + wv.b * y) + wv.ph) * wv.amp;
      dx += c0 * wv.a * k; dy += c0 * wv.b * k;
    }
    const nx = -dx * 6, ny = -dy * 6, nz = 1;
    const l = Math.hypot(nx, ny, nz);
    const i = (y * N + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255;
    img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (nz / l * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(16, 16);
  return t;
})();

const softSpriteTex = canvasTex(64, 64, (g, w) => {
  const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.4, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, w);
});

// ------------------------------------------------------------
// 5. Materials
// ------------------------------------------------------------
const M = {
  glass: new THREE.MeshPhysicalMaterial({
    color: 0xd8ecf0, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.1,
    envMapIntensity: 1.4, side: THREE.DoubleSide, depthWrite: false,
  }),
  steel: new THREE.MeshStandardMaterial({ color: 0x3a3f45, metalness: 0.7, roughness: 0.38 }),
  brushed: new THREE.MeshStandardMaterial({ color: 0x9aa2a8, metalness: 0.9, roughness: 0.28 }),
  concrete: new THREE.MeshStandardMaterial({ color: 0xa9a7a1, map: concreteTex, roughness: 0.85 }),
  soil: new THREE.MeshStandardMaterial({ color: 0xffffff, map: soilTex, roughness: 1.0 }),
  floor: new THREE.MeshStandardMaterial({ color: 0xb8b2a8, map: tileTex, roughness: 0.35 }),
  rim: new THREE.MeshPhysicalMaterial({ color: 0x9fa6a8, roughness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.15 }),
  trainBody: new THREE.MeshPhysicalMaterial({ color: 0xe9edef, metalness: 0.35, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 }),
  trainGlass: new THREE.MeshPhysicalMaterial({ color: 0x0b1418, metalness: 0.6, roughness: 0.05, clearcoat: 1 }),
  pool: new THREE.MeshPhysicalMaterial({
    color: 0x0d3c44, roughness: 0.05, metalness: 0.0, normalMap: waterNormalTex,
    normalScale: new THREE.Vector2(0.22, 0.22), clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.2,
  }),
  led: new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffb36b, emissiveIntensity: 0 }),
};
// Blender export relies on double-sided materials (several meshes have flipped normals)
Object.values(M).forEach((m) => { m.side = THREE.DoubleSide; });
// terrace tops have downward normals in the export: only their undersides cast, so the tops don't shadow themselves (no striping)
// Retaining walls share the planted moss/soil look of the terraces (no stone texture)
M.rock = M.soil;

// Rebuild each terrace from the export: walls get inward-facing normals and wrapped UVs (stone),
// tops get upward normals and planar UVs (soil). This also fixes the export's flipped normals.
function retopoTerrace(mesh) {
  const g0 = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
  const pos = g0.attributes.position, n = pos.count;
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), nn = new THREE.Vector3();
  const walls = [], tops = [];
  for (let i = 0; i < n; i += 3) {
    A.fromBufferAttribute(pos, i); B.fromBufferAttribute(pos, i + 1); C.fromBufferAttribute(pos, i + 2);
    nn.crossVectors(e1.subVectors(B, A), e2.subVectors(C, A)).normalize();
    (Math.abs(nn.y) > 0.5 ? tops : walls).push(i);
  }
  const P = [], N = [], U = [];
  const put = (i, nx, ny, nz, uf) => { for (let k = 0; k < 3; k++) { A.fromBufferAttribute(pos, i + k); P.push(A.x, A.y, A.z); N.push(nx, ny, nz); U.push(...uf(A)); } };
  for (const i of walls) {
    A.fromBufferAttribute(pos, i); B.fromBufferAttribute(pos, i + 1); C.fromBufferAttribute(pos, i + 2);
    const cx = (A.x + B.x + C.x) / 3, cz = (A.z + B.z + C.z) / 3, ac = Math.atan2(cz, cx);
    nn.crossVectors(e1.subVectors(B, A), e2.subVectors(C, A)); nn.y = 0; nn.normalize();
    if (nn.x * cx + nn.z * cz > 0) nn.negate();                       // retaining walls face the waterfall
    put(i, nn.x, 0, nn.z, (v) => { const r = Math.hypot(v.x, v.z); let a = Math.atan2(v.z, v.x) - ac; a = Math.atan2(Math.sin(a), Math.cos(a)); return [(ac + a) * r * 0.3, v.y * 0.3]; });
  }
  for (const i of tops) put(i, 0, 1, 0, (v) => [v.x * 0.25, v.z * 0.25]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.addGroup(0, walls.length * 3, 0); g.addGroup(walls.length * 3, tops.length * 3, 1);
  mesh.geometry = g; mesh.material = [M.rock, M.soil];
}

// ------------------------------------------------------------
// 6. Waterfall — gravity-advected sheet shader
// ------------------------------------------------------------
const W_TOP = 17.45, W_BOTTOM = -5.3;   // curtain strikes the narrowing acrylic funnel ~2 storeys below L1, then sheets down its walls to B2
const B2_Y = -8.4;
const VIADUCT_DY = -4.65;           // GLB guideway was ~27 m up; real trains run below the 23 m Canopy Bridge
const PORTAL_X = 18.3;              // where the guideway enters the upper terrace wall (tunnel portals)
const waterU = {
  uTime: { value: 0 },
  uLight: { value: 1.2 },
  uTint: { value: new THREE.Color(0.92, 0.97, 1.0) },
  uShow: { value: 0 },   // 0 = none, 1 = Light & Sound show projection, 2 = Christmas projection
};

const NOISE_GLSL = /* glsl */`
float hash(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vnoise(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x), mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x), mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y), f.z); }
float fbm(vec3 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*vnoise(p); p*=2.03; a*=0.5; } return s; }
`;

function makeWaterShell(radius, opacity, seed) {
  const geo = new THREE.CylinderGeometry(radius, radius, W_TOP - W_BOTTOM, 160, 90, true);
  geo.translate(0, (W_TOP + W_BOTTOM) / 2, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...waterU, uOpacity: { value: opacity }, uSeed: { value: seed } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    vertexShader: /* glsl */`
      uniform float uTime;
      varying vec3 vLocal; varying vec3 vWorld; varying vec3 vN;
      void main(){
        vec3 p = position;
        float th = atan(p.z, p.x);
        float w = 1.0 + 0.022*sin(p.y*0.9 + uTime*2.3 + th*4.0) + 0.014*sin(p.y*2.3 - uTime*3.4 + th*9.0);
        float flare = 1.0 + 0.07*smoothstep(-2.5, -5.2, p.y);  // sheet loosens as it nears the funnel wall
        p.xz *= w*flare;
        vLocal = p;
        vec4 wp = modelMatrix*vec4(p,1.0);
        vWorld = wp.xyz; vN = normalize(mat3(modelMatrix)*normal);
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uOpacity, uSeed, uLight, uShow; uniform vec3 uTint;
      varying vec3 vLocal; varying vec3 vWorld; varying vec3 vN;
      ${NOISE_GLSL}
      void main(){
        float top = ${W_TOP.toFixed(2)}, bottom = ${W_BOTTOM.toFixed(2)};
        float d = max(top - vLocal.y, 0.0);
        const float g = 4.2; const float v0 = 1.4;
        float tau = (sqrt(v0*v0 + 2.0*g*d) - v0)/g;          // time-of-flight → correct stretching
        float frac = clamp(d/(top-bottom), 0.0, 1.0);
        float ang = tau*0.32;                                  // gentle vortex twist
        vec2 xz = mat2(cos(ang), -sin(ang), sin(ang), cos(ang))*vLocal.xz;
        float s = (tau - uTime)*7.0 + uSeed;
        float streak = fbm(vec3(xz.x*7.5, s, xz.y*7.5));
        float clump  = fbm(vec3(xz.x*2.2, (tau - uTime)*2.6 + uSeed*1.7, xz.y*2.2));
        float v = streak*0.62 + clump*0.48;
        float thr = mix(0.40, 0.55, frac);
        float a = smoothstep(thr, thr + 0.2, v);
        a = mix(a, 1.0, 0.35*(1.0 - smoothstep(0.0, 0.18, frac)));   // near-solid sheet at the oculus lip
        a *= smoothstep(0.0, 0.5, vLocal.y - bottom);
        a *= 1.0 - smoothstep(top - 0.12, top, vLocal.y);
        vec3 V = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - abs(dot(V, normalize(vN))), 2.0);
        a = clamp(a*uOpacity*(0.5 + 0.9*fres), 0.0, 0.95);
        vec3 col = mix(vec3(0.62, 0.74, 0.80), vec3(1.0), smoothstep(0.45, 0.85, v));
        col *= uTint*uLight;
        if (uShow > 0.5) {
          // 360° projection mapping onto the water curtain
          float th = atan(vLocal.z, vLocal.x);
          vec3 proj;
          if (uShow < 1.5) {
            float h = fract(th/6.2831*2.0 + vLocal.y*0.035 - uTime*0.05);
            proj = 0.5 + 0.5*cos(6.2831*(h + vec3(0.0, 0.33, 0.67)));
            proj *= 0.45 + 0.55*smoothstep(-0.2, 0.8, sin(vLocal.y*0.9 + uTime*1.8));
            float petals = smoothstep(0.6, 1.0, sin(th*8.0 + sin(vLocal.y*0.3 - uTime)*2.0));
            proj += vec3(0.6, 0.5, 1.0)*petals*0.5;
          } else {
            float sp = sin(th*6.0 + vLocal.y*0.8 - uTime*1.1);
            proj = mix(vec3(1.0, 0.1, 0.08), vec3(0.12, 0.95, 0.3), smoothstep(-0.15, 0.15, sp));
            proj = mix(proj, vec3(1.0, 1.0, 0.95), smoothstep(0.85, 0.98, abs(sp))*0.35);
            float spark = step(0.97, hash(floor(vec3(xz*5.0, (tau - uTime)*4.0))));
            proj = mix(proj, vec3(1.0, 0.82, 0.35)*2.0, spark);
          }
          col = mix(vec3(0.55, 0.6, 0.65), vec3(1.0), smoothstep(0.45, 0.85, v))*proj*uLight*1.3;
        }
        gl_FragColor = vec4(col, a);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 10;
  return mesh;
}

const waterfall = new THREE.Group();
[[1.95, 0.55, 3.1], [2.18, 0.75, 7.7], [2.38, 0.85, 1.3], [2.58, 0.55, 5.9]].forEach(([r, o, s], i) => {
  const m = makeWaterShell(r, o, s);
  m.renderOrder = 10 + i;
  waterfall.add(m);
});
scene.add(waterfall);

// Impact foam on the pool
const foam = new THREE.Mesh(
  new THREE.RingGeometry(1.2, 4.6, 160, 8),
  new THREE.ShaderMaterial({
    uniforms: waterU, transparent: true, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uLight; uniform vec3 uTint; varying vec3 vP;
      ${NOISE_GLSL}
      void main(){
        float r = length(vP.xy);
        float n = fbm(vec3(vP.xy*2.4, uTime*0.9)) + 0.5*fbm(vec3(vP.xy*7.0 - r*2.0, uTime*1.7));
        float ring = exp(-pow((r - 2.45)/0.85, 2.0));
        float a = clamp(smoothstep(0.55, 0.95, n)*ring*1.3 + ring*0.25, 0.0, 0.9);
        gl_FragColor = vec4(vec3(0.95)*uTint*uLight, a);
      }`,
  })
);
foam.rotation.x = -Math.PI / 2;
foam.position.y = W_BOTTOM - 0.02;
foam.visible = false;   // impact foam now lives on the funnel wall
foam.renderOrder = 9;
scene.add(foam);

// Falling droplet streaks (motion-blurred line segments)
const G = 4.2;
const DROP_COUNT = LOW ? 1100 : 2400;
const drops = { y: new Float32Array(DROP_COUNT), v: new Float32Array(DROP_COUNT), r: new Float32Array(DROP_COUNT), vr: new Float32Array(DROP_COUNT), a: new Float32Array(DROP_COUNT) };
const rndD = mulberry32(42);
function spawnDrop(i, anywhere) {
  const y = anywhere ? W_BOTTOM + rndD() * (W_TOP - W_BOTTOM) : W_TOP - rndD() * 0.4;
  const d = W_TOP - y;
  drops.y[i] = y;
  drops.v[i] = Math.sqrt(1.4 * 1.4 + 2 * G * d) * (0.9 + rndD() * 0.2);
  drops.r[i] = 1.9 + rndD() * 0.8;
  drops.vr[i] = rndD() < 0.25 ? 0.05 + rndD() * 0.25 : rndD() * 0.04;
  drops.a[i] = rndD() * Math.PI * 2;
}
for (let i = 0; i < DROP_COUNT; i++) spawnDrop(i, true);
const dropPos = new Float32Array(DROP_COUNT * 6);
const dropGeo = new THREE.BufferGeometry();
dropGeo.setAttribute('position', new THREE.BufferAttribute(dropPos, 3));
const dropMat = new THREE.LineBasicMaterial({ color: 0xe8f4fa, transparent: true, opacity: 0.35, depthWrite: false, fog: false });
const dropLines = new THREE.LineSegments(dropGeo, dropMat);
dropLines.frustumCulled = false;
dropLines.renderOrder = 15;
scene.add(dropLines);

// Splash spray (ballistic)
const SPRAY = 900;
const spray = { p: new Float32Array(SPRAY * 3), v: new Float32Array(SPRAY * 3) };
const rndS = mulberry32(77);
function spawnSpray(i) {
  const a = rndS() * Math.PI * 2, r = 2.5 + rndS() * 0.3;
  spray.p.set([Math.cos(a) * r, W_BOTTOM + 0.1, Math.sin(a) * r], i * 3);
  const out = -1.2 + rndS() * 1.6, up = 0.6 + rndS() * 2.4;     // bounces back off the sloping wall
  spray.v.set([Math.cos(a) * out, up, Math.sin(a) * out], i * 3);
}
for (let i = 0; i < SPRAY; i++) { spawnSpray(i); const t = rndS() * 1.2; for (let k = 0; k < 3; k++) spray.p[i * 3 + k] += spray.v[i * 3 + k] * t; spray.p[i * 3 + 1] -= 0.5 * G * t * t; }
const sprayGeo = new THREE.BufferGeometry();
sprayGeo.setAttribute('position', new THREE.BufferAttribute(spray.p, 3));
const sprayMat = new THREE.PointsMaterial({ color: 0xf2f8fb, size: 0.07, map: softSpriteTex, transparent: true, opacity: 0.55, depthWrite: false });
const sprayPts = new THREE.Points(sprayGeo, sprayMat);
sprayPts.frustumCulled = false;
scene.add(sprayPts);

// Mist cloud (soft, normal blending — reads as haze rather than glowing balls)
const MIST = LOW ? 200 : 380;
const mistPos = new Float32Array(MIST * 3);
const mistSeed = new Float32Array(MIST);
const rndM = mulberry32(5);
function spawnMist(i, anywhere) {
  const a = rndM() * Math.PI * 2, r = 1.9 + rndM() * 1.4;
  mistPos.set([Math.cos(a) * r, anywhere ? -5.2 + rndM() * 8 : -5.3 + rndM() * 1.5, Math.sin(a) * r], i * 3);
  mistSeed[i] = rndM();
}
for (let i = 0; i < MIST; i++) spawnMist(i, true);
const mistGeo = new THREE.BufferGeometry();
mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPos, 3));
const mistMat = new THREE.PointsMaterial({ color: 0xeef5f8, size: 3.4, map: softSpriteTex, transparent: true, opacity: 0.07, depthWrite: false });
const mistPts = new THREE.Points(mistGeo, mistMat);
mistPts.frustumCulled = false;
mistPts.renderOrder = 20;
scene.add(mistPts);

// ------------------------------------------------------------
// 7. Forest Valley vegetation (instanced leaf cards)
// ------------------------------------------------------------
function buildVegetation(terraces) {
  const rnd = mulberry32(1234);
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const origin = new THREE.Vector3();
  const groundAt = (x, z) => {
    origin.set(x, 40, z); ray.set(origin, down);
    const h = ray.intersectObjects(terraces, false);
    return h.length ? h[0].point.y : null;
  };
  const viaductZ = (x) => -(7.2 + 0.012 * x * x);
  const ceilingAt = (x, z) => {
    const r = Math.hypot(x, z);
    let c = 11 + (30 - r) * 0.55;                       // conservative dome clearance
    if (Math.abs(z - viaductZ(x)) < 2.6 && Math.abs(x) < PORTAL_X + 1) c = Math.min(c, viaductTopY - 1.2);
    for (const sg of bridgeSegments()) if (distToSeg(x, z, ...sg) < 2.0) c = Math.min(c, BRIDGE.y - 0.6);
    return c;
  };

  const camClear = [[0, 16.2, 4.5], [4.2, 7.6, 3.0], [-12.5, 3.2, 4.0], [XMAS_TREE.x, XMAS_TREE.z, 2.6]];
  const blocked = (x, z, pad = 0) => camClear.some(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) < cr + pad);

  const palette = [0x2f5a1e, 0x3e6b25, 0x4f7d2a, 0x5b8a2f, 0x6e9a35, 0x2a4f2a, 0x37653a, 0x7ea83c, 0x46703a, 0x9aa64a];
  const accents = [0x8a3b4a, 0x6b4a7a, 0xb8873a, 0xa04a3a];
  const leaves = [], trunks = [], fronds = [];
  const tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpC = new THREE.Color();

  const pushLeaf = (x, y, z, s, col) => {
    tmpE.set(rnd() * Math.PI * 2, rnd() * Math.PI * 2, rnd() * Math.PI * 2);
    tmpQ.setFromEuler(tmpE);
    leaves.push({ p: new THREE.Vector3(x, y, z), q: tmpQ.clone(), s, c: col });
  };
  const jitter = (hex, amt) => {
    tmpC.setHex(hex); const hsl = {}; tmpC.getHSL(hsl);
    return new THREE.Color().setHSL(hsl.h + (rnd() - 0.5) * 0.03, hsl.s * (0.85 + rnd() * 0.3), hsl.l * (1 - amt / 2 + rnd() * amt));
  };

  // Shrubs / ground cover
  const R0 = 7.4, R1 = 27.0;
  for (let i = 0; i < Math.round(1300 * VEG); i++) {
    const r = Math.sqrt(rnd() * (R1 * R1 - R0 * R0) + R0 * R0), a = rnd() * Math.PI * 2;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (blocked(x, z, -1.5)) continue;
    const R = 0.45 + rnd() * 1.1;
    if (onTrail(x, z, R * 0.75)) continue;
    const y = groundAt(x, z); if (y === null) continue;
    if (Math.abs(z - viaductZ(x)) < 1.3 + R && Math.abs(x) < PORTAL_X + 0.5 && y + R * 0.9 > viaductTopY - 1.0) continue;   // keep the train's path clear
    const base = rnd() < 0.06 ? accents[(rnd() * accents.length) | 0] : palette[(rnd() * palette.length) | 0];
    const n = Math.round(12 + R * 20);
    for (let k = 0; k < n; k++) {
      const u = Math.cbrt(rnd()), th = rnd() * Math.PI * 2, ph = Math.acos(rnd());
      const dx = Math.sin(ph) * Math.cos(th) * u * R, dz = Math.sin(ph) * Math.sin(th) * u * R, dy = Math.cos(ph) * u * R * 0.8;
      pushLeaf(x + dx, y + dy + 0.1, z + dz, (0.45 + rnd() * 0.35) * (0.8 + R * 0.25), jitter(base, 0.35));
    }
  }

  // Broadleaf trees
  for (let i = 0; i < Math.round(110 * VEG); i++) {
    const r = 8.5 + rnd() * 14, a = rnd() * Math.PI * 2;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (blocked(x, z, 1.5) || onTrail(x, z, 1.2)) continue;
    const y = groundAt(x, z); if (y === null) continue;
    const cr = 1.2 + rnd() * 1.3;
    let h = 2.6 + rnd() * 4.2;
    const ceil = ceilingAt(x, z);
    h = Math.min(h, ceil - y - cr * 0.9);
    if (h < 1.6) continue;
    const lean = new THREE.Euler((rnd() - 0.5) * 0.12, 0, (rnd() - 0.5) * 0.12);
    const tr = 0.09 + rnd() * 0.08;
    trunks.push({ p: new THREE.Vector3(x, y + h / 2, z), q: new THREE.Quaternion().setFromEuler(lean), s: new THREE.Vector3(tr, h, tr) });
    const top = new THREE.Vector3(0, h / 2, 0).applyEuler(lean).add(new THREE.Vector3(x, y + h / 2, z));
    canopies.push({ c: top.clone(), r: cr, base: y, x, z });
    const base = palette[(rnd() * 7) | 0];
    const n = Math.round(70 + cr * 25);
    for (let k = 0; k < n; k++) {
      const u = Math.cbrt(rnd()), th = rnd() * Math.PI * 2, ph = Math.acos(2 * rnd() - 1);
      pushLeaf(top.x + Math.sin(ph) * Math.cos(th) * u * cr, top.y + Math.cos(ph) * u * cr * 0.6, top.z + Math.sin(ph) * Math.sin(th) * u * cr,
        0.6 + rnd() * 0.4, jitter(base, 0.4));
    }
  }

  // Palms
  for (let i = 0; i < 34; i++) {
    const r = 8 + rnd() * 13, a = rnd() * Math.PI * 2;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (blocked(x, z, 2.5) || onTrail(x, z, 0.8)) continue;
    const y = groundAt(x, z); if (y === null) continue;
    let h = 4 + rnd() * 3.5;
    h = Math.min(h, ceilingAt(x, z) - y - 1.6);
    if (h < 2.5) continue;
    const tr = 0.1 + rnd() * 0.04;
    trunks.push({ p: new THREE.Vector3(x, y + h / 2, z), q: new THREE.Quaternion(), s: new THREE.Vector3(tr, h, tr) });
    palms.push({ x, z, base: y, h, tr });
    const nf = 11 + ((rnd() * 5) | 0);
    for (let k = 0; k < nf; k++) {
      const yaw = (k / nf) * Math.PI * 2 + rnd() * 0.3;
      const pitch = 0.5 + rnd() * 1.1;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
      fronds.push({ p: new THREE.Vector3(x, y + h, z), q, s: new THREE.Vector3(0.9 + rnd() * 0.3, 2.2 + rnd() * 0.9, 1), c: jitter(0x4f7d2a, 0.3) });
    }
  }

  // Trailing plants cascading down each terrace's inner retaining wall
  const vtx = new THREE.Vector3();
  const VEG_K = typeof VEG === 'number' ? VEG : 1;
  for (const t of terraces) {
    const pos = t.geometry.attributes.position;
    let topY = -Infinity;
    for (let i = 0; i < pos.count; i++) topY = Math.max(topY, vtx.fromBufferAttribute(pos, i).applyMatrix4(t.matrixWorld).y);
    let rIn = Infinity;
    for (let i = 0; i < pos.count; i++) {
      vtx.fromBufferAttribute(pos, i).applyMatrix4(t.matrixWorld);
      if (vtx.y > topY - 0.05) rIn = Math.min(rIn, Math.hypot(vtx.x, vtx.z));
    }
    const wallH = Math.min(topY, 3.2);
    const steps = Math.round(rIn * Math.PI * 2 / (0.42 / Math.sqrt(VEG_K)));
    const wallRay = new THREE.Raycaster(), wd = new THREE.Vector3(0, -1, 0), wo = new THREE.Vector3();
    const wallR = (a) => {           // find where this terrace's top actually starts at angle a
      for (let r = rIn - 0.05; r < rIn + 2.5; r += 0.08) {
        wo.set(Math.cos(a) * r, topY + 2, Math.sin(a) * r); wallRay.set(wo, wd);
        const h = wallRay.intersectObject(t, false)[0];
        if (h && Math.abs(h.point.y - topY) < 0.05) return r;
      }
      return rIn;
    };
    for (let k = 0; k < steps; k++) {
      if (rnd() < 0.08) continue;
      const a = (k / steps) * Math.PI * 2 + rnd() * 0.05;
      const rw = wallR(a);
      const drop = wallH * (0.4 + rnd() * 0.6);
      const base = palette[(rnd() * palette.length) | 0];
      const n = Math.round(6 + drop * 7);
      for (let j = 0; j < n; j++) {
        const f = j / n;
        const rr = rw - 0.08 - rnd() * 0.22 - Math.sin(f * Math.PI) * 0.12;
        const aa = a + (rnd() - 0.5) * 0.04;
        pushLeaf(Math.cos(aa) * rr, topY + 0.15 - f * drop, Math.sin(aa) * rr, 0.35 + rnd() * 0.25, jitter(base, 0.35));
      }
    }
    // living wall: ferns and climbers rooted all over the wall face, like the planted terraces at Jewel
    const clusters = Math.round((2 * Math.PI * rIn * wallH) / 0.5 * VEG_K);
    for (let q = 0; q < clusters; q++) {
      const a = rnd() * Math.PI * 2, rw = wallR(a);
      const y = topY - wallH + 0.15 + rnd() * (wallH - 0.25);
      const base = palette[(rnd() * palette.length) | 0];
      const n = 5 + ((rnd() * 5) | 0);
      for (let j = 0; j < n; j++) {
        const aa = a + (rnd() - 0.5) * 0.06 / Math.max(1, rw / 10);
        const rr = rw - 0.05 - rnd() * 0.18;
        pushLeaf(Math.cos(aa) * rr, y + (rnd() - 0.5) * 0.45, Math.sin(aa) * rr, 0.3 + rnd() * 0.22, jitter(base, 0.4));
      }
    }
  }

  const m4 = new THREE.Matrix4(), sv = new THREE.Vector3();

  // leaf instanced mesh
  const leafGeo = new THREE.PlaneGeometry(1, 1);
  const leafMat = new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.65, metalness: 0 });
  const leafMesh = new THREE.InstancedMesh(leafGeo, leafMat, leaves.length);
  leaves.forEach((L, i) => { m4.compose(L.p, L.q, sv.setScalar(L.s)); leafMesh.setMatrixAt(i, m4); leafMesh.setColorAt(i, L.c); });
  leafMesh.castShadow = leafMesh.receiveShadow = true;
  leafMesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafTex, alphaTest: 0.45 });

  const frondGeo = new THREE.PlaneGeometry(1, 1); frondGeo.translate(0, 0.5, 0);
  const frondMat = new THREE.MeshStandardMaterial({ map: frondTex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.6 });
  const frondMesh = new THREE.InstancedMesh(frondGeo, frondMat, fronds.length);
  fronds.forEach((F, i) => { m4.compose(F.p, F.q, F.s); frondMesh.setMatrixAt(i, m4); frondMesh.setColorAt(i, F.c); });
  frondMesh.castShadow = frondMesh.receiveShadow = true;
  frondMesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: frondTex, alphaTest: 0.4 });

  const trunkGeo = new THREE.CylinderGeometry(0.7, 1, 1, 8, 1);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b4d40, roughness: 0.95 });
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, trunks.length);
  trunks.forEach((T, i) => { m4.compose(T.p, T.q, T.s); trunkMesh.setMatrixAt(i, m4); });
  trunkMesh.castShadow = trunkMesh.receiveShadow = true;

  scene.add(leafMesh, frondMesh, trunkMesh);
  console.log(`Vegetation: ${leaves.length} leaf cards, ${fronds.length} fronds, ${trunks.length} trunks`);
}


// ------------------------------------------------------------
// 7b. Christmas season dressing (visible only in Christmas mode)
// ------------------------------------------------------------
const xmasGroup = new THREE.Group();
xmasGroup.visible = false;
scene.add(xmasGroup);

const twinkleU = {
  uTime: waterU.uTime,
  uScale: { value: window.innerHeight * renderer.getPixelRatio() * 0.5 },
  uIntensity: { value: 3.0 },
};
function makeBulbs(points, colors, size) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const ph = new Float32Array(points.length / 3);
  for (let i = 0; i < ph.length; i++) ph[i] = Math.random();
  geo.setAttribute('phase', new THREE.BufferAttribute(ph, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...twinkleU, uSize: { value: size } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    vertexShader: /* glsl */`
      attribute vec3 color; attribute float phase;
      uniform float uTime, uSize, uScale; varying vec3 vC; varying float vA;
      void main(){
        vC = color;
        vA = 0.55 + 0.45*sin(uTime*(1.2 + phase*2.2) + phase*40.0);
        vec4 mv = modelViewMatrix*vec4(position, 1.0);
        gl_PointSize = min(uSize*uScale/max(-mv.z, 0.1), 9.0);
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uIntensity; varying vec3 vC; varying float vA;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float core = smoothstep(0.5, 0.0, d);
        core = core*core;
        gl_FragColor = vec4(vC*vA*uIntensity, core);
      }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return pts;
}

function groundAtXZ(x, z) {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, 40, z), new THREE.Vector3(0, -1, 0));
  const h = ray.intersectObjects(terraceMeshes, false);
  return h.length ? h[0].point.y : 0;
}

const WARM = [1.0, 0.78, 0.45];
const BULB_COLS = [WARM, WARM, WARM, [1.0, 0.18, 0.15], [0.2, 0.9, 0.35], [1.0, 0.65, 0.15], [0.35, 0.55, 1.0]];
const pick = (rnd, arr) => arr[(rnd() * arr.length) | 0];

let snowGeo = null, snowPos = null, snowVel = null;
const SNOW = LOW ? 1800 : 4000;

function buildChristmas() {
  const rnd = mulberry32(2512);
  const P = [], C = [];
  const bulb = (x, y, z, col) => { P.push(x, y, z); C.push(...col); };

  // Fairy lights spiralling around tree canopies (warm white) and up palm trunks
  for (const t of canopies) {
    const turns = 5 + rnd() * 3, n = Math.round(t.r * 45);
    const multi = rnd() < 0.25;
    for (let i = 0; i < n; i++) {
      const f = i / n, a = f * turns * Math.PI * 2;
      const yy = t.c.y + t.r * 0.6 * (1 - 2 * f);
      const rr = t.r * Math.sqrt(Math.max(0.05, 1 - Math.pow(1 - 2 * f, 2))) * 0.95;
      bulb(t.c.x + Math.cos(a) * rr, yy, t.c.z + Math.sin(a) * rr, multi ? pick(rnd, BULB_COLS) : WARM);
    }
  }
  for (const p of palms) {
    const n = Math.round(p.h * 12);
    for (let i = 0; i < n; i++) {
      const f = i / n, a = f * p.h * 5;
      bulb(p.x + Math.cos(a) * (p.tr + 0.05), p.base + 0.3 + f * (p.h - 0.4), p.z + Math.sin(a) * (p.tr + 0.05), WARM);
    }
  }

  // Bulb strings swagged along every terrace edge
  const vtx = new THREE.Vector3();
  for (const t of terraceMeshes) {
    const pos = t.geometry.attributes.position;
    let topY = -Infinity, rIn = Infinity;
    for (let i = 0; i < pos.count; i++) topY = Math.max(topY, vtx.fromBufferAttribute(pos, i).applyMatrix4(t.matrixWorld).y);
    for (let i = 0; i < pos.count; i++) {
      vtx.fromBufferAttribute(pos, i).applyMatrix4(t.matrixWorld);
      if (vtx.y > topY - 0.05) rIn = Math.min(rIn, Math.hypot(vtx.x, vtx.z));
    }
    const n = Math.round(rIn * Math.PI * 2 / 0.22), swag = 14;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sag = Math.sin(((i % swag) / swag) * Math.PI) * 0.35;
      const col = BULB_COLS[(i >> 1) % BULB_COLS.length];
      bulb(Math.cos(a) * (rIn - 0.35), topY + 0.45 - sag, Math.sin(a) * (rIn - 0.35), col);
    }
  }

  // Skytrain viaduct railings + oculus rim
  for (let x = -PORTAL_X + 0.3; x <= PORTAL_X - 0.3; x += 0.25) {
    const zc = -(7.2 + 0.012 * x * x);
    for (const off of [-0.95, 0.95]) bulb(x, viaductTopY + 0.08, zc + off, WARM);
  }
  for (let i = 0; i < 260; i++) {
    const a = (i / 260) * Math.PI * 2;
    bulb(Math.cos(a) * 3.25, 17.15, Math.sin(a) * 3.25, i % 4 === 0 ? [1, 0.2, 0.15] : WARM);
  }
  xmasGroup.add(makeBulbs(P, C, 0.16));

  // ---- Giant Christmas tree ----
  const gx = XMAS_TREE.x, gz = XMAS_TREE.z, gy = groundAtXZ(gx, gz);
  const H = 6.4, R = 2.3;
  const needleTex = canvasTex(128, 128, (g, w, h) => {
    const r = mulberry32(31); g.clearRect(0, 0, w, h);
    for (let i = 0; i < 160; i++) {
      const x = r() * w, y = r() * h, a = -Math.PI / 2 + (r() - 0.5) * 1.4, L = 18 + r() * 22;
      g.strokeStyle = `hsl(${120 + r() * 25}, ${30 + r() * 25}%, ${35 + r() * 30}%)`;
      g.lineWidth = 2 + r() * 1.5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L); g.stroke();
    }
  });
  const cards = [];
  const tq = new THREE.Quaternion(), te = new THREE.Euler();
  for (let i = 0; i < 4200; i++) {
    const f = Math.pow(rnd(), 0.8);                     // more needles near the bottom
    const yy = 0.5 + f * (H - 0.5);
    const tierR = R * (1 - (yy - 0.5) / (H - 0.2)) * (0.92 + 0.12 * Math.sin(yy * 4.5));
    const a = rnd() * Math.PI * 2, rr = tierR * Math.sqrt(0.35 + 0.65 * rnd());
    te.set((rnd() - 0.5) * 0.8, a, 0.9 + (rnd() - 0.5) * 0.6, 'YXZ');
    cards.push({ p: new THREE.Vector3(gx + Math.cos(a) * rr, gy + yy - rr * 0.15, gz + Math.sin(a) * rr), q: tq.setFromEuler(te).clone(), s: 0.35 + rnd() * 0.25 });
  }
  const tm = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1),
    new THREE.MeshStandardMaterial({ map: needleTex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.8, color: 0x1f4a2a }), cards.length);
  const m4 = new THREE.Matrix4(), sv = new THREE.Vector3();
  cards.forEach((c, i) => { m4.compose(c.p, c.q, sv.setScalar(c.s)); tm.setMatrixAt(i, m4); });
  tm.castShadow = tm.receiveShadow = true;
  xmasGroup.add(tm);

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.2, 10), new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 0.9 }));
  trunk.position.set(gx, gy + 0.6, gz); xmasGroup.add(trunk);

  // Baubles
  const baubleCols = [0xb3121f, 0xd4a017, 0xc9ccd1, 0x0f5a8a, 0xb3121f, 0xd4a017];
  const bm = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 16, 12),
    new THREE.MeshPhysicalMaterial({ metalness: 0.85, roughness: 0.15, clearcoat: 1 }), 150);
  const bc = new THREE.Color();
  for (let i = 0; i < 150; i++) {
    const yy = 0.7 + rnd() * (H - 1.2), tierR = R * (1 - (yy - 0.5) / (H - 0.2)) * 0.95, a = rnd() * Math.PI * 2;
    m4.makeTranslation(gx + Math.cos(a) * tierR, gy + yy - tierR * 0.15, gz + Math.sin(a) * tierR);
    m4.scale(sv.setScalar(0.8 + rnd() * 0.7));
    bm.setMatrixAt(i, m4); bm.setColorAt(i, bc.setHex(pick(rnd, baubleCols)));
  }
  xmasGroup.add(bm);

  // Tree lights
  const TP = [], TC = [];
  for (let i = 0; i < 700; i++) {
    const f = i / 700, yy = 0.6 + f * (H - 0.8), a = f * 26 * Math.PI;
    const tierR = R * (1 - (yy - 0.5) / (H - 0.2)) * 0.98 + 0.05;
    TP.push(gx + Math.cos(a) * tierR, gy + yy - tierR * 0.15, gz + Math.sin(a) * tierR);
    TC.push(...WARM);
  }
  xmasGroup.add(makeBulbs(TP, TC, 0.13));

  // Star topper
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i / 10) * Math.PI * 2, r = i % 2 ? 0.17 : 0.42;
    i ? star.lineTo(Math.cos(a) * r, Math.sin(a) * r) : star.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const starGeo = new THREE.ExtrudeGeometry(star, { depth: 0.08, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 });
  starGeo.center();
  const starMesh = new THREE.Mesh(starGeo, new THREE.MeshStandardMaterial({ color: 0xffd36b, emissive: 0xffc040, emissiveIntensity: 3.5, metalness: 0.6, roughness: 0.3 }));
  starMesh.position.set(gx, gy + H + 0.25, gz);
  starMesh.name = 'XmasStar';
  xmasGroup.add(starMesh);
  const starLight = new THREE.PointLight(0xffc870, 6, 9, 1.6);
  starLight.name = 'XmasStarLight';
  starLight.position.copy(starMesh.position);
  xmasGroup.add(starLight);
  const treeGlow = new THREE.PointLight(0xffb060, 10, 8, 1.6);
  treeGlow.position.set(gx, gy + 2.5, gz + 2.2);
  xmasGroup.add(treeGlow);

  // Presents
  const giftCols = [0xb3121f, 0x1d6b3a, 0xd4a017, 0xe8e2d6, 0x1a4f8a];
  for (let i = 0; i < 9; i++) {
    const w = 0.35 + rnd() * 0.35, h = 0.25 + rnd() * 0.3, a = rnd() * Math.PI * 2, rr = 0.6 + rnd() * 1.2;
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * (0.8 + rnd() * 0.4)),
      new THREE.MeshStandardMaterial({ color: pick(rnd, giftCols), roughness: 0.55 }));
    box.position.set(gx + Math.cos(a) * rr, gy + h / 2, gz + Math.sin(a) * rr);
    box.rotation.y = rnd() * Math.PI;
    box.castShadow = box.receiveShadow = true;
    const ribbon = new THREE.Mesh(new THREE.BoxGeometry(w * 1.01, h * 1.01, 0.05), new THREE.MeshStandardMaterial({ color: 0xd4a017, metalness: 0.6, roughness: 0.3 }));
    box.add(ribbon);
    xmasGroup.add(box);
  }

  // Snow drifting down through the dome
  snowPos = new Float32Array(SNOW * 3); snowVel = new Float32Array(SNOW);
  for (let i = 0; i < SNOW; i++) {
    const r = Math.sqrt(rnd()) * 26, a = rnd() * Math.PI * 2;
    snowPos.set([Math.cos(a) * r, rnd() * 24, Math.sin(a) * r], i * 3);
    snowVel[i] = 0.35 + rnd() * 0.45;
  }
  snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.09, map: softSpriteTex, transparent: true, opacity: 0.9, depthWrite: false }));
  snow.frustumCulled = false;
  xmasGroup.add(snow);
}


// ------------------------------------------------------------
// 7c. Changi Airport Skytrain — Mitsubishi Crystal Mover (2-car)
// ------------------------------------------------------------
const TR = { L: 5.0, W: 1.25, H: 1.5, gap: 0.24, bs: 0.16, bt: 0.4 };
const trainGroup = new THREE.Group();
scene.add(trainGroup);
const trainCars = [];
const trainClip = [new THREE.Plane(new THREE.Vector3(-1, 0, 0), PORTAL_X), new THREE.Plane(new THREE.Vector3(1, 0, 0), PORTAL_X)];
const TM = {
  body: new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.25, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.06 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x071014, metalness: 0.0, roughness: 0.02, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.2, reflectivity: 0.9, emissive: 0xfff0d6, emissiveIntensity: 0 }),
  frame: new THREE.MeshStandardMaterial({ color: 0x8d949a, metalness: 0.6, roughness: 0.35 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1d2024, metalness: 0.3, roughness: 0.7 }),
  tyre: new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 }),
  roof: new THREE.MeshStandardMaterial({ color: 0xc9cdd0, metalness: 0.3, roughness: 0.5 }),
};
Object.values(TM).forEach((m) => { m.clippingPlanes = trainClip; });
renderer.localClippingEnabled = true;

function carBodyGeometry() {
  const { L, W, H, bs, bt } = TR;
  const w = W - 2 * bs, h = H - 2 * bs, r = 0.2;
  const sh = new THREE.Shape();
  const x0 = -w / 2, y0 = bs;
  sh.moveTo(x0 + r, y0); sh.lineTo(x0 + w - r, y0); sh.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + r);
  sh.lineTo(x0 + w, y0 + h - r * 1.6); sh.quadraticCurveTo(x0 + w, y0 + h, x0 + w - r * 1.6, y0 + h);
  sh.lineTo(x0 + r * 1.6, y0 + h); sh.quadraticCurveTo(x0, y0 + h, x0, y0 + h - r * 1.6);
  sh.lineTo(x0, y0 + r); sh.quadraticCurveTo(x0, y0, x0 + r, y0);
  const depth = L - 2 * bt;
  const g = new THREE.ExtrudeGeometry(sh, { depth, steps: 24, bevelEnabled: true, bevelThickness: bt, bevelSize: bs, bevelSegments: 10, curveSegments: 10 });
  g.translate(0, 0, -depth / 2);
  g.rotateY(Math.PI / 2);                       // length along +x
  // Paint: white body, wrap-around dark windscreen on the noses, grey skirt, thin blue-grey belt line
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3);
  const white = new THREE.Color(0xeef1f3), glass = new THREE.Color(0x0e171c), skirt = new THREE.Color(0x6f777d), belt = new THREE.Color(0x3d5a73);
  const nose = depth / 2 - 0.02;
  for (let i = 0; i < pos.count; i++) {
    const x = Math.abs(pos.getX(i)), y = pos.getY(i);
    let c = white;
    if (y < 0.24) c = skirt;
    else if (y > 0.4 && y < 0.47) c = belt;
    if (x > nose && y > 0.58 && y < 1.32) c = glass;
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

function trainBulbs(points, colors) {          // twinkling bulbs that respect the tunnel clipping
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const ph = new Float32Array(points.length / 3); for (let i = 0; i < ph.length; i++) ph[i] = Math.random();
  geo.setAttribute('phase', new THREE.BufferAttribute(ph, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...twinkleU, uSize: { value: 0.17 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    clipping: true, clippingPlanes: trainClip,
    vertexShader: `#include <clipping_planes_pars_vertex>
      attribute vec3 color; attribute float phase; uniform float uTime, uSize, uScale; varying vec3 vC; varying float vA;
      void main(){
        vC = color; vA = 0.6 + 0.4*sin(uTime*(2.0 + phase*3.0) + phase*40.0);
        vec4 mvPosition = modelViewMatrix*vec4(position, 1.0);
        gl_PointSize = min(uSize*uScale/max(-mvPosition.z, 0.1), 10.0);
        gl_Position = projectionMatrix*mvPosition;
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: `#include <clipping_planes_pars_fragment>
      uniform float uIntensity; varying vec3 vC; varying float vA;
      void main(){
        #include <clipping_planes_fragment>
        float d = length(gl_PointCoord - 0.5); float c = smoothstep(0.5, 0.0, d); c *= c;
        gl_FragColor = vec4(vC*vA*uIntensity, c);
      }`,
  });
  const p = new THREE.Points(geo, mat); p.frustumCulled = false; return p;
}
function buildCar(bodyGeo) {
  const { L, W } = TR;
  const car = new THREE.Group();
  const body = new THREE.Mesh(bodyGeo, TM.body);
  body.position.y = 0.32;
  car.add(body);
  const add = (geo, mat, x, y, z, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = shadow; car.add(m); return m; };
  const zs = W / 2 + 0.004;
  for (const s of [-1, 1]) {
    // side windows
    for (const [x, w] of [[0, 1.25], [-1.78, 0.5], [1.78, 0.5]]) add(new THREE.BoxGeometry(w, 0.6, 0.02), TM.glass, x, 0.32 + 0.98, s * zs, false);
    // double sliding doors with frames and centre seam
    for (const x of [-1.02, 1.02]) {
      add(new THREE.BoxGeometry(0.8, 1.22, 0.012), TM.frame, x, 0.32 + 0.78, s * (zs - 0.002), false);
      add(new THREE.BoxGeometry(0.72, 1.12, 0.022), TM.glass, x, 0.32 + 0.8, s * zs, false);
      add(new THREE.BoxGeometry(0.02, 1.12, 0.03), TM.frame, x, 0.32 + 0.8, s * zs, false);
    }
  }
  // roof HVAC pod
  add(new THREE.BoxGeometry(2.4, 0.14, 0.78), TM.roof, 0, 0.32 + TR.H + 0.05, 0);
  // bogies: frame, 4 rubber tyres, side guide wheels
  const tyreGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.13, 18); tyreGeo.rotateX(Math.PI / 2);
  const guideGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.07, 14);
  for (const bx of [-1.55, 1.55]) {
    add(new THREE.BoxGeometry(1.15, 0.16, 0.9), TM.dark, bx, 0.24, 0);
    for (const tx of [-0.38, 0.38]) for (const tz of [-0.44, 0.44]) add(tyreGeo, TM.tyre, bx + tx, 0.2, tz);
    for (const gx of [-0.42, 0.42]) for (const gz of [-1, 1]) add(guideGeo, TM.tyre, bx + gx, 0.24, gz * 0.58);
  }
  // side skirts that hide most of the running gear, as on the real cars
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(TR.L - 1.2, 0.2, 0.04), TM.frame, 0, 0.22, s * (W / 2 - 0.1));
  // under-floor equipment boxes
  add(new THREE.BoxGeometry(1.4, 0.18, 0.85), TM.dark, 0, 0.27, 0);
  // head/tail light clusters on each nose (colours set per direction)
  const lamps = { pos: [], neg: [] };
  for (const end of [1, -1]) for (const z of [-0.42, 0.42]) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffffff, emissiveIntensity: 2, clippingPlanes: trainClip });
    const lamp = add(new THREE.SphereGeometry(0.055, 12, 8), mat, end * (L / 2 - 0.06), 0.32 + 0.42, z, false);
    lamps[end > 0 ? 'pos' : 'neg'].push(lamp);
  }
  car.userData.lamps = lamps;
  // ---- Christmas dressing (shown only in 圣诞 mode) ----
  const deco = new THREE.Group(); deco.visible = false; car.add(deco);
  const topY = 0.32 + 1.66, winY = 0.32 + 0.64;
  const BP = [], BC = [];
  const cols = [[1, 0.78, 0.45], [1, 0.2, 0.15], [0.25, 0.95, 0.4], [1, 0.7, 0.2], [0.45, 0.6, 1]];
  let ci = 0;
  for (const sd of [-1, 1]) for (let x = -L / 2 + 0.35; x <= L / 2 - 0.35; x += 0.11) {
    BP.push(x, topY - 0.05, sd * (W / 2 + 0.01)); BC.push(...cols[ci++ % cols.length]);
    BP.push(x, winY, sd * (W / 2 + 0.012)); BC.push(...cols[(ci + 2) % cols.length]);
  }
  deco.add(trainBulbs(BP, BC));
  const garMat = new THREE.MeshStandardMaterial({ color: 0x1f5a2c, roughness: 0.9, clippingPlanes: trainClip });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xb3121f, metalness: 0.6, roughness: 0.25, clippingPlanes: trainClip });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xd4a017, metalness: 0.8, roughness: 0.25, clippingPlanes: trainClip });
  for (const sd of [-1, 1]) {
    const pts = [];
    for (let x = -L / 2 + 0.3; x <= L / 2 - 0.3; x += 0.2) pts.push(new THREE.Vector3(x, topY - 0.04 * Math.abs(Math.sin(x * 2.4)), sd * (W / 2 + 0.02)));
    deco.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.032, 6), garMat));
    let k = 0;
    for (let x = -L / 2 + 0.5; x <= L / 2 - 0.5; x += 0.5) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), k++ % 2 ? redMat : goldMat);
      b.position.set(x, topY - 0.07, sd * (W / 2 + 0.03)); deco.add(b);
    }
  }
  for (const e of [-1, 1]) {                                   // wreath with a red bow on each nose
    const w = new THREE.Group();
    w.add(new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.05, 10, 24), garMat));
    const bow = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.06, 0.03), redMat); bow.position.y = -0.16; w.add(bow);
    for (let j = 0; j < 6; j++) { const a = (j / 6) * Math.PI * 2; const b = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), j % 2 ? redMat : goldMat); b.position.set(Math.cos(a) * 0.16, Math.sin(a) * 0.16, 0.045); w.add(b); }
    w.position.set(e * (L / 2 - 0.03), 0.32 + 0.4, 0); w.rotation.y = Math.PI / 2;
    deco.add(w);
  }
  car.userData.deco = deco;

  car.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
  body.castShadow = true;
  return car;
}

function buildSkytrain() {
  const bodyGeo = carBodyGeometry();
  for (let i = 0; i < 2; i++) { const c = buildCar(bodyGeo); trainCars.push(c); trainGroup.add(c); }
  // gangway bellows between the two cars
  const gang = new THREE.Mesh(new THREE.BoxGeometry(TR.gap + 0.12, TR.H * 0.78, TR.W * 0.72), TM.dark);
  gang.name = 'Gangway';
  trainGroup.add(gang);

  // Guideway details: side guide/power rails and running pads along the viaduct curve
  const zc = (x) => -(7.2 + 0.012 * x * x);
  const railPath = (off, y) => new THREE.CatmullRomCurve3(Array.from({ length: 38 }, (_, k) => { const x = -PORTAL_X + k * (2 * PORTAL_X / 37); return new THREE.Vector3(x, y, zc(x) + off); }));
  const railMat = new THREE.MeshStandardMaterial({ color: 0x6d7479, metalness: 0.8, roughness: 0.35 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0x55585b, roughness: 0.8 });
  for (const off of [-0.74, 0.74]) {
    const rail = new THREE.Mesh(new THREE.TubeGeometry(railPath(off, viaductTopY + 0.26, 0), 260, 0.05, 6), railMat);
    rail.castShadow = true; scene.add(rail);
    // rail support posts
    for (let x = -PORTAL_X + 0.5; x <= PORTAL_X - 0.5; x += 1.5) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.26, 0.06), railMat);
      post.position.set(x, viaductTopY + 0.13, zc(x) + off); scene.add(post);
    }
  }
  // Tunnel portals where the guideway disappears into the upper terraces
  const portalMat = new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 1 });
  for (const sx of [-1, 1]) {
    const x = sx * PORTAL_X, slope = -0.024 * x;
    const portal = new THREE.Group();
    const hole = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.5, 2.3), portalMat);
    hole.position.set(sx * 0.25, 1.25, 0); portal.add(hole);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.25, 2.9, 2.9), M.concrete);
    frame.position.set(sx * 0.42, 1.35, 0); portal.add(frame);
    portal.position.set(x, viaductTopY, zc(x)); portal.rotation.y = -Math.atan(slope);
    scene.add(portal);
  }
  for (const off of [-0.44, 0.44]) {
    const pts = railPath(off, viaductTopY + 0.012).getPoints(260);
    const geo = new THREE.BufferGeometry();
    const v = [], idx = [];
    pts.forEach((p, k) => { v.push(p.x, p.y, p.z - 0.11, p.x, p.y, p.z + 0.11); if (k) idx.push(2 * k - 2, 2 * k - 1, 2 * k, 2 * k - 1, 2 * k + 1, 2 * k); });
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const pad = new THREE.Mesh(geo, padMat); pad.material.side = THREE.DoubleSide; pad.receiveShadow = true; scene.add(pad);
  }
}

// Service pattern: a 2-car train crosses the valley at ~45 km/h, pauses out of sight, returns the other way
const trainState = { x: -34, dir: 1, wait: 0 };
const TRAIN_SPEED = 5.2;

function updateSkytrain(dt) {
  if (!trainCars.length) return;
  if (trainState.wait > 0) { trainState.wait -= dt; }
  else {
    trainState.x += trainState.dir * TRAIN_SPEED * dt;
    if (Math.abs(trainState.x) > 38) { trainState.dir *= -1; trainState.wait = 7; trainState.x = Math.sign(trainState.x) * 38; }
  }
  const zc = (x) => -(7.2 + 0.012 * x * x);
  const centres = [];
  trainCars.forEach((car, i) => {
    const cx = trainState.x - trainState.dir * (TR.L / 2 + i * (TR.L + TR.gap));
    const slope = -0.024 * cx;
    car.position.set(cx, viaductTopY, zc(cx));
    car.rotation.set(0, -Math.atan(slope), 0);
    car.visible = Math.abs(cx) < PORTAL_X + TR.L / 2;
    centres.push(cx);
    // leading nose → white headlights, trailing nose → red tail lights
    const lead = trainState.dir > 0 ? 'pos' : 'neg', trail = trainState.dir > 0 ? 'neg' : 'pos';
    const isLeadCar = i === 0, isTailCar = i === trainCars.length - 1;
    car.userData.lamps[lead].forEach((l) => { l.visible = isLeadCar; l.material.emissive.setHex(0xfff6e0); });
    car.userData.lamps[trail].forEach((l) => { l.visible = isTailCar; l.material.emissive.setHex(0xff2a1a); });
  });
  const gang = trainGroup.getObjectByName('Gangway');
  const gx = (centres[0] + centres[1]) / 2;
  gang.position.set(gx, viaductTopY + 0.32 + TR.H * 0.5, zc(gx));
  gang.rotation.y = -Math.atan(-0.024 * gx);
  gang.visible = Math.abs(gx) < PORTAL_X;
}


// ------------------------------------------------------------
// 7d. Real-world details: acrylic funnel & 7-storey shaft, Canopy Bridge, nature trails, visitors
// ------------------------------------------------------------
const acrylicMat = new THREE.MeshPhysicalMaterial({
  color: 0xdff2f5, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.2,
  envMapIntensity: 1.6, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false,
});
const balGlassMat = new THREE.MeshPhysicalMaterial({
  color: 0xcfe6ea, roughness: 0.02, transparent: true, opacity: 0.16, envMapIntensity: 1.5, side: THREE.DoubleSide, depthWrite: false,
});
const steelLight = new THREE.MeshStandardMaterial({ color: 0xb9bec2, metalness: 0.75, roughness: 0.3 });

// Acrylic funnel radius at height y: an upper cone (24 panels) from the L1 floor edge, then a steeper lower cone (16 panels) to B2
const FUNNEL = [[6.56, 0.02], [6.2, -0.3], [3.05, -4.3], [1.55, B2_Y]];
function funnelR(y) {
  for (let i = 0; i < FUNNEL.length - 1; i++) {
    const [r0, y0] = FUNNEL[i], [r1, y1] = FUNNEL[i + 1];
    if (y <= y0 && y >= y1) return r0 + (r1 - r0) * (y - y0) / (y1 - y0);
  }
  return y > 0 ? 6.56 : 1.55;
}
const funnelU = { uTime: waterU.uTime, uLight: waterU.uLight, uTint: waterU.uTint, uShow: waterU.uShow };

function buildFunnelAndShaft() {
  // Monolithic acrylic funnel (thick-walled; 24 panels above, 16 below)
  const prof = [];
  for (let i = 0; i <= 60; i++) { const y = 0.02 + (B2_Y - 0.02) * (i / 60); prof.push(new THREE.Vector2(funnelR(y), y)); }
  const funnel = new THREE.Mesh(new THREE.LatheGeometry(prof, 144), acrylicMat);
  funnel.renderOrder = 5; scene.add(funnel);
  // Panel joints: faint vertical seams and stainless rings at the rim, the section joint and the base
  const seamPts = [];
  const addSeams = (n, yA, yB) => { for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; for (const y of [yA, yB]) seamPts.push(Math.cos(a) * (funnelR(y) + 0.01), y, Math.sin(a) * (funnelR(y) + 0.01)); } };
  addSeams(24, -0.3, -4.3); addSeams(16, -4.3, B2_Y);
  const seamGeo = new THREE.BufferGeometry(); seamGeo.setAttribute('position', new THREE.Float32BufferAttribute(seamPts, 3));
  scene.add(new THREE.LineSegments(seamGeo, new THREE.LineBasicMaterial({ color: 0xe8f4f6, transparent: true, opacity: 0.25 })));
  for (const y of [0.03, -4.3, B2_Y + 0.05]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(funnelR(Math.min(y, 0.02)) + 0.02, y > 0 ? 0.04 : 0.035, 8, 160), steelLight);
    ring.rotation.x = Math.PI / 2; ring.position.y = y; scene.add(ring);
  }

  // Water sheeting down the inside of the lower funnel, swirling as it drains (the "vortex")
  const wprof = [];
  for (let i = 0; i <= 40; i++) { const y = -4.6 + (B2_Y + 0.05 + 4.6) * (i / 40); wprof.push(new THREE.Vector2(funnelR(y) - 0.03, y)); }
  const wallWater = new THREE.Mesh(new THREE.LatheGeometry(wprof, 160), new THREE.ShaderMaterial({
    uniforms: funnelU, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uLight, uShow; uniform vec3 uTint; varying vec3 vP;
      ${NOISE_GLSL}
      void main(){
        float th = atan(vP.z, vP.x);
        float depth = clamp((-5.0 - vP.y)/3.4, 0.0, 1.0);           // 0 at impact line, 1 at the drain
        float swirl = th + uTime*0.9 + depth*2.2;                      // helical flow towards the drain
        vec3 q = vec3(cos(swirl)*6.0, vP.y*1.4 + uTime*3.2, sin(swirl)*6.0);
        float n = fbm(q) + 0.5*fbm(q*2.3 + 7.0);
        float impact = exp(-pow((vP.y + 5.15)/0.45, 2.0));           // churning white band where the curtain hits
        float a = smoothstep(0.55, 1.05, n)*0.75 + 0.25 + impact*0.6;
        a *= smoothstep(-4.55, -4.95, vP.y);                          // dry above the impact line
        a = clamp(a, 0.0, 0.92);
        vec3 col = mix(vec3(0.62, 0.76, 0.82), vec3(1.0), clamp(smoothstep(0.7, 1.1, n) + impact, 0.0, 1.0));
        col *= uTint*uLight;
        gl_FragColor = vec4(col, a);
      }`,
  }));
  wallWater.renderOrder = 8; scene.add(wallWater);

  // Glass balustrade with stainless handrail around the L1 opening
  const bal = new THREE.Mesh(new THREE.CylinderGeometry(6.74, 6.74, 0.48, 128, 1, true), balGlassMat);
  bal.position.y = 0.24; bal.renderOrder = 6; scene.add(bal);
  const rail = new THREE.Mesh(new THREE.TorusGeometry(6.74, 0.03, 8, 200), steelLight);
  rail.rotation.x = Math.PI / 2; rail.position.y = 0.49; scene.add(rail);
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.5, 0.03), steelLight);
    post.position.set(Math.cos(a) * 6.74, 0.24, Math.sin(a) * 6.74); scene.add(post);
  }

  // Basement atrium around the funnel: slab edges each storey, B2 floor where visitors can touch the acrylic
  const shaftMat = new THREE.MeshStandardMaterial({ color: 0x6a6c6d, map: concreteTex, roughness: 0.9, side: THREE.DoubleSide });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(6.6, 6.6, 0.6 - B2_Y, 96, 1, true), shaftMat);
  shaft.position.y = B2_Y / 2; scene.add(shaft);
  for (let k = 1; k <= 3; k++) {
    const y = -k * 2.15;
    const slab = new THREE.Mesh(new THREE.RingGeometry(5.2, 6.6, 96), shaftMat);
    slab.rotation.x = -Math.PI / 2; slab.position.y = y; scene.add(slab);
    const edge = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.2, 0.4, 96, 1, true), balGlassMat);
    edge.position.y = y + 0.2; scene.add(edge);
    const glow = new THREE.Mesh(new THREE.TorusGeometry(5.22, 0.025, 6, 128), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xfff1d8, emissiveIntensity: 1.2 }));
    glow.rotation.x = Math.PI / 2; glow.position.y = y - 0.04; scene.add(glow);
  }
  const b2 = new THREE.Mesh(new THREE.RingGeometry(1.55, 6.6, 128, 1), M.floor);
  b2.rotation.x = -Math.PI / 2; b2.position.y = B2_Y; b2.receiveShadow = true; scene.add(b2);
  const drain = new THREE.Mesh(new THREE.CircleGeometry(1.56, 64), new THREE.MeshStandardMaterial({ color: 0x0b1216, roughness: 0.3 }));
  drain.rotation.x = -Math.PI / 2; drain.position.y = B2_Y - 0.02; scene.add(drain);
  const shaftLight = new THREE.PointLight(0xdfefff, 8, 14, 1.5);
  shaftLight.position.set(0, -5, 0); scene.add(shaftLight);

  // L1 floor with the opening cut out
  const floor = new THREE.Mesh(new THREE.RingGeometry(6.6, 31, 160, 1), M.floor);
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.0; floor.receiveShadow = true; scene.add(floor); WALK.push(floor);
}

let domeMesh = null;
function buildCanopyBridge() {
  const deckSteel = new THREE.MeshStandardMaterial({ color: 0xd7dadb, metalness: 0.45, roughness: 0.4 });
  const glassDeck = new THREE.MeshPhysicalMaterial({ color: 0xbfdfe6, roughness: 0.05, transparent: true, opacity: 0.32, envMapIntensity: 1.4, side: THREE.DoubleSide, depthWrite: false });
  const rodMat = new THREE.MeshStandardMaterial({ color: 0xd9dee2, metalness: 0.95, roughness: 0.18 });
  const { L, w, y } = BRIDGE;

  // Builds a straight deck section in local coords (length along +z, centred) and places it in the world
  function deck(len, glassMid, cx, cz, yaw, y0, y1) {
    const g = new THREE.Group();
    const tilt = Math.atan2(y1 - y0, len);
    const add = (geo, mat, dx, dy, dz = 0, cast = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(dx, dy, dz); m.castShadow = cast; m.receiveShadow = true; g.add(m); return m; };
    const segs = Math.max(1, Math.round(len / 1.0)), sl = len / segs;
    for (let i = 0; i < segs; i++) {
      const zm = -len / 2 + (i + 0.5) * sl;
      const glass = glassMid > 0 && Math.abs(zm) < glassMid / 2;
      add(new THREE.BoxGeometry(w, 0.05, sl + 0.005), glass ? glassDeck : deckSteel, 0, 0, zm, !glass);
      if (glass) for (const sx of [-0.33, 0, 0.33]) add(new THREE.BoxGeometry(0.04, 0.06, sl + 0.005), deckSteel, sx, -0.02, zm);
      add(new THREE.BoxGeometry(w, 0.05, 0.05), deckSteel, 0, -0.04, zm - sl / 2);           // transom
      for (const sd of [-1, 1]) {
        add(new THREE.BoxGeometry(0.012, 0.46, sl - 0.03), balGlassMat, sd * (w / 2 - 0.02), 0.27, zm, false);   // glass balustrade
        add(new THREE.BoxGeometry(0.035, 0.48, 0.035), steelLight, sd * (w / 2 - 0.02), 0.27, zm - sl / 2);    // post
      }
    }
    for (const sd of [-1, 1]) {
      add(new THREE.BoxGeometry(0.09, 0.2, len), deckSteel, sd * (w / 2 + 0.04), -0.07, 0);                  // slender edge girders
      add(new THREE.BoxGeometry(0.06, 0.035, len), steelLight, sd * (w / 2 - 0.02), 0.52, 0);                // handrail
    }
    g.position.set(cx, (y0 + y1) / 2, cz);
    g.rotation.set(0, yaw, 0, 'YXZ');
    g.rotateX(-tilt);
    scene.add(g);
    return g;
  }

  // Helper to place a straight structural bar/panel between two 2D world points at height cy
  function spanSeg(x0, z0, x1, z1, width, height, cy, mat, cast = true, extStart = 0, extEnd = 0) {
    const dx = x1 - x0, dz = z1 - z0, baseLen = Math.hypot(dx, dz);
    if (baseLen < 1e-4) return;
    const ux = dx / baseLen, uz = dz / baseLen;
    const sx = x0 - ux * extStart, sz = z0 - uz * extStart;
    const ex = x1 + ux * extEnd, ez = z1 + uz * extEnd;
    const len = baseLen + extStart + extEnd;
    const m = new THREE.Mesh(new THREE.BoxGeometry(width, height, len), mat);
    m.position.set((sx + ex) / 2, cy, (sz + ez) / 2);
    m.rotation.y = Math.atan2(dx, dz);
    m.castShadow = cast; m.receiveShadow = true;
    scene.add(m);
  }

  // Build a clean mitered corner landing where the main span meets a radial link deck
  function buildCornerLanding(ex, ez, u1x, u1z, u2x, u2z, sCut) {
    const dot = THREE.MathUtils.clamp(u1x * u2x + u1z * u2z, -0.999, 0.999);
    const beta = Math.acos(dot) / 2;
    const sinB = Math.sin(beta);
    // Unit bisector pointing toward the inner corner
    let bx = u1x + u2x, bz = u1z + u2z;
    const bl = Math.hypot(bx, bz) || 1;
    bx /= bl; bz /= bl;
    // Outward-facing unit normals for each deck (pointing toward the inner side vs outer side)
    const mkNormal = (ux, uz) => {
      let nx = -uz, nz = ux;
      if (nx * bx + nz * bz < 0) { nx = -nx; nz = -nz; }
      return [nx, nz];
    };
    const [n1x, n1z] = mkNormal(u1x, u1z);
    const [n2x, n2z] = mkNormal(u2x, u2z);

    const ptCut = (ux, uz, nx, nz, h, sgn) => [ex + ux * sCut + nx * h * sgn, ez + uz * sCut + nz * h * sgn];
    const ptMiter = (h, sgn) => [ex + bx * (h / sinB) * sgn, ez + bz * (h / sinB) * sgn];

    // Flush mitered deck slab (6-vertex polygon filling the entire bend with zero gap or overlap)
    const hw = w / 2;
    const poly = [
      ptCut(u1x, u1z, n1x, n1z, hw, +1),
      ptMiter(hw, +1),
      ptCut(u2x, u2z, n2x, n2z, hw, +1),
      ptCut(u2x, u2z, n2x, n2z, hw, -1),
      ptMiter(hw, -1),
      ptCut(u1x, u1z, n1x, n1z, hw, -1),
    ];
    const shape = new THREE.Shape();
    shape.moveTo(poly[0][0], poly[0][1]);
    for (let i = 1; i < poly.length; i++) shape.lineTo(poly[i][0], poly[i][1]);
    shape.closePath();
    const slabGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false });
    const slab = new THREE.Mesh(slabGeo, deckSteel);
    slab.rotation.x = Math.PI / 2;
    slab.position.y = y + 0.025;
    slab.castShadow = true; slab.receiveShadow = true;
    scene.add(slab);

    // Mitered edge girders, glass balustrades, handrails, and crisp corner posts on both inner (+1) and outer (-1) sides
    const hGirder = w / 2 + 0.04;
    const hRail = w / 2 - 0.02;
    for (const sgn of [-1, 1]) {
      const g1 = ptCut(u1x, u1z, n1x, n1z, hGirder, sgn);
      const gm = ptMiter(hGirder, sgn);
      const g2 = ptCut(u2x, u2z, n2x, n2z, hGirder, sgn);
      spanSeg(g1[0], g1[1], gm[0], gm[1], 0.09, 0.2, y - 0.07, deckSteel, true, 0, 0.045);
      spanSeg(gm[0], gm[1], g2[0], g2[1], 0.09, 0.2, y - 0.07, deckSteel, true, 0.045, 0);

      const r1 = ptCut(u1x, u1z, n1x, n1z, hRail, sgn);
      const rm = ptMiter(hRail, sgn);
      const r2 = ptCut(u2x, u2z, n2x, n2z, hRail, sgn);
      spanSeg(r1[0], r1[1], rm[0], rm[1], 0.012, 0.46, y + 0.27, balGlassMat, false, 0, 0);
      spanSeg(rm[0], rm[1], r2[0], r2[1], 0.012, 0.46, y + 0.27, balGlassMat, false, 0, 0);
      spanSeg(r1[0], r1[1], rm[0], rm[1], 0.06, 0.035, y + 0.52, steelLight, true, 0, 0.03);
      spanSeg(rm[0], rm[1], r2[0], r2[1], 0.06, 0.035, y + 0.52, steelLight, true, 0.03, 0);

      // Single clean corner post right at the miter vertex
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.48, 0.04), steelLight);
      post.position.set(rm[0], y + 0.27, rm[1]);
      post.rotation.y = Math.atan2(bx, bz);
      post.castShadow = true; post.receiveShadow = true;
      scene.add(post);
    }
  }

  // Compute exact setback so neither straight deck's girders/railings collide at the bend
  const segs = bridgeSegments();
  const [ex0, ez0, fx0, fz0] = segs[1];
  const dLink0 = Math.hypot(fx0 - ex0, fz0 - ez0);
  const dotCorner = THREE.MathUtils.clamp(BRIDGE.tx * ((fx0 - ex0) / dLink0) + BRIDGE.tz * ((fz0 - ez0) / dLink0), -0.999, 0.999);
  const sCut = (w / 2 + 0.14) / Math.tan(Math.acos(dotCorner) / 2);

  // Main span: 20 m glass floor at the centre (trimmed cleanly at both corners)
  deck(L - 2 * sCut, 20 * M2U, BRIDGE.cx, BRIDGE.cz, BRIDGE.yaw, y, y);

  // Link decks from each mitered corner landing out to the canopy-level edge (gentle ramp up to the Level 5 garden)
  const canopyTop = TERR.length ? TERR[TERR.length - 1].top : 10.2;
  segs.slice(1).forEach(([ex, ez, fx, fz], idx) => {
    const dist = Math.hypot(fx - ex, fz - ez);
    const u2x = (fx - ex) / dist, u2z = (fz - ez) / dist;
    const sgnMain = idx === 0 ? 1 : -1; // A -> +t, B -> -t
    const u1x = BRIDGE.tx * sgnMain, u1z = BRIDGE.tz * sgnMain;

    buildCornerLanding(ex, ez, u1x, u1z, u2x, u2z, sCut);

    const sx = ex + u2x * sCut, sz = ez + u2z * sCut;
    const tx = fx + u2x * 0.5, tz = fz + u2z * 0.5;
    const len = Math.hypot(tx - sx, tz - sz);
    const yaw = Math.atan2(u2x, u2z);
    deck(len, 0, (sx + tx) / 2, (sz + tz) / 2, yaw, y, canopyTop + 0.02);
  });

  // Stainless tension rods hanging the deck from the gridshell, with spherical (ball) joints at each end
  const ray = new THREE.Raycaster();
  const up = new THREE.Vector3();
  const rodGeo = new THREE.CylinderGeometry(0.02, 0.02, 1, 8);
  const ballGeo = new THREE.SphereGeometry(0.05, 10, 8);
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (let s = -L / 2 + 1.2; s <= L / 2 - 1.1; s += (L - 2.3) / 7) {
    for (const sd of [-1, 1]) {
      const [bx, bz] = bridgePt(s, sd * (w / 2 + 0.05));
      const B = new THREE.Vector3(bx, y - 0.05, bz);
      up.set(BRIDGE.nx * sd * 0.12, 1, BRIDGE.nz * sd * 0.12).normalize();   // splayed slightly outwards
      ray.set(B, up);
      const hit = domeMesh ? ray.intersectObject(domeMesh, false)[0] : null;
      const T = hit ? hit.point : B.clone().addScaledVector(up, 10);
      const len = B.distanceTo(T);
      const rod = new THREE.Mesh(rodGeo, rodMat);
      rod.scale.y = len;
      rod.position.copy(B).lerp(T, 0.5);
      rod.quaternion.setFromUnitVectors(yAxis, T.clone().sub(B).normalize());
      rod.castShadow = true;
      scene.add(rod);
      for (const P of [B, T]) { const ball = new THREE.Mesh(ballGeo, rodMat); ball.position.copy(P); scene.add(ball); }
    }
  }

  // Fog-emitting walkway sections (9 m at each end of the span)
  const FOG = 240, fp = new Float32Array(FOG * 3), fseed = new Float32Array(FOG);
  const rf = mulberry32(88), fogLen = 9 * M2U;
  const spawn = (i) => {
    const sgn = rf() < 0.5 ? -1 : 1, sAlong = sgn * (L / 2 - rf() * fogLen);
    const [x, z] = bridgePt(sAlong, (rf() - 0.5) * (w + 0.6));
    fp.set([x, y + 0.04 + rf() * 0.1, z], i * 3); fseed[i] = rf();
  };
  for (let i = 0; i < FOG; i++) { spawn(i); fp[i * 3 + 1] += rf() * 0.8; }
  const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(fp, 3));
  const fogPts = new THREE.Points(fg, new THREE.PointsMaterial({ color: 0xf2f6f8, size: 1.4, map: softSpriteTex, transparent: true, opacity: 0.12, depthWrite: false }));
  fogPts.frustumCulled = false; scene.add(fogPts);
  bridgeFog = { fp, fseed, fg, spawn, FOG };
}
let bridgeFog = null;

function buildTrails() {
  const pathMat = new THREE.MeshStandardMaterial({ color: 0x8d867a, map: tileTex, roughness: 0.82, side: THREE.DoubleSide });
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0x4f4c45, roughness: 0.85 });
  TERR.forEach((T, k) => {
    const N = 600, v = [], idx = [], ev = [], eidx = [];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2, r = trailR(k, a), c = Math.cos(a), s = Math.sin(a), y = T.top + 0.03;
      v.push(c * (r - 0.32), y, s * (r - 0.32), c * (r + 0.32), y, s * (r + 0.32));
      ev.push(c * (r - 0.34), y + 0.06, s * (r - 0.34), c * (r - 0.3), y + 0.06, s * (r - 0.3), c * (r + 0.3), y + 0.06, s * (r + 0.3), c * (r + 0.34), y + 0.06, s * (r + 0.34));
      if (i) {
        const p = 2 * (i - 1); idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2);
        const q = 4 * (i - 1); eidx.push(q, q + 1, q + 4, q + 1, q + 5, q + 4, q + 2, q + 3, q + 6, q + 3, q + 7, q + 6);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const uv = []; for (let i = 0; i <= N; i++) uv.push(i * 0.35, 0, i * 0.35, 0.3);
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const path = new THREE.Mesh(geo, pathMat); path.receiveShadow = true; scene.add(path); WALK.push(path);
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.Float32BufferAttribute(ev, 3)); eg.setIndex(eidx); eg.computeVertexNormals();
    scene.add(new THREE.Mesh(eg, edgeMat));
  });
  // Ramps linking each terrace trail to the next one up (two trails rising through the valley)
  const rampMat = pathMat;
  for (let k = 0; k < TERR.length - 1; k++) {
    for (const a0 of [0.9 + k * 1.3, 0.9 + k * 1.3 + Math.PI]) {
      const N = 40, v = [], idx = [];
      for (let i = 0; i <= N; i++) {
        const f = i / N, a = a0 + f * 0.55;
        const r = trailR(k, a) * (1 - f) + trailR(k + 1, a) * f;
        const y = TERR[k].top + 0.03 + (TERR[k + 1].top - TERR[k].top) * (f * f * (3 - 2 * f));
        const c = Math.cos(a), s = Math.sin(a);
        v.push(c * (r - 0.3), y, s * (r - 0.3), c * (r + 0.3), y, s * (r + 0.3));
        if (i) { const p = 2 * (i - 1); idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2); }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); geo.setIndex(idx); geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, rampMat); m.receiveShadow = true; scene.add(m); WALK.push(m);
    }
  }
}

// ------------------------------------------------------------
// Visitors — articulated people with shaped bodies, faces, hair, luggage and a walk cycle
// Modelled in metres, scaled to scene units (40 m waterfall = 17.15 units → 1 m ≈ 0.43 units)
// ------------------------------------------------------------
const M2U = 17.15 / 40;
const people = [], groups = [];
const PM = {};          // instanced meshes per body part
const HIDE = new THREE.Matrix4().makeScale(0, 0, 0);

function capsuleFromTop(r, len) {           // kept for other callers: pivot at the top joint, hanging down -y
  const g = new THREE.CapsuleGeometry(r, len, 4, 10);
  g.translate(0, -(len / 2 + r * 0.6), 0);
  return g;
}
// lathe helpers (profiles listed bottom → top)
const lathe = (pts, seg = 16) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(0.0005, r), y)), seg);
function limbGeo(rTop, rBot, len, bulge = 0, at = 0.35) {   // tapered limb hanging from a joint at y = 0
  const pts = [[0, -len - rBot * 0.7], [rBot * 0.75, -len - rBot * 0.45]];
  for (let i = 0; i <= 10; i++) {
    const f = 1 - i / 10;                                     // 1 at bottom … 0 at top
    const r = rTop + (rBot - rTop) * f + bulge * Math.exp(-(((f - at) / 0.22) ** 2));
    pts.push([r, -len * f]);
  }
  pts.push([rTop * 0.8, rTop * 0.45], [0, rTop * 0.7]);
  return lathe(pts, 12);
}
function torsoGeo() {   // waist → chest → rounded shoulders, from the chest pivot upwards
  const g = lathe([[0, -0.03], [0.128, -0.02], [0.13, 0.06], [0.138, 0.14], [0.155, 0.24], [0.165, 0.32], [0.168, 0.38], [0.15, 0.43], [0.11, 0.47], [0.05, 0.49], [0, 0.495]], 18);
  g.scale(1.14, 1, 0.66);
  return g;
}
function headGeo() {    // skull, jaw, nose and ears merged into one skin-coloured mesh
  const skull = new THREE.SphereGeometry(0.093, 20, 16); skull.scale(0.9, 1.08, 1.0); skull.translate(0, 0.105, 0);
  const jaw = new THREE.SphereGeometry(0.068, 16, 12); jaw.scale(1.0, 0.85, 1.0); jaw.translate(0, 0.05, 0.022);
  const nose = new THREE.ConeGeometry(0.014, 0.04, 8); nose.rotateX(Math.PI / 2 + 0.25); nose.translate(0, 0.09, 0.097);
  const earL = new THREE.SphereGeometry(0.02, 8, 8); earL.scale(0.45, 1.25, 0.9); earL.translate(-0.084, 0.098, -0.005);
  const earR = earL.clone(); earR.translate(0.168, 0, 0);
  return mergeGeometries([skull, jaw, nose, earL, earR].map((g) => g.toNonIndexed()));
}
function eyesGeo() {
  const l = new THREE.SphereGeometry(0.011, 8, 6); l.scale(1.2, 0.8, 0.6); l.translate(-0.031, 0.112, 0.087);
  const r = l.clone(); r.translate(0.062, 0, 0);
  const bl = new THREE.BoxGeometry(0.03, 0.006, 0.01); bl.translate(-0.031, 0.132, 0.088);
  const br = bl.clone(); br.translate(0.062, 0, 0);
  return mergeGeometries([l, r, bl, br].map((g) => g.toNonIndexed()));
}
function suitcaseGeo() {  // cabin roller case with telescopic handle; pivot at the hand grip
  const body = new THREE.BoxGeometry(0.26, 0.42, 0.17); body.translate(0, -0.6, 0);
  const rodL = new THREE.CylinderGeometry(0.008, 0.008, 0.42, 6); rodL.translate(-0.07, -0.2, 0);
  const rodR = rodL.clone(); rodR.translate(0.14, 0, 0);
  const grip = new THREE.CylinderGeometry(0.014, 0.014, 0.16, 8); grip.rotateZ(Math.PI / 2);
  return mergeGeometries([body, rodL, rodR, grip].map((g) => g.toNonIndexed()));
}

function buildVisitors() {
  const rnd = mulberry32(606);
  const pick = (a) => a[(rnd() * a.length) | 0];
  // everyday clothing, mostly muted, a few brighter pieces
  const tops = [0xf2f2ef, 0xe9e4da, 0x1e2a3a, 0x2b2b2d, 0x4a5a6a, 0x8a9aa8, 0x6b7a5a, 0xb9a58a, 0x9c2f35, 0x2f5d8a, 0xd8c3a5, 0x50607a, 0xe3d5c8, 0x7a3e55, 0x3a6a5a, 0xf0b4a8];
  const bottoms = [0x2a3a55, 0x1b1d22, 0x3b4b64, 0xc6b79c, 0x4d4033, 0x6a6e74, 0x2d3a2f, 0xe6e1d6, 0x51637d, 0x8b7d6b];
  const dresses = [0x2a3448, 0x8a3b42, 0x2f5d8a, 0xe7ddd0, 0x4f6b4f, 0x1d1d1f, 0xd9a6a1];
  const skins = [0xf3d2b8, 0xe6b894, 0xd29c74, 0xb07950, 0x8a5a3c, 0x6a4430, 0xf1c9a8, 0xc58a63];
  const hairs = [0x15110e, 0x231912, 0x3a281b, 0x5a3e28, 0x7d5c3c, 0xa88a68, 0xb8b2aa, 0x0d0d0d, 0x2c2420];
  const shoes = [0xf1f1f1, 0x1c1c1c, 0x4d3b2c, 0x8a8f96, 0x22334a, 0xe9e1d3];
  const bags = [0xcdb896, 0x1c1c1c, 0x8c2f2a, 0x2f4a66, 0x6b6f75, 0xd9d4cc, 0x3f5a46];

  const mk = (t) => {
    const female = rnd() < 0.5;
    const p = {
      ...t, ph: rnd() * Math.PI * 2, h: t.child ? 0.58 + rnd() * 0.1 : (female ? 0.9 : 0.97) + rnd() * 0.1,
      top: pick(tops), bottom: pick(bottoms), skin: pick(skins), hair: pick(hairs), shoe: pick(shoes),
      female, dress: female && !t.child && rnd() < 0.3, shorts: rnd() < 0.18, shortSleeve: rnd() < 0.55,
      hairStyle: female ? (rnd() < 0.5 ? 'long' : rnd() < 0.6 ? 'bun' : 'short') : (rnd() < 0.15 ? 'cap' : 'short'),
      backpack: !t.child && rnd() < 0.18, bag: !t.child && rnd() < 0.12, bagCol: pick(bags), capCol: pick([0x1d2a44, 0xe8e2d6, 0x9c2f35, 0x2b2b2d]),
      bulk: female ? 0.9 + rnd() * 0.1 : 0.96 + rnd() * 0.14, gaitK: 0.85 + rnd() * 0.3,
      holdIdle: rnd() < 0.45 ? 'photo' : 'lookup',
    };
    if (p.dress) p.top = p.bottom = pick(dresses);
    p.suitcase = !t.child && !p.bag && t.g && t.g.type === 'trail' && rnd() < 0.2;
    people.push(p); return p;
  };
  for (let k = 0; k < TERR.length; k++) for (let i = 0; i < 13; i++) {
    const g = { type: 'trail', k, a: rnd() * Math.PI * 2, dir: rnd() < 0.5 ? -1 : 1, v: (1.05 + rnd() * 0.35) * M2U, hold: 0 };
    groups.push(g);
    const n = rnd() < 0.35 ? 1 : rnd() < 0.75 ? 2 : 3 + (rnd() < 0.4 ? 1 : 0);
    for (let j = 0; j < n; j++) mk({ g, lat: (j - (n - 1) / 2) * 0.24, lag: (rnd() - 0.5) * 0.15, child: n > 2 && j === n - 1 });
  }
  for (let i = 0; i < 8; i++) {
    const g = { type: 'bridge', z: (rnd() * 2 - 1) * (BRIDGE.L / 2 - 0.6), dir: rnd() < 0.5 ? -1 : 1, v: (0.8 + rnd() * 0.4) * M2U, hold: 0 };
    groups.push(g);
    const n = rnd() < 0.5 ? 1 : 2;
    for (let j = 0; j < n; j++) mk({ g, lat: (j - (n - 1) / 2) * 0.25, lag: 0, child: false });
  }
  for (let i = 0; i < 34; i++) {
    const a = rnd() * Math.PI * 2;
    mk({ g: null, rail: true, a, rr: 7.02 + rnd() * 0.12, ry: 0, idle: rnd() < 0.4 ? 'photo' : rnd() < 0.6 ? 'lookup' : 'lean', child: rnd() < 0.12 });
  }
  for (let i = 0; i < 16; i++) {
    const a = rnd() * Math.PI * 2;
    mk({ g: null, rail: true, a, rr: 2.5 + rnd() * 0.6, ry: B2_Y, idle: rnd() < 0.5 ? 'lookup' : rnd() < 0.5 ? 'photo' : 'lean', child: rnd() < 0.15 });
  }

  const N = people.length;
  const cloth = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0 });
  const skinMat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0 });
  const hairMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.05 });
  const shoeMat = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x15110f, roughness: 0.3 });
  const caseMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.15 });
  const make = (name, geo, count, mat) => {
    const m = new THREE.InstancedMesh(geo, mat, count);
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    PM[name] = m; scene.add(m); return m;
  };
  const pelvisGeo = lathe([[0, -0.1], [0.1, -0.09], [0.135, -0.04], [0.14, 0.03], [0.13, 0.08], [0, 0.085]], 16); pelvisGeo.scale(1.1, 1, 0.72);
  const neckGeo = new THREE.CylinderGeometry(0.043, 0.05, 0.1, 12);
  const hairCap = new THREE.SphereGeometry(0.1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55); hairCap.rotateX(-0.5); hairCap.scale(0.94, 1.08, 1.06); hairCap.translate(0, 0.112, -0.006);
  const longHair = new THREE.CapsuleGeometry(0.072, 0.2, 4, 12); longHair.scale(1.25, 1, 0.55); longHair.translate(0, 0.0, -0.06);
  const bun = new THREE.SphereGeometry(0.045, 12, 10); bun.translate(0, 0.17, -0.07);
  const capG = (() => { const d = new THREE.SphereGeometry(0.102, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5); d.scale(0.95, 0.75, 1.02); d.translate(0, 0.13, 0); const pk = new THREE.CylinderGeometry(0.075, 0.075, 0.01, 16, 1, false, -Math.PI / 2, Math.PI); pk.translate(0, 0.135, 0.075); return mergeGeometries([d.toNonIndexed(), pk.toNonIndexed()]); })();
  const shoeGeo = new THREE.CapsuleGeometry(0.045, 0.15, 4, 10); shoeGeo.rotateX(Math.PI / 2); shoeGeo.scale(1.05, 0.72, 1); shoeGeo.translate(0, -0.035, 0.045);
  const handGeo = new THREE.SphereGeometry(0.044, 10, 8); handGeo.scale(0.75, 1.25, 0.55); handGeo.translate(0, -0.04, 0);
  const skirtGeo = new THREE.CylinderGeometry(0.15, 0.25, 0.46, 18, 1, true); skirtGeo.translate(0, -0.23, 0);
  const packGeo = new THREE.BoxGeometry(0.29, 0.38, 0.13); packGeo.translate(0, 0, 0);
  const bagGeo = new THREE.BoxGeometry(0.26, 0.28, 0.1); bagGeo.translate(0, -0.2, 0);
  const phoneGeo = new THREE.BoxGeometry(0.075, 0.15, 0.012);

  make('pelvis', pelvisGeo, N, cloth); make('torso', torsoGeo(), N, cloth); make('skirt', skirtGeo, N, cloth);
  make('neck', neckGeo, N, skinMat); make('head', headGeo(), N, skinMat); make('eyes', eyesGeo(), N, darkMat);
  make('hair', hairCap, N, hairMat); make('longHair', longHair, N, hairMat); make('bun', bun, N, hairMat); make('cap', capG, N, cloth);
  make('thigh', limbGeo(0.075, 0.052, 0.42, 0.006, 0.25), 2 * N, cloth); make('shin', limbGeo(0.05, 0.036, 0.4, 0.012, 0.3), 2 * N, cloth);
  make('shoe', shoeGeo, 2 * N, shoeMat); make('upperArm', limbGeo(0.047, 0.038, 0.29, 0.006, 0.3), 2 * N, cloth);
  make('foreArm', limbGeo(0.037, 0.028, 0.26, 0.005, 0.3), 2 * N, cloth); make('hand', handGeo, 2 * N, skinMat);
  make('pack', packGeo, N, caseMat); make('bag', bagGeo, N, caseMat); make('phone', phoneGeo, N, darkMat); make('case', suitcaseGeo(), N, caseMat);

  const c = new THREE.Color();
  people.forEach((p, i) => {
    PM.pelvis.setColorAt(i, c.setHex(p.bottom)); PM.torso.setColorAt(i, c.setHex(p.top)); PM.skirt.setColorAt(i, c.setHex(p.bottom));
    PM.neck.setColorAt(i, c.setHex(p.skin)); PM.head.setColorAt(i, c.setHex(p.skin));
    for (const h of ['hair', 'longHair', 'bun']) PM[h].setColorAt(i, c.setHex(p.hair));
    PM.cap.setColorAt(i, c.setHex(p.capCol));
    PM.pack.setColorAt(i, c.setHex(p.bagCol)); PM.bag.setColorAt(i, c.setHex(p.bagCol)); PM.case.setColorAt(i, c.setHex(p.bagCol));
    for (const s of [0, 1]) {
      PM.thigh.setColorAt(2 * i + s, c.setHex(p.dress ? p.skin : p.bottom));
      PM.shin.setColorAt(2 * i + s, c.setHex(p.shorts || p.dress ? p.skin : p.bottom));
      PM.shoe.setColorAt(2 * i + s, c.setHex(p.shoe));
      PM.upperArm.setColorAt(2 * i + s, c.setHex(p.top));
      PM.foreArm.setColorAt(2 * i + s, c.setHex(p.shortSleeve ? p.skin : p.top));
      PM.hand.setColorAt(2 * i + s, c.setHex(p.skin));
    }
  });
}

const _B = new THREE.Matrix4(), _K = new THREE.Matrix4(), _A = new THREE.Matrix4(), _T = new THREE.Matrix4();
const _R = new THREE.Matrix4(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(), _v3 = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0), _s = new THREE.Vector3();
const tr = (x, y, z) => _T.makeTranslation(x, y, z);
const rot = (x, y, z) => _R.makeRotationFromEuler(_e.set(x, y, z, 'XYZ'));
const M_pool = Array.from({ length: 12 }, () => new THREE.Matrix4());

function updateVisitors(dt, t) {
  if (!PM.torso) return;
  for (const g of groups) {
    if (g.hold > 0) { g.hold -= dt; continue; }
    if (g.type === 'trail') {
      g.a += (g.dir * g.v * dt) / trailR(g.k, g.a);
      if (Math.random() < dt * 0.025) g.hold = 3 + Math.random() * 6;           // stop to take in the view
    } else {
      g.z += g.dir * g.v * dt;
      if (Math.abs(g.z) > BRIDGE.L / 2 - 0.4) { g.dir *= -1; g.z = Math.sign(g.z) * (BRIDGE.L / 2 - 0.4); }
      if (Math.random() < dt * 0.06) g.hold = 4 + Math.random() * 7;            // the bridge is for lingering
    }
  }
  people.forEach((p, i) => {
    let x, y, z, yaw, walking = true, speed = 0, idle = p.idle;
    if (p.rail) {
      x = Math.cos(p.a) * p.rr; z = Math.sin(p.a) * p.rr; y = p.ry; yaw = Math.atan2(-Math.cos(p.a), -Math.sin(p.a)); walking = false;
    } else if (p.g.type === 'trail') {
      const g = p.g, a = g.a - (g.dir * p.lag) / trailR(g.k, g.a);
      const r = trailR(g.k, a) + p.lat;
      x = Math.cos(a) * r; z = Math.sin(a) * r; y = TERR[g.k].top + 0.03;
      yaw = Math.atan2(-Math.sin(a) * g.dir, Math.cos(a) * g.dir); speed = g.v;
    } else {
      [x, z] = bridgePt(p.g.z, p.lat); y = BRIDGE.y + 0.03; yaw = BRIDGE.yaw + (p.g.dir > 0 ? 0 : Math.PI); speed = p.g.v;
    }
    if (p.g && p.g.hold > 0) { walking = false; speed = 0; yaw = Math.atan2(-x, -z); idle = p.holdIdle; }
    if (p.ox) { x += p.ox; z += p.oz; const k = Math.pow(0.25, dt); p.ox *= k; p.oz *= k; }
    if (p.st > 0) p.st -= dt;
    if (p.cd > 0) p.cd -= dt;
    p.wx = x; p.wz = z; p.wy = y;
    if (walking) p.ph += (speed / (1.4 * M2U * p.h)) * Math.PI * 2 * dt * p.gaitK;
    const ph = p.ph, sc = M2U * p.h;
    const swing = walking ? 0.4 * p.gaitK : 0;
    const bob = (walking ? 0.016 * Math.cos(2 * ph) : 0.003 * Math.sin(t * 0.8 + ph)) + (p.st > 0 ? 0.1 * Math.abs(Math.sin(p.st * 9)) : 0);
    const sway = walking ? 0.035 * Math.sin(ph) : 0.02 * Math.sin(t * 0.5 + ph);
    const hipSway = walking ? 0.012 * Math.sin(ph) * (p.female ? 1.6 : 1) : 0;

    _q2.setFromAxisAngle(_up, yaw);
    _B.compose(_v3.set(x, y, z), _q2, _s.set(sc * p.bulk, sc, sc * p.bulk));
    const set = (name, idx, m) => PM[name].setMatrixAt(idx, m);
    const root = (m) => _A.copy(_B).multiply(m);
    const M = M_pool;

    const pelvis = M[0].copy(tr(hipSway, 0.93 + bob, 0)).multiply(rot(0, sway, 0));
    set('pelvis', i, root(pelvis));
    set('skirt', i, p.dress ? root(_K.copy(pelvis).multiply(tr(0, 0.07, 0))) : HIDE);
    const lean = idle === 'lean' ? 0.18 : idle === 'lookup' ? -0.08 : walking ? 0.04 : 0.01;
    const torsoM = M[1].copy(tr(hipSway * 0.5, 0.99 + bob, 0)).multiply(rot(lean, -sway * 1.4, 0));
    set('torso', i, root(torsoM));
    const headPitch = idle === 'lookup' ? -0.6 : idle === 'photo' ? -0.25 : idle === 'lean' ? 0.3 : 0.05 * Math.sin(t * 0.7 + ph);
    const headYaw = walking ? 0.22 * Math.sin(t * 0.3 + ph * 3) : 0.35 * Math.sin(t * 0.25 + ph);
    const neckM = M[2].copy(torsoM).multiply(tr(0, 0.5, 0));
    set('neck', i, root(neckM));
    const headM = M[3].copy(neckM).multiply(tr(0, 0.035, 0)).multiply(rot(headPitch, headYaw, 0));
    set('head', i, root(headM)); set('eyes', i, root(headM));
    const st = p.hairStyle;
    set('hair', i, st === 'cap' ? HIDE : root(headM));
    set('longHair', i, st === 'long' ? root(_K.copy(headM).multiply(tr(0, 0.02, 0))) : HIDE);
    set('bun', i, st === 'bun' ? root(headM) : HIDE);
    set('cap', i, st === 'cap' ? root(headM) : HIDE);
    set('pack', i, p.backpack ? root(_K.copy(torsoM).multiply(tr(0, 0.26, -0.15))) : HIDE);

    for (const sd of [0, 1]) {
      const sx = sd ? 0.092 : -0.092, lp = ph + sd * Math.PI;
      let hip = -swing * Math.sin(lp), knee = walking ? 0.06 + 0.66 * Math.max(0, Math.sin(lp + 1.3)) : 0.02;
      if (idle === 'lean' && sd) { hip = -0.12; knee = 0.25; }
      if (!walking && idle !== 'lean') { hip = sd ? 0.03 : -0.02; knee = sd ? 0.08 : 0.01; }      // weight on one leg
      const thigh = M[4].copy(tr(sx + hipSway, 0.9 + bob, 0)).multiply(rot(hip, 0, sd ? -0.02 : 0.02));
      set('thigh', 2 * i + sd, root(thigh));
      const shin = M[5].copy(thigh).multiply(tr(0, -0.42, 0)).multiply(rot(knee, 0, 0));
      set('shin', 2 * i + sd, root(shin));
      const foot = M[6].copy(shin).multiply(tr(0, -0.42, 0)).multiply(rot(-(hip + knee) * 0.85 + (walking ? 0.25 * Math.max(0, -Math.sin(lp)) : 0), 0, 0));
      set('shoe', 2 * i + sd, root(foot));
    }
    for (const sd of [0, 1]) {
      const side = sd ? 1 : -1, lp = ph + (1 - sd) * Math.PI;
      let sh = walking ? -0.34 * p.gaitK * Math.sin(lp) : 0.03, el = walking ? -0.22 - 0.22 * Math.max(0, -Math.sin(lp)) : -0.12, abd = 0.07;
      if (idle === 'photo') { sh = -1.3; el = -0.7; abd = 0.26; }
      if (idle === 'lean') { sh = -0.75; el = -0.35; }
      if (p.bag && sd === 1 && walking) { sh *= 0.35; el = -0.06; }
      if (p.suitcase && sd === 1) { sh = walking ? 0.42 : 0.3; el = -0.05; abd = 0.12; }
      if (p.st > 0) { sh = -2.7; el = -0.3; abd = 0.4; }
      const upper = M[7].copy(torsoM).multiply(tr(side * 0.185, 0.41, 0)).multiply(rot(sh, 0, side * abd));
      set('upperArm', 2 * i + sd, root(upper));
      const fore = M[8].copy(upper).multiply(tr(0, -0.29, 0)).multiply(rot(el, 0, -side * abd * 0.8));
      set('foreArm', 2 * i + sd, root(fore));
      const hand = M[9].copy(fore).multiply(tr(0, -0.26, 0));
      set('hand', 2 * i + sd, root(hand));
      if (sd === 1) {
        set('bag', i, p.bag && walking ? root(_K.copy(hand).multiply(rot(-(sh + el), 0, 0))) : HIDE);
        set('phone', i, idle === 'photo' ? root(_K.copy(hand).multiply(tr(-0.06, -0.05, 0.03)).multiply(rot(-(sh + el) - 1.45, 0, 0))) : HIDE);
        // roller case: grip in the hand, wheels on the ground behind, tilted back
        set('case', i, p.suitcase ? root(_K.copy(hand).multiply(rot(-(sh + el), 0, 0)).multiply(rot(0.55, 0, 0))) : HIDE);
      }
    }
  });
  for (const k in PM) PM[k].instanceMatrix.needsUpdate = true;
}

// ------------------------------------------------------------
// 8. Load Blender GLB and re-dress it
// ------------------------------------------------------------
let poolMesh = null, skytrainBody = null, skytrainWindows = null;
let terraceMeshes = [];
const canopies = [], palms = [];
const XMAS_TREE = { x: -7.6, z: -11.2 };
let TERR = [];                                 // per-terrace {top, rIn, rOut, mid}
// Canopy Bridge: 50 m long, level, 23 m above L1, hung from the gridshell on stainless tension rods.
// Placed as a chord across the valley that passes over the Skytrain guideway.
const BRIDGE = (() => {
  const th = THREE.MathUtils.degToRad(-45), d = 15.0;   // chord crossing over the Skytrain guideway
  const L = 50 * (17.15 / 40), y = 23 * (17.15 / 40);
  const n = new THREE.Vector2(Math.cos(th), Math.sin(th));          // radial (outward)
  const t = new THREE.Vector2(-Math.sin(th), Math.cos(th));         // along the deck
  return { th, d, L, y, w: 1.3, cx: n.x * d, cz: n.y * d, tx: t.x, tz: t.y, nx: n.x, nz: n.y, yaw: Math.atan2(t.x, t.y) };
})();
// world position of a point on the deck: s = distance along the deck from its centre, lat = sideways offset
const bridgePt = (s, lat) => [BRIDGE.cx + s * BRIDGE.tx + lat * BRIDGE.nx, BRIDGE.cz + s * BRIDGE.tz + lat * BRIDGE.nz];
const bridgeY = () => BRIDGE.y;
function distToSeg(x, z, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
  return Math.hypot(x - ax - t * vx, z - az - t * vz);
}
function bridgeSegments() {
  const [ax, az] = bridgePt(-BRIDGE.L / 2, 0), [bx, bz] = bridgePt(BRIDGE.L / 2, 0);
  const out = [[ax, az, bx, bz]];
  for (const [ex, ez] of [[ax, az], [bx, bz]]) {
    const r = Math.hypot(ex, ez), ux = ex / r, uz = ez / r;
    out.push([ex, ez, ux * 22.0, uz * 22.0]);           // link deck out to the canopy level
  }
  return out;
}

function analyseTerraces(terraces) {
  const v = new THREE.Vector3(), out = [];
  for (const t of terraces) {
    const pos = t.geometry.attributes.position;
    let top = -Infinity, rIn = Infinity;
    for (let i = 0; i < pos.count; i++) top = Math.max(top, v.fromBufferAttribute(pos, i).applyMatrix4(t.matrixWorld).y);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(t.matrixWorld);
      if (v.y > top - 0.05) rIn = Math.min(rIn, Math.hypot(v.x, v.z));
    }
    out.push({ top, rIn });
  }
  out.sort((a, b) => a.top - b.top);
  out.forEach((t, i) => { t.rOut = i < out.length - 1 ? out[i + 1].rIn : 27.3; t.mid = (t.rIn + t.rOut) / 2; });
  return out;
}
// Nature trail radius on terrace k at angle a (wanders, and detours round the Christmas tree)
function trailR(k, a) {
  const T = TERR[k];
  let r = T.mid + 0.45 * Math.sin(3 * a + k * 1.7);
  const rT = Math.hypot(XMAS_TREE.x, XMAS_TREE.z);
  if (rT > T.rIn && rT < T.rOut) {
    let d = a - Math.atan2(XMAS_TREE.z, XMAS_TREE.x); d = Math.atan2(Math.sin(d), Math.cos(d));
    const w = Math.exp(-((d / 0.4) ** 2));
    const target = rT + 2.45 < T.rOut - 0.35 ? rT + 2.45 : rT - 2.45;
    r = r * (1 - w) + target * w;
  }
  return Math.min(Math.max(r, T.rIn + 0.45), T.rOut - 0.4);
}
function onTrail(x, z, pad) {
  const r = Math.hypot(x, z), a = Math.atan2(z, x);
  for (let k = 0; k < TERR.length; k++) {
    if (r >= TERR[k].rIn - 0.5 && r <= TERR[k].rOut + 0.5 && Math.abs(r - trailR(k, a)) < 0.34 + pad) return true;
  }
  return false;
}
function loadGLB(onLoad, onProgress, onError) {
  import('./model.js').then((m) => {
    onProgress && onProgress({ loaded: 1, total: 1 });
    const bin = Uint8Array.from(atob(m.GLB_B64), (c) => c.charCodeAt(0));
    new GLTFLoader().parse(bin.buffer, '', onLoad, onError);
  }).catch(onError);
}
let viaductTopY = 11.85;
const ledMeshes = [];

loadGLB((gltf) => {
  const root = gltf.scene;
  const terraces = [];
  const hide = [];

  root.traverse((obj) => {
    if (obj.isLight) { obj.visible = false; obj.intensity = 0; return; }
    if (!obj.isMesh) return;
    const n = obj.name;
    obj.castShadow = obj.receiveShadow = true;

    if (n === 'JewelDomeGlass') { obj.material = M.glass; obj.castShadow = false; obj.receiveShadow = false; domeMesh = obj; }
    else if (n === 'JewelDiagrid') { obj.material = M.steel; obj.receiveShadow = false; }
    else if (n === 'OculusCollar') { obj.material = M.brushed; }
    else if (n === 'RainVortexCore' || n === 'RainVortexStreaks' || n === 'PoolGlowRing' || n.startsWith('VortexMist_')
      || n.startsWith('ForestFoliage') || n === 'ForestTrunks') { hide.push(obj); }
    else if (n === 'VortexPool') { poolMesh = obj; hide.push(obj); }
    else if (n === 'VortexPoolRim') { hide.push(obj); }
    else if (n.startsWith('ForestTerrace')) { retopoTerrace(obj); terraces.push(obj); }
    else if (n.startsWith('TerraceLED')) { obj.material = M.led; obj.castShadow = false; ledMeshes.push(obj); }
    else if (n === 'AtriumFloor') { hide.push(obj); }
    else if (n === 'SkytrainViaduct') {
      obj.material = M.concrete;
      obj.position.y += VIADUCT_DY;
      obj.geometry.computeBoundingBox();
      viaductTopY = obj.geometry.boundingBox.max.y + VIADUCT_DY;
    }
    else if (n.startsWith('ViaductPillar')) { obj.material = M.concrete; obj.position.y += VIADUCT_DY; }
    else if (n === 'ChangiSkytrain' || n === 'SkytrainWindows') { hide.push(obj); }
  });
  hide.forEach((o) => { o.visible = false; });

  scene.add(root);
  root.updateMatrixWorld(true);
  terraceMeshes = terraces;
  WALK.push(...terraces);
  TERR = analyseTerraces(terraces);
  buildFunnelAndShaft();
  buildTrails();
  buildCanopyBridge();
  buildVegetation(terraces);
  buildVisitors();
  buildChristmas();
  buildSkytrain();
  applyMode(currentMode);
  initGame();
  loadingEl.classList.add('hidden');
}, (xhr) => {
  const pct = xhr.total ? Math.round((xhr.loaded / xhr.total) * 100) : Math.round(xhr.loaded / 14259);
  const el = document.getElementById('load-pct'); if (el) el.textContent = Math.min(100, pct) + '%';
}, (err) => {
  console.error('Failed to load GLB:', err);
  loadingEl.innerHTML = '<p style="color:#ff8a8a">无法加载场景，请刷新页面。</p>';
});

// ------------------------------------------------------------
// 9. Atmosphere modes
// ------------------------------------------------------------
let currentMode = 'daylight';
let trainEnabled = true;

const MODES = {
  daylight: {
    sky: { elevation: 58, azimuth: 140, turbidity: 5, rayleigh: 1.4, envIntensity: 1.0 },
    sun: [0xfff2dd, 3.4], hemi: [0xdfefff, 0x3a4a2e, 0.35],
    fog: [0xd2dde3, 0.0045], exposure: 0.62, bloom: 0.1,
    water: { light: 1.25, tint: [0.93, 0.97, 1.0] }, vortex: [0xffffff, 0], led: 0,
  },
  twilight: {
    sky: { elevation: 1.2, azimuth: 250, turbidity: 9, rayleigh: 2.8, envIntensity: 0.7 },
    sun: [0xff9a55, 0.9], hemi: [0x6f86b8, 0x2a2a22, 0.25],
    fog: [0x3a4560, 0.007], exposure: 1.1, bloom: 0.18,
    water: { light: 0.95, tint: [0.78, 0.9, 1.0] }, vortex: [0xbfe3ff, 30], led: 0.7,
  },
  christmas: {
    sky: { elevation: -4, azimuth: 250, turbidity: 2, rayleigh: 1.2, envIntensity: 0.3 },
    sun: [0x8090ff, 0.0], hemi: [0x3a4a7a, 0x101010, 0.2],
    fog: [0x0a1020, 0.008], exposure: 1.25, bloom: 0.45,
    water: { light: 1.05, tint: [1, 0.85, 0.7] }, vortex: [0xffd9a0, 22], led: 0,
  },
  lightshow: {
    sky: { elevation: -6, azimuth: 250, turbidity: 2, rayleigh: 0.6, envIntensity: 0.25 },
    sun: [0x8090ff, 0.0], hemi: [0x30305a, 0x0c0c10, 0.12],
    fog: [0x05070d, 0.01], exposure: 1.25, bloom: 0.35,
    water: { light: 1.15, tint: [1, 0.4, 0.9] }, vortex: [0xff4fd8, 32], led: 0.3,
  },
};

function applyMode(mode) {
  currentMode = mode;
  const cfg = MODES[mode];
  updateSky(cfg.sky);
  sunLight.position.copy(sunDir).multiplyScalar(80);
  sunLight.color.setHex(cfg.sun[0]);
  sunLight.intensity = cfg.sun[1];
  sunLight.castShadow = cfg.sun[1] > 0.05;
  hemiLight.color.setHex(cfg.hemi[0]);
  hemiLight.groundColor.setHex(cfg.hemi[1]);
  hemiLight.intensity = cfg.hemi[2];
  scene.fog.color.setHex(cfg.fog[0]);
  scene.fog.density = cfg.fog[1];
  renderer.toneMappingExposure = cfg.exposure;
  bloomPass.strength = cfg.bloom;
  waterU.uLight.value = cfg.water.light;
  waterU.uTint.value.setRGB(...cfg.water.tint);
  vortexLights.forEach((l) => { l.color.setHex(cfg.vortex[0]); l.intensity = cfg.vortex[1]; });
  M.led.emissiveIntensity = cfg.led;
  xmasGroup.visible = mode === 'christmas';
  waterU.uShow.value = mode === 'lightshow' ? 1 : mode === 'christmas' ? 2 : 0;
  TM.glass.emissiveIntensity = mode === 'daylight' ? 0 : 0.22;
  ledMeshes.forEach((m) => { m.visible = cfg.led > 0; });
  trainCars.forEach((c) => { if (c.userData.deco) c.userData.deco.visible = mode === 'christmas'; });
  dropMat.color.setRGB(...cfg.water.tint).multiplyScalar(cfg.water.light);
  sprayMat.color.copy(dropMat.color);
  mistMat.color.copy(dropMat.color);
}

function setShowColor(col) {
  waterU.uTint.value.copy(col).lerp(new THREE.Color(1, 1, 1), 0.25);
  vortexLights.forEach((l) => l.color.copy(col));
  dropMat.color.copy(waterU.uTint.value);
  sprayMat.color.copy(dropMat.color);
  mistMat.color.copy(col).lerp(new THREE.Color(1, 1, 1), 0.5);
}

// ------------------------------------------------------------
// 10. Camera presets + HUD
// ------------------------------------------------------------
const CAM_PRESETS = {
  terrace: { pos: new THREE.Vector3(0.0, 8.2, 16.2), target: new THREE.Vector3(0.0, 9.8, -1.5) },
  oculus: { pos: new THREE.Vector3(4.2, 2.2, 7.6), target: new THREE.Vector3(0.0, 15.8, 0.0) },
  skytrain: { pos: new THREE.Vector3(-11.5, 9.4, 2.2), target: new THREE.Vector3(3.0, 7.6, -7.6) },
  overview: { pos: new THREE.Vector3(16.0, 19.5, 17.5), target: new THREE.Vector3(0.0, 7.0, 0.0) },
  bridge: { pos: new THREE.Vector3(BRIDGE.cx - 0.3 * BRIDGE.nx, BRIDGE.y + 0.68, BRIDGE.cz - 0.3 * BRIDGE.nz), target: new THREE.Vector3(0.0, 9.0, 0.0) },
  basement: { pos: new THREE.Vector3(1.6, 3.8, 6.4), target: new THREE.Vector3(0.0, -3.5, -0.5) },
};
let camTransition = null;
function goToPreset(name) {
  const p = CAM_PRESETS[name]; if (!p) return;
  camTransition = { startPos: camera.position.clone(), endPos: p.pos.clone(), startTarget: controls.target.clone(), endTarget: p.target.clone(), progress: 0 };
}



// ============================================================
// WALKTHROUGH LAYER — first-person walk through the valley (unofficial fan project)
// ============================================================
const $ = (id) => document.getElementById(id);
const EYE = 1.62 * M2U, WALK_V = 1.9 * M2U * 1.15, RUN_V = 4.2 * M2U, G_GRAV = 9.8 * M2U * 1.6, JUMP_V = 1.6, STEP_UP = 0.5;
const SPAWN = { a: Math.PI / 2 + 0.35, r: 7.35 };
const FACE_IN = Math.atan2(-Math.cos(SPAWN.a), -Math.sin(SPAWN.a));
const W = { state: 'loading', ready: false, muted: false, music: true, showMap: false, area: '' };
const keys = {};
const touch = { jx: 0, jy: 0, run: false };
let BSEG = null, canopyTop = 10.2, treeGy = 4.2;
let yaw = FACE_IN, pitch = 0.18;
const P = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), vy: 0, onGround: true, onDeck: false, onRamp: false, ph: 0, speed: 0, stepSide: 0 };

// ---------- ground & walls ----------
const rayG = new THREE.Raycaster(); rayG.far = 60;
const DOWN = new THREE.Vector3(0, -1, 0), _o = new THREE.Vector3();
let lastHit = null;
function terrainTop(x, z) {
  _o.set(x, 40, z); rayG.set(_o, DOWN);
  const h = rayG.intersectObjects(WALK, false);
  lastHit = h.length ? h[0].object : null;
  return h.length ? h[0].point.y : null;
}
function deckAt(x, z) {
  if (!BSEG) return null;
  for (let i = 0; i < BSEG.length; i++) {
    const [ax, az, bx, bz] = BSEG[i];
    const vx = bx - ax, vz = bz - az, t = ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz);
    if (t < -0.02 || t > 1.02) continue;
    if (Math.hypot(x - ax - t * vx, z - az - t * vz) < BRIDGE.w / 2 - 0.14) return i === 0 ? BRIDGE.y : BRIDGE.y + (canopyTop - BRIDGE.y) * Math.max(0, Math.min(1, t));
  }
  return null;
}
function groundAt(x, z, feet) {
  let g = terrainTop(x, z);
  const b = deckAt(x, z);
  if (b !== null && feet > b - 0.75) g = g === null ? b : Math.max(g, b);
  return g;
}
const zcTrack = (x) => -(7.2 + 0.012 * x * x);
function isBlocked(x, z, feet, g, fromDeck, fromRamp) {
  if (g === null) return true;
  if (g > feet + STEP_UP) return true;
  if (fromRamp && g < feet - 0.45) return true;
  const r = Math.hypot(x, z);
  if (r < 6.95 && feet < 2.0) return true;
  if (r > 27.0) return true;
  if (fromDeck && deckAt(x, z) === null && g < feet - 0.5) return true;
  if (Math.abs(z - zcTrack(x)) < 1.05 && Math.abs(x) < PORTAL_X + 0.6 && feet > viaductTopY - 1.4 && feet < viaductTopY + 2.0) return true;
  for (const px of [-10, 10]) if (Math.hypot(x - px, z + 8.4) < 0.75 && feet < viaductTopY) return true;
  return false;
}
function trailPoint(k, a, lat = 0) {
  const r = trailR(k, a) + lat;
  return new THREE.Vector3(Math.cos(a) * r, TERR[k].top + 0.03, Math.sin(a) * r);
}
function levelOf(feet) { let k = -1; TERR.forEach((T, i) => { if (Math.abs(feet - T.top) < 0.7) k = i; }); return k; }

// ---------- ramps from Level 1 up to the first terrace (with handrails) ----------
function buildL1Ramps() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xbdb4a5, map: tileTex, roughness: 0.7, side: THREE.DoubleSide });
  const T1 = TERR[0];
  for (const a0 of [SPAWN.a + 0.25, SPAWN.a + Math.PI]) {
    const N = 40, span = 0.9, r = 7.55, v = [], idx = [], railIn = [];
    for (let i = 0; i <= N; i++) {
      const f = i / N, a = a0 + f * span, y = (T1.top + 0.03) * Math.min(1, f / 0.85);
      v.push(Math.cos(a) * (r - 0.36), y, Math.sin(a) * (r - 0.36), Math.cos(a) * (r + 0.36), y, Math.sin(a) * (r + 0.36));
      if (i) { const p = 2 * (i - 1); idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2); }
      railIn.push(new THREE.Vector3(Math.cos(a) * (r - 0.36), y + 0.45, Math.sin(a) * (r - 0.36)));
    }
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railIn), 60, 0.02, 6), steelLight));
    for (let i = 0; i < railIn.length; i += 5) { const p = railIn[i]; const post = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.45, 0.03), steelLight); post.position.set(p.x, p.y - 0.225, p.z); scene.add(post); }
    const aE = a0 + span, rT = trailR(0, aE);
    const c = Math.cos(aE), s = Math.sin(aE), tx = -s * 0.36, tz = c * 0.36, base = v.length / 3, y = T1.top + 0.035;
    v.push(c * 7.2 - tx, y, s * 7.2 - tz, c * 7.2 + tx, y, s * 7.2 + tz, c * (rT + 0.2) - tx, y, s * (rT + 0.2) - tz, c * (rT + 0.2) + tx, y, s * (rT + 0.2) + tz);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.userData.railed = true; scene.add(m); WALK.push(m);
  }
}

// ---------- input ----------
addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if ((e.code === 'Escape' || e.code === 'KeyP') && ['walk', 'pause'].includes(W.state)) togglePause();
  if (e.code === 'KeyM' && W.state === 'walk') toggleMap();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
const canvas = renderer.domElement;
let dragging = false, lastX = 0, lastY = 0;
function lockPointer() { if (LOW) return; try { const p = canvas.requestPointerLock?.(); p && p.catch && p.catch(() => {}); } catch (e) {} }
function unlockPointer() { try { document.exitPointerLock?.(); } catch (e) {} }
canvas.addEventListener('click', () => { if (W.state === 'walk' && document.pointerLockElement !== canvas) lockPointer(); });
const clampP = (v) => THREE.MathUtils.clamp(v, -1.25, 1.35);
addEventListener('mousemove', (e) => {
  if (W.state !== 'walk') return;
  const zk = camera.fov / FOV_DEF;
  if (document.pointerLockElement === canvas) { yaw -= e.movementX * 0.0022 * zk; pitch = clampP(pitch - e.movementY * 0.0022 * zk); }
  else if (dragging) { yaw -= (e.clientX - lastX) * 0.004 * zk; pitch = clampP(pitch - (e.clientY - lastY) * 0.004 * zk); lastX = e.clientX; lastY = e.clientY; }
});
canvas.addEventListener('mousedown', (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; });
// ---------- zoom (a camera lens: narrower field of view = closer) ----------
const FOV_MIN = 18, FOV_MAX = 80, FOV_DEF = 70;
let fovTarget = FOV_DEF;
function zoomBy(f) {
  if (W.state === 'walk') { fovTarget = THREE.MathUtils.clamp(fovTarget * f, FOV_MIN, FOV_MAX); return; }
  if (orbitTr) return;                         // orbit view: move the camera toward / away from what it looks at
  const d = camera.position.clone().sub(controls.target);
  d.setLength(THREE.MathUtils.clamp(d.length() * f, controls.minDistance, controls.maxDistance));
  flyTo(controls.target.clone().add(d), controls.target.clone(), 0.45);
}
canvas.addEventListener('wheel', (e) => { if (W.state === 'walk') { e.preventDefault(); zoomBy(Math.exp(e.deltaY * 0.0012)); } }, { passive: false });
let pinchD = 0;
canvas.addEventListener('touchstart', (e) => { if (W.state === 'walk' && e.touches.length === 2) { pinchD = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); look.id = null; } }, { passive: true });
canvas.addEventListener('touchmove', (e) => {
  if (e.touches.length === 2 && pinchD > 0 && joy.id === null) {
    const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    zoomBy(pinchD / d); pinchD = d;
  }
}, { passive: true });
canvas.addEventListener('touchend', (e) => { if (e.touches.length < 2) pinchD = 0; }, { passive: true });
for (const [id, f] of [['z-in', 0.8], ['z-out', 1.25], ['h-zin', 0.8], ['h-zout', 1.25]]) $(id).addEventListener('click', () => zoomBy(f));
$('z-reset').addEventListener('click', () => { if (W.state === 'walk') { fovTarget = FOV_DEF; return; } const S = TOUR[W.state === 'tour' ? tourI : 0]; flyTo(S.pos, S.target, 1.2); });
function updateZoom(dt) {
  if (Math.abs(camera.fov - fovTarget) > 0.01) { camera.fov += (fovTarget - camera.fov) * Math.min(1, dt * 8); camera.updateProjectionMatrix(); }
}
addEventListener('mouseup', () => { dragging = false; });
const joy = { id: null, ox: 0, oy: 0 }, look = { id: null, x: 0, y: 0 };
canvas.addEventListener('touchstart', (e) => {
  for (const t of e.changedTouches) {
    if (W.state === 'walk' && t.clientX < innerWidth * 0.42 && joy.id === null) { joy.id = t.identifier; joy.ox = t.clientX; joy.oy = t.clientY; placeJoy(t.clientX, t.clientY, 0, 0); }
    else if (W.state === 'walk' && look.id === null) { look.id = t.identifier; look.x = t.clientX; look.y = t.clientY; }
  }
}, { passive: true });
canvas.addEventListener('touchmove', (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === joy.id) {
      let dx = t.clientX - joy.ox, dy = t.clientY - joy.oy; const m = Math.hypot(dx, dy), R = 55;
      if (m > R) { dx *= R / m; dy *= R / m; }
      touch.jx = dx / R; touch.jy = -dy / R; placeJoy(joy.ox, joy.oy, dx, dy);
    } else if (t.identifier === look.id) {
      if (e.touches.length > 1) continue;
      const zk = camera.fov / FOV_DEF;
      yaw -= (t.clientX - look.x) * 0.005 * zk; pitch = clampP(pitch - (t.clientY - look.y) * 0.004 * zk);
      look.x = t.clientX; look.y = t.clientY;
    }
  }
}, { passive: true });
const endTouch = (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === joy.id) { joy.id = null; touch.jx = touch.jy = 0; $('joy').style.opacity = 0; }
    if (t.identifier === look.id) look.id = null;
  }
};
canvas.addEventListener('touchend', endTouch); canvas.addEventListener('touchcancel', endTouch);
function placeJoy(x, y, dx, dy) { const j = $('joy'); j.style.opacity = 1; j.style.left = x - 60 + 'px'; j.style.top = y - 60 + 'px'; $('knob').style.transform = `translate(${dx}px, ${dy}px)`; }
$('b-run').addEventListener('click', () => { touch.run = !touch.run; $('b-run').classList.toggle('on', touch.run); $('b-run').textContent = touch.run ? '走' : '跑'; });

// ---------- movement ----------
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _mv = new THREE.Vector3();
function updateWalker(dt) {
  let ix = 0, iz = 0;
  if (keys.KeyW || keys.ArrowUp) iz += 1; if (keys.KeyS || keys.ArrowDown) iz -= 1;
  if (keys.KeyA || keys.ArrowLeft) ix -= 1; if (keys.KeyD || keys.ArrowRight) ix += 1;
  ix += touch.jx; iz += touch.jy;
  const m = Math.hypot(ix, iz); if (m > 1) { ix /= m; iz /= m; }
  _f.set(Math.sin(yaw), 0, Math.cos(yaw)); _r.set(-Math.cos(yaw), 0, Math.sin(yaw));
  _mv.copy(_f).multiplyScalar(iz).addScaledVector(_r, ix);
  const run = keys.ShiftLeft || keys.ShiftRight || touch.run;
  let vmax = run ? RUN_V : WALK_V;
  if (!P.onDeck && P.pos.y > 0.5 && !P.onRamp && !onTrail(P.pos.x, P.pos.z, 0.05)) vmax *= 0.6;   // pushing through planting
  const acc = P.onGround ? 8 : 2;
  P.vel.x += (_mv.x * vmax - P.vel.x) * Math.min(1, acc * dt);
  P.vel.z += (_mv.z * vmax - P.vel.z) * Math.min(1, acc * dt);
  const fromDeck = P.onDeck, fromRamp = P.onRamp && P.onGround;
  for (const ax of ['x', 'z']) {
    const nx = ax === 'x' ? P.pos.x + P.vel.x * dt : P.pos.x, nz = ax === 'z' ? P.pos.z + P.vel.z * dt : P.pos.z;
    const g = groundAt(nx, nz, P.pos.y);
    if (!isBlocked(nx, nz, P.pos.y, g, fromDeck, fromRamp)) { P.pos.x = nx; P.pos.z = nz; } else P.vel[ax] *= 0.2;
  }
  if (P.onGround && keys.Space && !P.jumpHeld) { P.vy = JUMP_V; P.onGround = false; }
  P.jumpHeld = keys.Space;
  P.vy -= G_GRAV * dt; P.pos.y += P.vy * dt;
  const g = groundAt(P.pos.x, P.pos.z, P.pos.y + 0.05) ?? 0;
  const hitObj = lastHit;
  if (P.pos.y <= g || (P.onGround && P.vy <= 0 && P.pos.y - g < 0.3)) { if (!P.onGround && P.vy < -1.5) footstep(1.4); P.pos.y = g; P.vy = 0; P.onGround = true; }
  else P.onGround = false;
  P.onRamp = !!(hitObj && hitObj.userData.railed && Math.abs(P.pos.y - g) < 0.05);
  const d = deckAt(P.pos.x, P.pos.z); P.onDeck = d !== null && Math.abs(P.pos.y - d) < 0.1;
  P.speed = Math.hypot(P.vel.x, P.vel.z);
  // stride phase drives head-bob and footsteps (one step ≈ 0.75 m)
  const prev = P.ph;
  P.ph += (P.speed / (0.75 * M2U)) * Math.PI * dt;
  if (P.onGround && P.speed > 0.1 && Math.floor(prev / Math.PI) !== Math.floor(P.ph / Math.PI)) footstep(P.speed / WALK_V);
}
// visitors step aside if you walk into them
function updateCrowd() {
  for (const p of people) {
    if (p.wx === undefined) continue;
    const dx = p.wx - P.pos.x, dz = p.wz - P.pos.z, d = Math.hypot(dx, dz);
    if (d > 0.3 || Math.abs(p.wy - P.pos.y) > 0.5) continue;
    const push = (0.3 - d) + 0.04;
    p.ox = (p.ox || 0) + (dx / (d || 1)) * push; p.oz = (p.oz || 0) + (dz / (d || 1)) * push;
    if (P.speed > RUN_V * 0.8 && !(p.cd > 0)) { p.st = 0.6; p.cd = 2; }
    P.vel.multiplyScalar(0.7);
  }
}

// ---------- first-person camera ----------
function updateCamera(dt, t) {
  if (['tour', 'explore', 'tourend'].includes(W.state) || (W.state === 'pause' && W.prev !== 'walk')) { orbitCamera(dt); return; }
  if (W.state !== 'walk' && W.state !== 'pause') {
    const a = t * 0.04;
    camera.position.lerp(new THREE.Vector3(Math.cos(a) * 8.6, 12.6, Math.sin(a) * 8.6), Math.min(1, dt * 1.5));
    camera.lookAt(0, 5.5, 0); return;
  }
  const bobK = Math.min(1, P.speed / WALK_V) * (P.onGround ? 1 : 0);
  const bobY = Math.abs(Math.sin(P.ph)) * 0.018 * bobK, bobX = Math.cos(P.ph) * 0.008 * bobK;
  camera.position.set(P.pos.x + Math.cos(yaw) * bobX, P.pos.y + EYE + bobY, P.pos.z - Math.sin(yaw) * bobX);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(pitch, yaw + Math.PI, Math.sin(P.ph) * 0.004 * bobK);
}

// ---------- ambient sound: waterfall roar, crowd murmur, Skytrain, footsteps ----------
let AC = null, master = null, roarG = null, hissG = null, roarPan = null, crowdG = null, trainG = null;
function noiseBuffer(sec, brown) {
  const n = AC.sampleRate * sec, buf = AC.createBuffer(2, n, AC.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); let last = 0; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; } }
  return buf;
}
function initAudio() {
  if (AC) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    master = AC.createGain(); master.gain.value = 0.9; master.connect(AC.destination);
    roarPan = AC.createStereoPanner ? AC.createStereoPanner() : AC.createGain(); roarPan.connect(master);
    // waterfall: deep rumble + bright hiss
    const src1 = AC.createBufferSource(); src1.buffer = noiseBuffer(4, true); src1.loop = true;
    const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
    roarG = AC.createGain(); roarG.gain.value = 0; src1.connect(lp); lp.connect(roarG); roarG.connect(roarPan); src1.start();
    const src2 = AC.createBufferSource(); src2.buffer = noiseBuffer(3, false); src2.loop = true;
    const bp = AC.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 0.6;
    hissG = AC.createGain(); hissG.gain.value = 0; src2.connect(bp); bp.connect(hissG); hissG.connect(roarPan); src2.start();
    // crowd murmur
    const src3 = AC.createBufferSource(); src3.buffer = noiseBuffer(5, true); src3.loop = true;
    const bp2 = AC.createBiquadFilter(); bp2.type = 'bandpass'; bp2.frequency.value = 420; bp2.Q.value = 1.2;
    crowdG = AC.createGain(); crowdG.gain.value = 0.05; src3.connect(bp2); bp2.connect(crowdG); crowdG.connect(master); src3.start();
    // Skytrain: rubber tyres on the guideway, a soft rolling hum
    const src4 = AC.createBufferSource(); src4.buffer = noiseBuffer(4, true); src4.loop = true;
    const lp4 = AC.createBiquadFilter(); lp4.type = 'lowpass'; lp4.frequency.value = 380;
    trainG = AC.createGain(); trainG.gain.value = 0; src4.connect(lp4); lp4.connect(trainG); trainG.connect(master); src4.start();
  } catch (e) { AC = null; }
}
function tone(f, t0, dur, type, vol, dest) {
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + dur + 0.05);
}
// ---------- Christmas music (圣诞 mode only): public-domain carols played as a soft music box ----------
const CAROLS = [
  { name: 'Jingle Bells (1857)', beat: 0.27, notes: [['E5', 1], ['E5', 1], ['E5', 2], ['E5', 1], ['E5', 1], ['E5', 2], ['E5', 1], ['G5', 1], ['C5', 1.5], ['D5', 0.5], ['E5', 4],
    ['F5', 1], ['F5', 1], ['F5', 1.5], ['F5', 0.5], ['F5', 1], ['E5', 1], ['E5', 1], ['E5', 0.5], ['E5', 0.5], ['E5', 1], ['D5', 1], ['D5', 1], ['E5', 1], ['D5', 2], ['G5', 2],
    ['E5', 1], ['E5', 1], ['E5', 2], ['E5', 1], ['E5', 1], ['E5', 2], ['E5', 1], ['G5', 1], ['C5', 1.5], ['D5', 0.5], ['E5', 4],
    ['F5', 1], ['F5', 1], ['F5', 1.5], ['F5', 0.5], ['F5', 1], ['E5', 1], ['E5', 1], ['E5', 0.5], ['E5', 0.5], ['G5', 1], ['G5', 1], ['F5', 1], ['D5', 1], ['C5', 4]] },
  { name: 'Silent Night (1818)', beat: 0.3, notes: [['G4', 3], ['A4', 1], ['G4', 2], ['E4', 6], ['G4', 3], ['A4', 1], ['G4', 2], ['E4', 6],
    ['D5', 4], ['D5', 2], ['B4', 6], ['C5', 4], ['C5', 2], ['G4', 6], ['A4', 4], ['A4', 2], ['C5', 3], ['B4', 1], ['A4', 2], ['G4', 3], ['A4', 1], ['G4', 2], ['E4', 6],
    ['A4', 4], ['A4', 2], ['C5', 3], ['B4', 1], ['A4', 2], ['G4', 3], ['A4', 1], ['G4', 2], ['E4', 6],
    ['D5', 4], ['D5', 2], ['F5', 3], ['D5', 1], ['B4', 2], ['C5', 6], ['E5', 6], ['C5', 3], ['G4', 1], ['E4', 2], ['G4', 3], ['F4', 1], ['D4', 2], ['C4', 12]] },
  { name: 'We Wish You a Merry Christmas (traditional)', beat: 0.4, notes: [['D4', 1], ['G4', 1], ['G4', 0.5], ['A4', 0.5], ['G4', 0.5], ['F#4', 0.5], ['E4', 1], ['E4', 1], ['E4', 1],
    ['A4', 1], ['A4', 0.5], ['B4', 0.5], ['A4', 0.5], ['G4', 0.5], ['F#4', 1], ['D4', 1], ['D4', 1], ['B4', 1], ['B4', 0.5], ['C5', 0.5], ['B4', 0.5], ['A4', 0.5],
    ['G4', 1], ['E4', 1], ['D4', 0.5], ['D4', 0.5], ['E4', 1], ['A4', 1], ['F#4', 1], ['G4', 3]] },
];
const noteHz = (n) => {
  const m = /^([A-G])(#?)(\d)$/.exec(n), base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] ? 1 : 0);
  return 440 * Math.pow(2, (base + (+m[3] + 1) * 12 - 69) / 12);
};
let carolG = null, carolT = 0, carolI = 0, carolN = 0;
function carolChain() {
  carolG = AC.createGain(); carolG.gain.value = 0;
  const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
  const dl = AC.createDelay(1); dl.delayTime.value = 0.29; const fb = AC.createGain(); fb.gain.value = 0.28;   // a little room echo
  carolG.connect(lp); lp.connect(master); lp.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(master);
}
function bell(f, t0, dur, vol) {           // music-box tone: fundamental + soft overtone, quick attack, long decay
  for (const [mul, v] of [[1, 1], [2, 0.28], [3, 0.08]]) {
    const o = AC.createOscillator(), gn = AC.createGain();
    o.type = 'sine'; o.frequency.value = f * mul;
    gn.gain.setValueAtTime(0.0001, t0); gn.gain.linearRampToValueAtTime(vol * v, t0 + 0.008); gn.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(0.6, dur * 1.6));
    o.connect(gn); gn.connect(carolG); o.start(t0); o.stop(t0 + Math.max(0.65, dur * 1.6) + 0.05);
  }
}
function updateCarols(t) {
  const on = W.light === 'xmas' && !W.muted;
  if (!carolG) carolChain();
  carolG.gain.setTargetAtTime(on ? 0.16 : 0, t, on ? 0.4 : 0.25);
  if (!on) { carolT = Math.max(carolT, t + 0.3); return; }
  if (carolT < t) carolT = t + 0.2;
  while (carolT < t + 0.6) {
    const song = CAROLS[carolI % CAROLS.length];
    const [n, d] = song.notes[carolN];
    const dur = d * song.beat;
    bell(noteHz(n), carolT, dur, 0.5);
    if (carolN % 2 === 0) bell(noteHz(n) / 2, carolT, dur, 0.18);    // a quiet lower voice
    carolT += dur; carolN++;
    if (carolN >= song.notes.length) { carolN = 0; carolI++; carolT += 2.5; }
  }
}

const _v3a = new THREE.Vector3();
function updateAudio() {
  if (!AC) return;
  const t = AC.currentTime;
  updateCarols(t);
  // waterfall loudness from distance to the falling water (≈ inverse-square, with a floor so it is heard everywhere)
  const ear = camera.position, r = Math.hypot(ear.x, ear.z), d = Math.max(0.5, r - 2.4);
  const near = 1 / (1 + (d / 4.5) ** 2);
  roarG.gain.setTargetAtTime(W.muted ? 0 : 0.10 + 0.75 * near, t, 0.15);
  hissG.gain.setTargetAtTime(W.muted ? 0 : 0.02 + 0.22 * near, t, 0.15);
  if (roarPan.pan) {
    const fwd = camera.getWorldDirection(_v3a), camYaw = Math.atan2(fwd.x, fwd.z);
    const toFall = Math.atan2(-ear.x, -ear.z), rel = Math.sin(toFall - camYaw);
    roarPan.pan.setTargetAtTime(THREE.MathUtils.clamp(-rel * 0.8, -0.8, 0.8), t, 0.1);
  }
  crowdG.gain.setTargetAtTime(W.muted ? 0 : 0.045, t, 0.3);
  let dTrain = Infinity;
  for (const c of trainCars) if (c.visible) dTrain = Math.min(dTrain, c.position.distanceTo(ear));
  trainG.gain.setTargetAtTime(W.muted ? 0 : 0.5 / (1 + (dTrain / 3.5) ** 2), t, 0.1);
}
function footstep(k) {
  if (!AC || W.muted) return;
  const t = AC.currentTime, src = AC.createBufferSource();
  src.buffer = stepBuf || (stepBuf = noiseBuffer(0.12, false));
  const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = P.onDeck ? 2400 : 900 + Math.random() * 300;
  const g = AC.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.06 * Math.min(1.5, k), t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
  src.connect(f); f.connect(g); g.connect(master); src.start(t); src.stop(t + 0.12);
}
let stepBuf = null;

// ---------- guided virtual tour ----------
const TOUR = [];
function lookAngles(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  return [Math.atan2(dx, dz), Math.atan2(dy, Math.hypot(dx, dz))];
}
function buildTour() {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const stop = (title, text, pos, target, extra = {}) => TOUR.push({ title, text, pos, target, ...extra });
  stop('雨漩涡',
    '这座40米高的瀑布是全球最高的室内瀑布。玻璃屋顶收集的雨水被汇聚到同一个开口，化作一道环形水幕倾泻而下。流量最大时，每分钟约有38,000升水落下。',
    V(0, 8.2, 16.2), V(0, 9.6, -1.5));
  stop('天窗与玻璃屋顶',
    '抬头看。屋顶是一座甜甜圈形状的钢结构玻璃网壳，长约200米、宽约150米，由9,000多块玻璃组成，几乎每一块的尺寸都略有不同。瀑布从中央直径12米的开口落下，这个开口称为“天窗”（oculus）。',
    V(3.6, 1.6, 7.0), V(0, 15.5, 0));
  stop('亚克力漏斗',
    '水流不会停在地面层，而是继续下落七层楼，进入一个由单块亚克力制成的漏斗。这是有史以来最大的一块整体亚克力，同时也把日光引入地下楼层。在地下二层，你可以伸手触摸它。',
    V(1.6, 3.8, 6.4), V(0, -3.8, -0.4));
  stop('森林谷',
    '梯田式花园环绕瀑布，层层升高五层楼，种满成千上万的树木和植物，是亚洲最大的室内花园之一。两条步道从一楼一路攀升约30米，直达顶层。',
    V(-13.5, 10.5, 9.5), V(2, 4.5, -2));
  stop('空中列车（Skytrain）',
    '机场的无人驾驶旅客捷运列车往返于各航站楼之间，从山谷中穿行而过。橡胶轮胎让它运行得十分安静。列车不在这里停靠，所以每位乘客都能免费欣赏这片风景。',
    V(-11.5, 9.4, 2.2), V(3, 7.6, -7.6), { train: true });
  stop('天幕桥（Canopy Bridge）',
    '这座50米长的天幕桥由不锈钢拉杆悬吊，离地23米。桥中段有20米长的玻璃地板，两端会飘出雾气。很少有地方能让你离落下的水幕这么近。',
    V(-1.5, 12.8, 2.5), V(BRIDGE.cx - 1, BRIDGE.y - 0.2, BRIDGE.cz + 1));
  stop('天幕层',
    '顶层是一座花园乐园，设有迷宫、网阵和滑梯。从这里可以一览整个山谷：层层梯田、瀑布，以及头顶拱起的玻璃屋顶。',
    V(16, 19.5, 17.5), V(0, 7, 0));
  stop('灯光音乐秀',
    '每天傍晚，投影机把落下的水幕变成一块360度的巨型屏幕，色彩与图案随着音乐沿瀑布流淌而下。',
    V(0, 6.8, 15.5), V(0, 9.5, 0), { show: true });
}
let tourI = 0, orbitTr = null, lightBeforeShow = null;
function flyTo(pos, target, dur = 2.4) {
  orbitTr = { t: 0, dur, fp: camera.position.clone(), ft: controls.target.clone(), tp: pos.clone(), tt: target.clone() };
  controls.enabled = false;
}
function goStop(i) {
  i = Math.max(0, Math.min(TOUR.length - 1, i));
  const S = TOUR[i], prev = TOUR[tourI];
  if (prev && prev.show && !S.show && lightBeforeShow) { setLight(lightBeforeShow); lightBeforeShow = null; }
  if (S.show && W.light !== 'show') { lightBeforeShow = W.light; setLight('show'); }
  if (S.train && Math.abs(trainState.x) > PORTAL_X - 2) { trainState.x = -PORTAL_X - 6; trainState.dir = 1; trainState.wait = 0; }
  tourI = i;
  flyTo(S.pos, S.target);
  $('t-n').textContent = `第 ${i + 1} 站，共 ${TOUR.length} 站`;
  $('t-title').textContent = S.title; $('t-text').textContent = S.text;
  $('t-prev').disabled = i === 0; $('t-next').textContent = i === TOUR.length - 1 ? '完成' : '下一站';
}
function fromTitle() { if (W.state === 'title') controls.target.set(0, 5.5, 0); }
function startTour(i = 0) { fromTitle(); hide('title'); hide('tourend'); show('tourcard'); W.state = 'tour'; goStop(i); }
function explore() {
  fromTitle();
  if (W.state === 'title') flyTo(TOUR[0].pos, TOUR[0].target);
  if (lightBeforeShow) { setLight(lightBeforeShow); lightBeforeShow = null; }
  hide('title'); hide('tourcard'); hide('tourend'); W.state = 'explore'; if (!orbitTr) controls.enabled = true;
}
function orbitCamera(dt) {
  if (orbitTr) {
    orbitTr.t = Math.min(1, orbitTr.t + dt / orbitTr.dur);
    const t = orbitTr.t, e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    const lift = Math.sin(Math.PI * e) * Math.min(5, orbitTr.fp.distanceTo(orbitTr.tp) * 0.2);
    camera.position.lerpVectors(orbitTr.fp, orbitTr.tp, e); camera.position.y += lift;
    controls.target.lerpVectors(orbitTr.ft, orbitTr.tt, e);
    camera.lookAt(controls.target);
    if (t >= 1) { orbitTr = null; controls.enabled = W.state !== 'pause'; controls.update(); }
  } else controls.update();
}

// ---------- UI ----------
function show(id) { $(id).hidden = false; }
function hide(id) { $(id).hidden = true; }
function areaName() {
  if (P.onDeck) return Math.abs(P.pos.y - BRIDGE.y) < 0.1 ? '天幕桥，离一楼23米' : '天幕桥引桥';
  const k = levelOf(P.pos.y);
  if (P.pos.y < 0.4) return '一楼，亚克力漏斗周围';
  if (k === 3) return '天幕层';
  if (k >= 0) return `森林谷，第 ${k + 1} 层梯田`;
  return '森林谷';
}
let capT = 0;
const mm = $('minimap'), mctx = mm.getContext('2d');
function drawHUD(dt) {
  const on = W.state === 'walk' || W.state === 'explore';
  $('hud').hidden = !on;
  $('hud').classList.toggle('orbit', W.state === 'explore');
  if (!on || W.state === 'explore') return;
  const a = areaName();
  if (a !== W.area) { W.area = a; $('cap').textContent = a; $('cap').classList.add('on'); capT = 3.5; }
  if (capT > 0) { capT -= dt; if (capT <= 0) $('cap').classList.remove('on'); }
  if (!W.showMap) return;
  const Wd = mm.width, cx = Wd / 2, cy = Wd / 2, S = Wd / 34;
  mctx.clearRect(0, 0, Wd, Wd);
  mctx.save(); mctx.beginPath(); mctx.arc(cx, cy, Wd / 2 - 1, 0, Math.PI * 2); mctx.clip();
  mctx.fillStyle = 'rgba(10,14,16,0.7)'; mctx.fillRect(0, 0, Wd, Wd);
  const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = -Math.cos(yaw), rz = Math.sin(yaw);
  const toMap = (x, z) => { const dx = x - P.pos.x, dz = z - P.pos.z; return [cx + (dx * rx + dz * rz) * S, cy - (dx * fx + dz * fz) * S]; };
  const path = (pts, col, w) => { mctx.strokeStyle = col; mctx.lineWidth = w; mctx.beginPath(); pts.forEach(([x, z], i) => { const [u, v] = toMap(x, z); i ? mctx.lineTo(u, v) : mctx.moveTo(u, v); }); mctx.stroke(); };
  const circle = (r) => Array.from({ length: 65 }, (_, i) => [Math.cos(i / 64 * Math.PI * 2) * r, Math.sin(i / 64 * Math.PI * 2) * r]);
  path(circle(2.5), 'rgba(160,215,255,.9)', 3); path(circle(6.74), 'rgba(160,215,255,.5)', 1.5);
  TERR.forEach((T, k) => path(Array.from({ length: 91 }, (_, i) => { const a = i / 90 * Math.PI * 2, r = trailR(k, a); return [Math.cos(a) * r, Math.sin(a) * r]; }), 'rgba(235,225,205,.55)', 1.5));
  path(Array.from({ length: 37 }, (_, i) => { const x = -PORTAL_X + i * (2 * PORTAL_X / 36); return [x, zcTrack(x)]; }), 'rgba(200,200,210,.7)', 2.5);
  if (BSEG) BSEG.forEach(([ax, az, bx, bz]) => path([[ax, az], [bx, bz]], '#fff', 2.5));
  mctx.restore();
  mctx.fillStyle = '#fff'; mctx.beginPath(); mctx.moveTo(cx, cy - 6); mctx.lineTo(cx + 4, cy + 4); mctx.lineTo(cx, cy + 2); mctx.lineTo(cx - 4, cy + 4); mctx.fill();
}
function toggleMap() { W.showMap = !W.showMap; $('minimap').hidden = !W.showMap; $('b-map').textContent = W.showMap ? '隐藏地图' : '地图'; }
function togglePause() {
  if (['walk', 'explore', 'tour'].includes(W.state)) { W.prev = W.state; W.state = 'pause'; show('pause'); unlockPointer(); controls.enabled = false; }
  else if (W.state === 'pause') { W.state = W.prev; hide('pause'); if (W.state === 'walk') lockPointer(); else if (!orbitTr) controls.enabled = true; }
}
function setLight(mode) {
  W.light = mode;
  for (const [id, m] of [['v-day', 'day'], ['v-dusk', 'dusk'], ['v-xmas', 'xmas']]) $(id).classList.toggle('on', mode === m);
  applyMode(mode === 'day' ? 'daylight' : mode === 'show' ? 'lightshow' : mode === 'xmas' ? 'christmas' : 'twilight');
  for (const [id, m] of [['b-day', 'day'], ['b-dusk', 'dusk'], ['b-show', 'show']]) $(id).classList.toggle('on', mode === m);
}
function enter(mode) {
  initAudio(); if (AC && AC.state === 'suspended') AC.resume();
  hide('tourcard'); hide('tourend'); orbitTr = null;
  if (mode) setLight(mode);
  hide('title'); W.state = 'walk'; lockPointer();
}
$('enter-tour').addEventListener('click', () => { initAudio(); if (AC && AC.state === 'suspended') AC.resume(); startTour(0); });
$('enter-walk').addEventListener('click', () => { initAudio(); if (AC && AC.state === 'suspended') AC.resume(); explore(); });
$('l-day').addEventListener('click', () => { setLight('day'); $('l-day').classList.add('on'); $('l-dusk').classList.remove('on'); });
$('l-dusk').addEventListener('click', () => { setLight('dusk'); $('l-dusk').classList.add('on'); $('l-day').classList.remove('on'); });
$('t-next').addEventListener('click', () => { if (tourI === TOUR.length - 1) { hide('tourcard'); show('tourend'); W.state = 'tourend'; if (lightBeforeShow) { setLight(lightBeforeShow); lightBeforeShow = null; } } else goStop(tourI + 1); });
$('t-prev').addEventListener('click', () => goStop(tourI - 1));
$('te-walk').addEventListener('click', explore);
$('te-again').addEventListener('click', () => { hide('tourend'); startTour(0); });
$('b-tour').addEventListener('click', () => startTour(tourI));
$('b-show').addEventListener('click', () => setLight('show'));
$('resume').addEventListener('click', () => togglePause());
$('b-day').addEventListener('click', () => setLight('day'));
$('b-dusk').addEventListener('click', () => setLight('dusk'));
$('b-sound').addEventListener('click', () => { W.muted = !W.muted; $('b-sound').textContent = W.muted ? '声音：关' : '声音：开'; });
$('b-map').addEventListener('click', toggleMap);
$('b-menu').addEventListener('click', togglePause);
$('quit').addEventListener('click', () => { hide('pause'); hide('tourcard'); controls.enabled = false; orbitTr = null; W.state = 'title'; show('title'); });
addEventListener('keydown', (e) => { if (W.state !== 'tour') return; if (e.code === 'ArrowRight' || e.code === 'KeyN') $('t-next').click(); if (e.code === 'ArrowLeft') { if (tourI > 0) goStop(tourI - 1); } });

let fpsAcc = 0, fpsN = 0, degraded = false;
function autoQuality(dt) {
  if (degraded || W.state === 'title') return;
  fpsAcc += dt; fpsN++;
  if (fpsN >= 150) {
    if (fpsAcc / fpsN > 1 / 28) { degraded = true; renderer.setPixelRatio(1); composer.setPixelRatio(1); composer.setSize(innerWidth, innerHeight); bloomPass.enabled = false; }
    fpsAcc = 0; fpsN = 0;
  }
}

function initGame() {
  BSEG = bridgeSegments();
  canopyTop = TERR[TERR.length - 1].top;
  treeGy = groundAtXZ(XMAS_TREE.x, XMAS_TREE.z);
  WALK.forEach((m) => { if (!terraceMeshes.includes(m) && m.geometry.type !== 'RingGeometry') m.userData.railed = true; });
  buildL1Ramps();
  P.pos.set(Math.cos(SPAWN.a) * SPAWN.r, 0, Math.sin(SPAWN.a) * SPAWN.r);
  MODES.lightshow.exposure = 1.45; MODES.lightshow.hemi = [0x404070, 0x101014, 0.3];
  MODES.christmas.exposure = 1.5; MODES.christmas.hemi = [0x5a6fa8, 0x1a1a14, 0.45]; MODES.christmas.fog = [0x0a1020, 0.006];
  setLight('day');
  camera.fov = 58; camera.near = 0.05; camera.updateProjectionMatrix();
  controls.enabled = false; controls.enableDamping = true; controls.dampingFactor = 0.07;
  controls.minDistance = 1.0; controls.maxDistance = 42; controls.maxPolarAngle = Math.PI * 0.92; controls.screenSpacePanning = true;
  controls.rotateSpeed = 0.7; controls.zoomSpeed = 0.9;
  buildTour();
  W.state = 'title'; W.ready = true;
  // open straight into the free 3D view
  for (const [id, m] of [['v-day', 'day'], ['v-dusk', 'dusk'], ['v-xmas', 'xmas']]) $(id).addEventListener('click', () => setLight(m));
  // sound is on by default; browsers only allow it to start after the first touch, click or key press
  W.muted = false; $('v-sound').textContent = '声音：开';
  const wake = () => { initAudio(); if (AC && AC.state === 'suspended') AC.resume(); };
  for (const ev of ['pointerdown', 'touchstart', 'keydown']) addEventListener(ev, wake, { passive: true });
  $('v-sound').addEventListener('click', () => {
    wake();
    W.muted = !W.muted; $('v-sound').textContent = W.muted ? '声音：关' : '声音：开';
  });
  $('v-about').addEventListener('click', () => {
    const c = $('credit'); c.hidden = !c.hidden; $('v-about').setAttribute('aria-expanded', String(!c.hidden));
  });
  explore();
  for (const id of ['enter-tour', 'enter-walk']) $(id).disabled = false;
  $('enter-tour').textContent = '开始导览';
}

function updateGame(dt, t) {
  if (!W.ready) { updateCamera(dt, t); return; }
  if (W.state === 'walk') updateZoom(dt);
  if (W.state === 'walk') { updateWalker(dt); updateCrowd(); autoQuality(dt); }
  updateCamera(dt, t);
  updateAudio();
  drawHUD(dt);
}

// ------------------------------------------------------------
// 11. Loop
// ------------------------------------------------------------
const clock = new THREE.Clock();
let trainPhase = 0.4;
const showColor = new THREE.Color();
const XMAS_WATER = [new THREE.Color(1.0, 0.22, 0.2), new THREE.Color(0.25, 1.0, 0.45), new THREE.Color(1.0, 0.75, 0.3)];

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.getElapsedTime();
  waterU.uTime.value = t;

  if (camTransition) {
    camTransition.progress = Math.min(1, camTransition.progress + dt * 1.2);
    const e = 1 - Math.pow(1 - camTransition.progress, 3);
    camera.position.lerpVectors(camTransition.startPos, camTransition.endPos, e);
    controls.target.lerpVectors(camTransition.startTarget, camTransition.endTarget, e);
    if (camTransition.progress >= 1) camTransition = null;
  }

  // droplets
  for (let i = 0; i < DROP_COUNT; i++) {
    drops.v[i] += G * dt;
    drops.y[i] -= drops.v[i] * dt;
    drops.r[i] += drops.vr[i] * dt;
    if (drops.y[i] < W_BOTTOM + 0.05) spawnDrop(i, false);
    const ang = drops.a[i] + (W_TOP - drops.y[i]) * 0.02;
    const c = Math.cos(ang), s = Math.sin(ang), r = drops.r[i];
    const len = Math.min(0.9, drops.v[i] * 0.045);
    const o = i * 6;
    dropPos[o] = c * r; dropPos[o + 1] = drops.y[i]; dropPos[o + 2] = s * r;
    dropPos[o + 3] = c * r; dropPos[o + 4] = drops.y[i] + len; dropPos[o + 5] = s * r;
  }
  dropGeo.attributes.position.needsUpdate = true;

  // spray
  for (let i = 0; i < SPRAY; i++) {
    const o = i * 3;
    spray.v[o + 1] -= G * dt;
    spray.p[o] += spray.v[o] * dt; spray.p[o + 1] += spray.v[o + 1] * dt; spray.p[o + 2] += spray.v[o + 2] * dt;
    if (spray.p[o + 1] < W_BOTTOM - 0.3 || Math.hypot(spray.p[o], spray.p[o + 2]) > funnelR(spray.p[o + 1])) spawnSpray(i);
  }
  sprayGeo.attributes.position.needsUpdate = true;

  // mist: rises, drifts outward, swirls
  for (let i = 0; i < MIST; i++) {
    const o = i * 3;
    const x = mistPos[o], z = mistPos[o + 2];
    const r = Math.hypot(x, z), a = Math.atan2(z, x) + dt * 0.12;
    const free = mistPos[o + 1] > 0.4;                    // once out of the shaft, it can spread
    const nr = Math.min(r + dt * (free ? 0.25 + mistSeed[i] * 0.3 : 0.06), free ? 9 : funnelR(mistPos[o + 1]) - 0.4);
    mistPos[o] = Math.cos(a) * nr; mistPos[o + 2] = Math.sin(a) * nr;
    mistPos[o + 1] += dt * (0.5 + mistSeed[i] * 0.4);
    if (mistPos[o + 1] > 4.5) spawnMist(i, false);
  }
  mistGeo.attributes.position.needsUpdate = true;

  M.pool.normalMap.offset.set(t * 0.013, t * 0.021);

  updateVisitors(dt, t);
  if (bridgeFog) {
    const { fp, fseed, fg, spawn, FOG } = bridgeFog;
    for (let i = 0; i < FOG; i++) {
      fp[i * 3 + 1] += dt * (0.12 + fseed[i] * 0.15); fp[i * 3] += Math.sin(t + i) * 0.1 * dt;
      if (fp[i * 3 + 1] > BRIDGE.y + 1.1) spawn(i);
    }
    fg.attributes.position.needsUpdate = true;
  }
  trainGroup.visible = trainEnabled;
  if (trainEnabled) updateSkytrain(dt);

  if (currentMode === 'christmas') {
    // slow red → green → gold cycle on the falls, like Jewel's festive light show
    const k = (t / 7) % 3, i0 = Math.floor(k), f = k - i0;
    const e = f * f * (3 - 2 * f);
    showColor.copy(XMAS_WATER[i0]).lerp(XMAS_WATER[(i0 + 1) % 3], e);
    setShowColor(showColor);
    waterU.uTint.value.copy(showColor).lerp(new THREE.Color(1, 0.95, 0.88), 0.5);
    dropMat.color.copy(waterU.uTint.value);
    sprayMat.color.copy(dropMat.color);
    if (snowGeo) {
      for (let i = 0; i < SNOW; i++) {
        const o = i * 3;
        snowPos[o + 1] -= snowVel[i] * dt;
        snowPos[o] += Math.sin(t * 0.7 + i) * 0.12 * dt;
        snowPos[o + 2] += Math.cos(t * 0.5 + i * 1.3) * 0.12 * dt;
        if (snowPos[o + 1] < 0) snowPos[o + 1] = 24;
      }
      snowGeo.attributes.position.needsUpdate = true;
    }
    const star = xmasGroup.getObjectByName('XmasStar');
    if (star) star.rotation.y = t * 0.6;
  }
  if (currentMode === 'lightshow') {
    showColor.setHSL((t * 0.06) % 1, 0.9, 0.58);
    setShowColor(showColor);
  }

  updateGame(dt, t);
  composer.render();
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  bloomPass.resolution.set(window.innerWidth, window.innerHeight);
  if (aoPass) aoPass.setSize(window.innerWidth * renderer.getPixelRatio(), window.innerHeight * renderer.getPixelRatio());
  twinkleU.uScale.value = window.innerHeight * renderer.getPixelRatio() * 0.5;
});

applyMode(currentMode);
animate();
