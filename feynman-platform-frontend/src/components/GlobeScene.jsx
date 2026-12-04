import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { globeCategories, universeCategory } from '../utils/universe.js';
import { placeUniverseLabels } from '../utils/universeLabels.js';
import Icon from './Icon.jsx';

const GLOBE_RADIUS = 4.5;
const PIN_HEIGHT = 0.34;
const SURFACE = GLOBE_RADIUS + PIN_HEIGHT;
const ARC_SEGMENTS = 48;
const MAX_ARC_LIFT = 3.2;
// 让东亚正对初始相机：等距圆柱贴图 u=0.25 默认朝向 +Z，转到 lon≈105°E 需要这个角度。
const EARTH_ROTATION = 2.8798;
const TEXTURE_BASE = `${import.meta.env.BASE_URL}textures/`;
const Y_AXIS = new THREE.Vector3(0, 1, 0);

/* ── 贴图加载失败时的兜底：程序化海洋球，至少不会变成纯黑 ── */
function fallbackTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const ocean = ctx.createLinearGradient(0, 0, 0, 128);
  ocean.addColorStop(0, '#dfe9f2'); ocean.addColorStop(0.18, '#1e5090');
  ocean.addColorStop(0.5, '#2565aa'); ocean.addColorStop(0.82, '#1e5090'); ocean.addColorStop(1, '#dfe9f2');
  ctx.fillStyle = ocean; ctx.fillRect(0, 0, 256, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ── 地标光晕贴图：径向渐变，加法混合后就是柔和的辉光 ── */
function glowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,255,255,0.95)');
  gradient.addColorStop(0.16, 'rgba(255,255,255,0.5)');
  gradient.addColorStop(0.42, 'rgba(255,255,255,0.13)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

/* ── 知识点 → 球面方向：由 id 决定，筛选和刷新都不会让地标乱跳 ── */
function hashCode(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/* 确定性伪随机：每次加载星空分布一致，低画质降采样也不会换一张天图。 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function directionForNode(node) {
  const seed = hashCode(node.id);
  const lat = ((seed % 124) - 62) * (Math.PI / 180);   // 避开两极，极地贴图挤压严重
  const lon = ((seed * 31) % 360) * (Math.PI / 180);
  // 与地球贴图使用同一套旋转，地标才会贴在正确的半球上
  return new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon))
    .normalize().applyAxisAngle(Y_AXIS, EARTH_ROTATION);
}

/* ── 大圆弧航线：每个顶点按 sin(πt) 平滑拱起，不是只抬中点 ── */
function arcPoints(aDir, bDir) {
  const a = aDir.clone().multiplyScalar(SURFACE);
  const b = bDir.clone().multiplyScalar(SURFACE);
  const angle = a.angleTo(b);
  const lift = Math.min(a.distanceTo(b) * 0.32, MAX_ARC_LIFT);
  const points = [];
  if (angle < 1e-6) {
    for (let i = 0; i <= ARC_SEGMENTS; i++) points.push(a.clone());
    return points;
  }
  const axis = new THREE.Vector3().crossVectors(a, b).normalize();
  const quat = new THREE.Quaternion();
  for (let i = 0; i <= ARC_SEGMENTS; i++) {
    const t = i / ARC_SEGMENTS;
    quat.setFromAxisAngle(axis, angle * t);
    points.push(a.clone().applyQuaternion(quat).multiplyScalar(1 + (lift / SURFACE) * Math.sin(Math.PI * t)));
  }
  return points;
}

function disposeScene(scene) {
  const geometries = new Set(), materials = new Set(), textures = new Set();
  scene.traverse(object => {
    if (object.geometry) geometries.add(object.geometry);
    for (const material of [object.material].flat().filter(Boolean)) {
      materials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    }
  });
  textures.forEach(texture => texture.dispose());
  materials.forEach(material => material.dispose());
  geometries.forEach(geometry => geometry.dispose());
}

export default function GlobeScene({ graph, selectedId, hoveredId, onSelect, onHover, sceneRef, showLabels = true, showLinks = true, autoRotate = false, quality = 'standard', reducedMotion = false }) {
  const mountRef = useRef(null);
  // 高频变化的值走 ref：点选地标不该重建整个 WebGL 场景
  const settings = useRef({});
  settings.current = { selectedId, hoveredId, showLabels, showLinks, autoRotate, reducedMotion, onSelect, onHover };
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const mount = mountRef.current;
    delete mount.dataset.ready;
    delete mount.dataset.textures;
    setFailure('');

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: quality !== 'low', alpha: true, powerPreference: 'low-power' });
    } catch {
      setFailure('当前浏览器未能启用 WebGL。你仍可以通过下方的知识点列表浏览和打开笔记。');
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'low' ? 1 : 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.32;
    renderer.domElement.setAttribute('role', 'img');
    renderer.domElement.setAttribute('aria-label', '真实卫星影像的三维地球，知识点以光点标注在地球表面，可旋转缩放');
    mount.appendChild(renderer.domElement);
    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 120);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.minDistance = 6.2;
    controls.maxDistance = 24;
    controls.autoRotateSpeed = 0.4;
    controls.enablePan = false;
    controls.rotateSpeed = 0.55;
    controls.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;

    // 太阳 + 冷色补光，模拟近地轨道光照
    scene.add(new THREE.AmbientLight('#c9d8ee', 0.42));
    const sun = new THREE.DirectionalLight('#fff4e0', 3.1);
    sun.position.set(12, 5.5, 8);
    scene.add(sun);
    const rim = new THREE.DirectionalLight('#8fb6ff', 0.55);
    rim.position.set(-7, -2, -5);
    scene.add(rim);

    // ── 星空：均匀撒在包裹整个场景的球壳上 ──
    // 之前用 x∈[-40,40] / z∈[-10,-50] 的盒状分布，绝大部分落在 32° 视锥之外，等于看不见。
    // 球壳分布保证无论相机怎么转，背景都铺满星星；半径也始终在 camera.far 之内。
    const starField = new THREE.Group();
    scene.add(starField);
    const pixelRatio = renderer.getPixelRatio();
    const starLayers = [
      { count: quality === 'low' ? 420 : 1300, size: 1.25, opacity: 0.5 },
      { count: quality === 'low' ? 130 : 400, size: 2.1, opacity: 0.85 },
      { count: quality === 'low' ? 26 : 88, size: 3.2, opacity: 1 },
    ];
    const rnd = mulberry32(20260419);
    for (const layer of starLayers) {
      const positions = new Float32Array(layer.count * 3);
      const colors = new Float32Array(layer.count * 3);
      const color = new THREE.Color();
      for (let i = 0; i < layer.count; i++) {
        // 球面均匀分布：u = cos(极角)，避免星点向两极聚集
        const u = rnd() * 2 - 1;
        const phi = rnd() * Math.PI * 2;
        const sinTheta = Math.sqrt(1 - u * u);
        const radius = 72 + rnd() * 16;
        positions[i * 3] = radius * sinTheta * Math.cos(phi);
        positions[i * 3 + 1] = radius * u;
        positions[i * 3 + 2] = radius * sinTheta * Math.sin(phi);
        // 真实恒星有色温差异：多数白，少量偏蓝（热）或偏橙（冷）
        const roll = rnd();
        color.set(roll > 0.93 ? '#ffc9a0' : roll > 0.84 ? '#bcd8ff' : '#ffffff');
        const dim = 0.75 + rnd() * 0.25;
        colors[i * 3] = color.r * dim; colors[i * 3 + 1] = color.g * dim; colors[i * 3 + 2] = color.b * dim;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      starField.add(new THREE.Points(geometry, new THREE.PointsMaterial({
        size: layer.size * pixelRatio, sizeAttenuation: false, vertexColors: true,
        transparent: true, opacity: layer.opacity, depthWrite: false,
      })));
    }

    // ── 地球本体：先用兜底材质，真实贴图到位后升级 ──
    const globeGeometry = new THREE.SphereGeometry(GLOBE_RADIUS, quality === 'low' ? 64 : 96, quality === 'low' ? 40 : 64);
    const fallback = fallbackTexture();
    const globeMaterial = new THREE.MeshStandardMaterial({
      map: fallback, roughness: 0.85, metalness: 0, color: '#8fb6dd',
    });
    const globe = new THREE.Mesh(globeGeometry, globeMaterial);
    globe.rotation.y = EARTH_ROTATION;
    scene.add(globe);

    // 云层（贴图加载成功后才添加）
    let clouds = null;

    // ── 知识点地标：光束 + 光点 + 白色热核 + 加法光晕 ──
    // 材质一律 toneMapped:false，否则 ACES 色调映射会把高饱和的标记色压成灰扑扑的一片。
    const pinGroup = new THREE.Group();
    scene.add(pinGroup);
    const pinMap = new Map();
    const pickTargets = [];
    const glow = glowTexture();
    const dotGeometry = new THREE.SphereGeometry(0.085, 18, 14);
    const coreGeometry = new THREE.SphereGeometry(0.04, 12, 10);
    const beamGeometry = new THREE.CylinderGeometry(0.012, 0.055, PIN_HEIGHT, 10, 1, true);

    // 标签层：DOM 盖在画布上 + SVG 引导线，比在 3D 里渲染文字清晰得多
    const labelLayer = document.createElement('div');
    labelLayer.className = 'globe-label-layer';
    labelLayer.setAttribute('aria-hidden', 'true');
    mount.appendChild(labelLayer);
    const svgNamespace = 'http://www.w3.org/2000/svg';
    const leaderLayer = document.createElementNS(svgNamespace, 'svg');
    leaderLayer.setAttribute('class', 'globe-label-leaders');
    leaderLayer.setAttribute('aria-hidden', 'true');
    mount.insertBefore(leaderLayer, labelLayer);
    const labels = [];

    for (const node of graph.nodes) {
      const dir = directionForNode(node);
      const color = globeCategories[universeCategory(node)]?.color || globeCategories[2].color;

      const beam = new THREE.Mesh(beamGeometry, new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      }));
      beam.position.copy(dir).multiplyScalar(GLOBE_RADIUS + PIN_HEIGHT / 2);
      beam.quaternion.setFromUnitVectors(Y_AXIS, dir);

      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glow, color, transparent: true, opacity: 0.62,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      }));
      halo.scale.setScalar(0.8);
      halo.position.copy(dir).multiplyScalar(SURFACE);
      halo.userData = { nodeId: node.id };

      const dot = new THREE.Mesh(dotGeometry, new THREE.MeshBasicMaterial({ color, toneMapped: false }));
      dot.position.copy(dir).multiplyScalar(SURFACE);
      dot.userData = { nodeId: node.id };

      const core = new THREE.Mesh(coreGeometry, new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }));
      core.position.copy(dir).multiplyScalar(SURFACE);

      pinGroup.add(beam, halo, dot, core);
      pickTargets.push(dot, halo);
      const entry = { dir, color, beam, halo, dot, core };
      pinMap.set(node.id, entry);

      const label = document.createElement('span');
      label.className = 'globe-label';
      label.textContent = node.name;
      label.dataset.nodeId = node.id;
      labelLayer.appendChild(label);
      const leader = document.createElementNS(svgNamespace, 'line');
      leader.setAttribute('stroke', color);
      leader.setAttribute('stroke-width', '1');
      leaderLayer.appendChild(leader);
      labels.push({ id: node.id, label, leader, entry });
    }

    // ── 关联航线 ──
    const arcGroup = new THREE.Group();
    scene.add(arcGroup);
    const arcs = [];
    for (const link of graph.links) {
      const a = pinMap.get(link.source), b = pinMap.get(link.target);
      if (!a || !b) continue;
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(arcPoints(a.dir, b.dir)),
        new THREE.LineBasicMaterial({ color: '#ffd88a', transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false }),
      );
      line.frustumCulled = false;
      line.userData = { source: link.source, target: link.target };
      arcGroup.add(line);
      arcs.push(line);
    }

    // ── 异步加载真实贴图 ──
    const loadedTextures = [];
    let disposed = false;
    const loader = new THREE.TextureLoader().setCrossOrigin('anonymous');
    const loadTexture = (file, srgb) => new Promise(resolve => {
      loader.load(TEXTURE_BASE + file, texture => {
        if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.anisotropy = maxAnisotropy;
        resolve(texture);
      }, undefined, () => resolve(null));
    });

    (async () => {
      const [day, water, topology, cloudMap] = await Promise.all([
        loadTexture('earth-day.jpg', true),
        loadTexture('earth-water.png', false),
        loadTexture('earth-topology.png', false),
        loadTexture('earth-clouds.png', true),
      ]);
      if (disposed) { [day, water, topology, cloudMap].forEach(t => t?.dispose()); return; }
      for (const texture of [day, water, topology, cloudMap]) if (texture) loadedTextures.push(texture);

      if (day) {
        // NASA 蓝色弹珠：真实海岸线、真实极地冰盖（南极与格陵兰本就是白的）
        // earth-water.png 里白色是海洋，正好当 clearcoat 蒙版：海面镜面反射太阳，陆地保持哑光。
        const upgraded = new THREE.MeshPhysicalMaterial({
          map: day,
          bumpMap: topology || null,
          bumpScale: topology ? 0.018 : 0,
          clearcoatMap: water || null,
          clearcoat: water ? 1 : 0,
          clearcoatRoughness: 0.07,
          roughness: 0.92,
          metalness: 0,
        });
        globe.material.dispose();
        globe.material = upgraded;
        mount.dataset.textures = 'ready';
      } else {
        mount.dataset.textures = 'fallback';
      }

      if (cloudMap) {
        clouds = new THREE.Mesh(
          new THREE.SphereGeometry(GLOBE_RADIUS * 1.014, quality === 'low' ? 48 : 72, quality === 'low' ? 32 : 48),
          new THREE.MeshStandardMaterial({
            map: cloudMap, transparent: true, opacity: 0.88, depthWrite: false,
            roughness: 1, metalness: 0, alphaTest: 0.02,
          }),
        );
        clouds.rotation.y = EARTH_ROTATION;
        clouds.renderOrder = 1;
        scene.add(clouds);
      }
    })();

    // ── 尺寸自适应 ──
    let width = 1, height = 1, userMoved = false;
    const home = new THREE.Vector3();
    function fitView(snap) {
      const distance = Math.max(11.5, 14 / Math.max(camera.aspect, 0.5));
      home.set(0, distance * 0.16, distance);
      controls.maxDistance = Math.max(24, distance * 1.7);
      camera.far = Math.max(120, distance * 5);
      camera.updateProjectionMatrix();
      if (snap) camera.position.copy(home);
      else camera.position.lerp(home, 0.14);
      controls.target.set(0, 0, 0);
      controls.update();
    }
    const resize = () => {
      width = Math.max(1, mount.clientWidth); height = Math.max(1, mount.clientHeight);
      camera.aspect = width / height;
      renderer.setSize(width, height);
      leaderLayer.setAttribute('viewBox', `0 0 ${width} ${height}`);
      if (!userMoved) fitView(true);
      delete mount.dataset.ready;
    };
    const observer = new ResizeObserver(resize);
    observer.observe(mount);
    resize();
    controls.addEventListener('start', () => { userMoved = true; });

    sceneRef.current = {
      reset: () => { userMoved = false; fitView(true); },
      zoom: factor => { userMoved = true; camera.position.multiplyScalar(factor); controls.update(); },
      focus: id => {
        const pin = pinMap.get(id);
        if (!pin) return;
        userMoved = true;
        camera.position.copy(pin.dir).multiplyScalar(camera.position.length());
        controls.target.set(0, 0, 0);
        controls.update();
      },
    };

    // ── 拾取 ──
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2(10, 10);
    let pointerDown = null, dragging = false, lastHover = null, lastPointerType = 'mouse';
    const canvas = renderer.domElement;

    function pick() {
      raycaster.setFromCamera(pointer, camera);
      // 光晕 sprite 比光点大得多，一起参与拾取，鼠标不必精确命中那个小圆点
      for (const hit of raycaster.intersectObjects(pickTargets, false)) {
        const object = hit.object;
        // 背对相机而被隐藏的地标不应被“穿透地球”选中
        if (object.visible && object.userData.nodeId) return object.userData.nodeId;
      }
      return null;
    }
    function move(event) {
      if (event.pointerType) lastPointerType = event.pointerType;
      const rect = canvas.getBoundingClientRect();
      pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
      if (pointerDown && Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) > 5) dragging = true;
    }
    const down = event => { move(event); pointerDown = { x: event.clientX, y: event.clientY }; dragging = false; };
    const upEvent = event => {
      move(event);
      if (pointerDown && !dragging && event.button === 0) settings.current.onSelect?.(pick());
      pointerDown = null;
      if (event.pointerType === 'touch') pointer.set(10, 10);
    };
    const leave = () => { pointer.set(10, 10); pointerDown = null; };
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointerup', upEvent);
    canvas.addEventListener('pointerleave', leave);

    let contextLost = false;
    const lost = event => {
      event.preventDefault(); contextLost = true;
      delete mount.dataset.ready;
      setFailure('3D 渲染暂时中断。请重新开启场景，或通过知识点列表继续浏览。');
    };
    canvas.addEventListener('webglcontextlost', lost);

    let inView = true;
    const intersection = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; });
    intersection.observe(mount);

    // ── 渲染循环 ──
    let frame, previousTime = 0, needsRender = true, frameCount = 0;
    let previousSettings = settings.current;
    const tmp = new THREE.Vector3();
    const projected = new THREE.Vector3();
    const viewDir = new THREE.Vector3();
    const neighbors = new Set();
    let labelMeasuredWidth = -1, pinScreenRadius = 6, previousLabels = new Map(), uiObstacles = [];

    function animate(time) {
      frame = requestAnimationFrame(animate);
      if (settings.current !== previousSettings) { previousSettings = settings.current; needsRender = true; }
      if (disposed || contextLost) return;
      if (document.hidden || (!inView && !needsRender)) { previousTime = time; return; }
      const delta = Math.min((time - previousTime) / 1000, 0.05);
      if (quality === 'low' && time - previousTime < 32) return;
      previousTime = time;
      needsRender = false;
      frameCount++;

      const state = settings.current;
      controls.autoRotate = state.autoRotate && !state.reducedMotion;
      controls.update(delta);
      starField.rotation.y += state.reducedMotion ? 0 : delta * 0.004;
      // 云层比地球自转稍快，产生真实的云系流动感
      if (clouds && !state.reducedMotion) clouds.rotation.y += delta * 0.012;

      const hit = pointerDown || lastPointerType === 'touch' ? null : pick();
      if (hit !== lastHover) { lastHover = hit; state.onHover?.(hit); }
      canvas.style.cursor = dragging ? 'grabbing' : hit ? 'pointer' : 'grab';

      const active = state.hoveredId ?? state.selectedId ?? hit;
      // 每帧只算一次视线方向和邻居集合，避免在地标循环里重复计算
      viewDir.copy(camera.position).sub(controls.target).normalize();
      neighbors.clear();
      if (active) {
        for (const line of arcs) {
          const { source, target } = line.userData;
          if (source === active) neighbors.add(target);
          else if (target === active) neighbors.add(source);
        }
      }
      // 地标：按「选中 / 邻居 / 普通 / 被淡化」四档调整大小与辉光
      const pulse = state.reducedMotion ? 1 : 1 + Math.sin(time * 0.0045) * 0.12;
      for (const [id, pin] of pinMap) {
        const isActive = id === active;
        const isNeighbor = !isActive && neighbors.has(id);
        const dimmed = Boolean(active) && !isActive && !isNeighbor;
        // 背对相机的地标整组隐藏，避免透过地球看到重叠光点
        const visibleSide = tmp.copy(pin.dir).dot(viewDir) > -0.08;
        pin.dot.visible = visibleSide; pin.core.visible = visibleSide;
        pin.beam.visible = visibleSide; pin.halo.visible = visibleSide;
        if (!visibleSide) continue;
        const scale = isActive ? 1.75 * pulse : isNeighbor ? 1.32 : dimmed ? 0.72 : 1;
        pin.dot.scale.setScalar(scale);
        pin.core.scale.setScalar(scale);
        pin.halo.scale.setScalar((isActive ? 1.9 : isNeighbor ? 1.32 : dimmed ? 0.5 : 0.95) * (isActive ? pulse : 1));
        pin.halo.material.opacity = isActive ? 1 : isNeighbor ? 0.8 : dimmed ? 0.16 : 0.6;
        pin.beam.material.opacity = isActive ? 0.85 : isNeighbor ? 0.55 : dimmed ? 0.08 : 0.38;
      }
      for (const line of arcs) {
        const { source, target } = line.userData;
        const relevant = source === active || target === active;
        line.visible = state.showLinks;
        line.material.color.set(relevant ? '#fff0c2' : '#ffd88a');
        line.material.opacity = relevant ? 1 : active ? (state.showLinks ? 0.14 : 0) : 0.6;
      }

      // ── 名称标签：投影到屏幕，复用第十二课已测过的避让算法排布 ──
      if (state.showLabels) {
        if (labelMeasuredWidth !== width) {
          for (const item of labels) { item.label.style.display = ''; item.labelWidth = item.label.offsetWidth; item.labelHeight = item.label.offsetHeight; }
          labelMeasuredWidth = width;
        }
        // 每 20 帧才读一次 DOM 遮挡区，避免每帧强制重排
        if (frameCount % 20 === 0) {
          const mountRect = mount.getBoundingClientRect();
          uiObstacles = [...(mount.parentElement?.querySelectorAll('.universe-viewport-tools, .universe-scene-caption, .universe-compass, .u-no-links, .u-selection-overlay') ?? [])]
            .filter(element => element.getClientRects().length)
            .map(element => { const box = element.getBoundingClientRect(); return { left: box.left - mountRect.left, top: box.top - mountRect.top, right: box.right - mountRect.left, bottom: box.bottom - mountRect.top }; });
        }
        // 光点的屏幕半径按透视解析算出，缩放时标签避让距离才跟着准
        const distance = Math.max(camera.position.distanceTo(controls.target), 0.001);
        const pixelsPerUnit = height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * distance);
        pinScreenRadius = Math.max(5, 0.085 * pixelsPerUnit * 2.2);

        const candidates = [], blockers = [];
        for (const item of labels) {
          const facing = tmp.copy(item.entry.dir).dot(viewDir);
          item.facing = facing;
          // 背面和临边的不标注，否则文字会压在地球轮廓上甚至飘到太空里
          if (facing <= 0.3) continue;
          projected.copy(item.entry.dot.position).project(camera);
          if (projected.z <= -1 || projected.z >= 1) continue;
          const x = (projected.x * 0.5 + 0.5) * width, y = (-projected.y * 0.5 + 0.5) * height;
          if (x < -20 || x > width + 20 || y < -20 || y > height + 20) continue;
          item.screenX = x; item.screenY = y;
          const bounds = { left: x - pinScreenRadius, top: y - pinScreenRadius, right: x + pinScreenRadius, bottom: y + pinScreenRadius };
          blockers.push(bounds);
          candidates.push({
            id: item.id, x, y, bounds,
            labelWidth: item.labelWidth, labelHeight: item.labelHeight,
            priority: item.id === active ? 3 : neighbors.has(item.id) ? 2 : 0,
          });
        }
        // 只保留优先级最高的少量标签，剩下的靠悬停/选中查看，避免地球被小字糊满
        const ordered = candidates.sort((a, b) => b.priority - a.priority || b.facing - a.facing).slice(0, 12);
        previousLabels = placeUniverseLabels(ordered, blockers, uiObstacles, width, height, previousLabels);
      } else {
        previousLabels = new Map();
      }
      for (const item of labels) {
        const box = previousLabels.get(item.id);
        item.label.style.display = box ? '' : 'none';
        item.leader.style.display = box ? '' : 'none';
        if (!box) continue;
        const isActive = item.id === active;
        item.label.dataset.active = String(isActive);
        item.label.dataset.neighbor = String(neighbors.has(item.id));
        item.label.style.transform = `translate(${box.left}px, ${box.top}px)`;
        item.label.style.opacity = active && !isActive && !neighbors.has(item.id) ? '0.42' : '1';
        const edgeX = Math.max(box.left, Math.min(item.screenX, box.right));
        const edgeY = Math.max(box.top, Math.min(item.screenY, box.bottom));
        item.leader.setAttribute('x1', item.screenX.toFixed(1)); item.leader.setAttribute('y1', item.screenY.toFixed(1));
        item.leader.setAttribute('x2', edgeX.toFixed(1)); item.leader.setAttribute('y2', edgeY.toFixed(1));
        item.leader.setAttribute('stroke-opacity', isActive ? '0.9' : '0.38');
      }

      renderer.render(scene, camera);
      mount.dataset.ready = 'true';
      mount.dataset.globeCamera = camera.position.toArray().map(value => value.toFixed(3)).join(',');
      mount.dataset.pinCount = String(pinMap.size);
      mount.dataset.arcCount = String(arcs.length);
      mount.dataset.visibleArcs = String(arcs.reduce((count, line) => count + (line.visible ? 1 : 0), 0));
      mount.dataset.activeId = active || '';
      mount.dataset.clouds = clouds ? 'true' : 'false';
    }
    frame = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      intersection.disconnect();
      controls.dispose();
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointerup', upEvent);
      canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('webglcontextlost', lost);
      disposeScene(scene);
      dotGeometry.dispose(); coreGeometry.dispose(); beamGeometry.dispose(); globeGeometry.dispose();
      glow.dispose();
      fallback.dispose();
      loadedTextures.forEach(texture => texture.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      labelLayer.remove();
      leaderLayer.remove();
      delete mount.dataset.ready;
      sceneRef.current = null;
    };
  }, [graph, quality, attempt, sceneRef]);

  return <>
    <div className="globe-scene" ref={mountRef} />
    {failure && <div className="universe-webgl-error" role="alert">
      <Icon name="info" size={28} />
      <h3>知识地球暂时打不开</h3>
      <p>{failure}</p>
      <button onClick={() => setAttempt(value => value + 1)}>重新开启 3D</button>
    </div>}
  </>;
}
