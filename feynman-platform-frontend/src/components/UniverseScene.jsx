import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { universeCategories, universeCategory, universeLayout } from '../utils/universe.js';
import { createUniverseSimulation } from '../utils/forceUniverse.js';
import { placeUniverseLabels } from '../utils/universeLabels.js';
import Icon from './Icon.jsx';

function glowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, '#ffffff80'); gradient.addColorStop(0.25, '#ffffff25'); gradient.addColorStop(1, '#ffffff00');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

function planetTexture(color) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = color; ctx.fillRect(0, 0, 256, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 256; x += 2) {
      const cloud = Math.sin(y * 0.2 + Math.sin(x * 0.036) * 1.8) * Math.cos(y * 0.065 + x * 0.008);
      ctx.fillStyle = `rgba(${cloud > 0 ? '255,255,255' : '16,35,26'},${Math.abs(cloud) * 0.15})`;
      ctx.fillRect(x, y, 2, 1);
    }
  }
  for (let i = 0; i < 1100; i++) {
    ctx.fillStyle = i % 2 ? '#ffffff12' : '#02122318';
    ctx.fillRect((i * 73.19) % 256, (i * 31.73) % 128, 2, 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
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

export default function UniverseScene({ graph, fullGraph, mode, quality, autoRotate, showLabels, showLinks, selectedId, hoveredId, reducedMotion, onHover, onSelect, sceneRef, layoutMode = 'static', layoutPaused = false, onLayoutState, labelMode = 'all' }) {
  const mountRef = useRef(null);
  const layoutCache = useRef(null);
  const settings = useRef({});
  settings.current = { autoRotate, showLabels, showLinks, selectedId, hoveredId, reducedMotion, onHover, onSelect, layoutPaused, onLayoutState, labelMode };
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const mount = mountRef.current;
    delete mount.dataset.ready;
    setFailure('');
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: quality !== 'low', alpha: true, powerPreference: 'low-power' });
    } catch {
      setFailure('当前浏览器未能启用 WebGL。你仍可以通过知识点列表查看和打开笔记。');
      settings.current.onLayoutState?.('unavailable');
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'low' ? 1 : 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    renderer.domElement.setAttribute('aria-label', mode === 'cube' ? '可旋转、缩放和平移的三维立方体' : '可旋转、缩放和平移的三维知识宇宙');
    renderer.domElement.setAttribute('role', 'img');
    mount.appendChild(renderer.domElement);
    const labelLayer = document.createElement('div');
    labelLayer.className = 'universe-label-layer';
    labelLayer.setAttribute('aria-hidden', 'true');
    mount.appendChild(labelLayer);
    const svgNamespace = 'http://www.w3.org/2000/svg';
    const leaderLayer = document.createElementNS(svgNamespace, 'svg');
    leaderLayer.classList.add('universe-label-leaders');
    leaderLayer.setAttribute('aria-hidden', 'true');
    mount.insertBefore(leaderLayer, labelLayer);

    // Scene + PerspectiveCamera + WebGLRenderer：课程的三个核心对象。
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 140);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.065;
    controls.minDistance = mode === 'cube' ? 3 : 4; controls.maxDistance = 45;
    controls.autoRotateSpeed = 0.35;
    controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
    const ambient = new THREE.AmbientLight('#f1f4eb', 0.85);
    const point = new THREE.PointLight('#fff7e2', 100, 50);
    point.position.set(-5, 8, 9);
    const fill = new THREE.DirectionalLight('#f1f4e8', 1.2);
    fill.position.set(4, -2, 5);
    scene.add(ambient, point, fill);

    // 确定性星空；不请求任何外部贴图资源。
    const starPositions = [], starColors = [];
    const starCount = quality === 'low' ? 300 : 850;
    for (let i = 0; i < starCount; i++) {
      starPositions.push(Math.sin(i * 127.1) * 35, Math.cos(i * 311.7) * 24, -8 - ((i * 17.3) % 35));
      const color = new THREE.Color(i % 7 ? '#a1b79c' : '#c0c9aa');
      starColors.push(color.r, color.g, color.b);
    }
    const starsGeometry = new THREE.BufferGeometry();
    starsGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
    starsGeometry.setAttribute('color', new THREE.Float32BufferAttribute(starColors, 3));
    scene.add(new THREE.Points(starsGeometry, new THREE.PointsMaterial({ size: 0.035, vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false })));
    if (mode !== 'cube') {
      for (const radius of [3.3, 6.8]) {
        const ringPoints = Array.from({ length: 161 }, (_, i) => {
          const angle = i / 160 * Math.PI * 2;
          return new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius * 0.68, -0.7);
        });
        const ring = new THREE.Line(new THREE.BufferGeometry().setFromPoints(ringPoints), new THREE.LineDashedMaterial({ color: '#93aa8c', dashSize: 0.08, gapSize: 0.13, transparent: true, opacity: 0.4 }));
        ring.computeLineDistances(); scene.add(ring);
      }
    }

    const meshes = [], nodeMap = new Map(), lines = [], labels = [];
    const layout = universeLayout(fullGraph);
    const force = mode !== 'cube' && layoutMode === 'force'
      ? createUniverseSimulation(fullGraph, layoutCache.current?.graph === fullGraph ? layoutCache.current.snapshot : null) : null;
    const forceNodes = new Map(force?.nodes.map(node => [node.id, node]));
    // 减少动态效果时先求解，再绘制静止图；仍然是真实三维力导向结果。
    if (force && reducedMotion) while (force.simulation.alpha() > force.simulation.alphaMin()) force.simulation.tick();
    mount.dataset.forceDimensions = force ? String(force.simulation.numDimensions()) : '';
    const sphereGeometry = new THREE.SphereGeometry(1, quality === 'low' ? 20 : 40, quality === 'low' ? 14 : 28);
    const glow = glowTexture();
    const textures = universeCategories.map(category => planetTexture(category.color));
    let cube;
    if (mode === 'cube') {
      cube = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.8, 1.8), new THREE.MeshStandardMaterial({ color: '#527c59', metalness: 0.3, roughness: 0.3 }));
      cube.rotation.set(0.35, 0.55, 0.1);
      cube.add(new THREE.LineSegments(new THREE.EdgesGeometry(cube.geometry), new THREE.LineBasicMaterial({ color: '#e1ecdf', transparent: true, opacity: 0.7 })));
      scene.add(cube);
    } else {
      for (const node of graph.nodes) {
        const color = universeCategories[universeCategory(node)].color;
        const { position, radius: seedRadius } = layout.get(node.id);
        const forceNode = forceNodes.get(node.id);
        const radius = forceNode?.radius ?? seedRadius;
        const texture = textures[universeCategory(node)];
        const mesh = new THREE.Mesh(sphereGeometry, new THREE.MeshStandardMaterial({ map: texture, bumpMap: texture, bumpScale: 0.025, color: '#ffffff', emissive: color, emissiveIntensity: 0.045, roughness: 0.48, metalness: 0.12 }));
        mesh.position.fromArray(position);
        if (forceNode) mesh.position.set(forceNode.x, forceNode.y, forceNode.z);
        mesh.scale.setScalar(radius);
        mesh.userData = { node, radius };
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, transparent: true, opacity: 0.24, depthWrite: false }));
        halo.scale.set(4.8, 4.8, 1); mesh.add(halo);
        scene.add(mesh); meshes.push(mesh); nodeMap.set(node.id, mesh);
        const label = document.createElement('span');
        label.className = 'universe-node-label'; label.textContent = node.name;
        label.dataset.nodeId = node.id;
        const leader = document.createElementNS(svgNamespace, 'line');
        leader.setAttribute('stroke', '#8fa688'); leaderLayer.appendChild(leader);
        labelLayer.appendChild(label); labels.push({ label, mesh, radius, leader });
      }
      for (const link of graph.links) {
        const a = nodeMap.get(link.source), b = nodeMap.get(link.target);
        if (!a || !b) continue;
        const middle = a.position.clone().lerp(b.position, 0.5);
        middle.z += 0.45;
        const curve = new THREE.QuadraticBezierCurve3(a.position, middle, b.position);
        const lineGeometry = new THREE.BufferGeometry().setFromPoints(curve.getPoints(40));
        lineGeometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
        const line = new THREE.Line(lineGeometry, new THREE.LineBasicMaterial({ color: '#8fa688', transparent: true, opacity: 0.55, depthWrite: false }));
        line.frustumCulled = false;
        line.userData = link;
        line.curve = curve;
        scene.add(line); lines.push(line);
        // 小箭头给引用关系保留方向，避免把有向知识关系误读成无向边。
        const arrow = new THREE.ArrowHelper(curve.getTangent(0.72), curve.getPoint(0.72), 0.15, '#8fa688', 0.12, 0.075);
        line.add(arrow);
      }
    }

    let width = 1, height = 1, userMoved = false, needsRender = true;
    let layoutTicks = 0, layoutStatus = '', tickBudget = 0;
    const curvePoint = new THREE.Vector3();
    function updateForceObjects() {
      if (!force) return;
      for (const mesh of meshes) {
        const node = forceNodes.get(mesh.userData.node.id);
        mesh.position.set(node.x, node.y, node.z);
      }
      // 重用几何体的 position 缓冲区和曲线，不在每帧创建 Line / Geometry。
      for (const line of lines) {
        const a = nodeMap.get(line.userData.source), b = nodeMap.get(line.userData.target);
        const curve = line.curve;
        curve.v0.copy(a.position); curve.v2.copy(b.position);
        curve.v1.copy(a.position).lerp(b.position, 0.5); curve.v1.z += 0.45;
        const positions = line.geometry.attributes.position;
        for (let i = 0; i < positions.count; i++) {
          curve.getPoint(i / (positions.count - 1), curvePoint);
          positions.setXYZ(i, curvePoint.x, curvePoint.y, curvePoint.z);
        }
        positions.needsUpdate = true;
        const arrow = line.children[0];
        arrow.position.copy(curve.getPoint(0.72, curvePoint));
        arrow.setDirection(curve.getTangent(0.72, curvePoint));
      }
    }
    const homePosition = new THREE.Vector3(), homeTarget = new THREE.Vector3();
    const viewDirection = new THREE.Vector3(0.42, 0.18, 1).normalize();
    const viewRight = new THREE.Vector3().crossVectors(camera.up, viewDirection).normalize();
    const viewUp = new THREE.Vector3().crossVectors(viewDirection, viewRight).normalize();
    const bounds = new THREE.Box3(), fitPoint = new THREE.Vector3(), offset = new THREE.Vector3();
    function fitHome(snap = false) {
      let distance;
      homeTarget.set(0, 0, 0);
      if (force) {
        // 按当前视角的投影范围取景，窄屏不再按世界半径把整张图缩成小点。
        bounds.makeEmpty();
        for (const node of force.nodes) {
          fitPoint.set(node.x - node.radius, node.y - node.radius, node.z - node.radius); bounds.expandByPoint(fitPoint);
          fitPoint.set(node.x + node.radius, node.y + node.radius, node.z + node.radius); bounds.expandByPoint(fitPoint);
        }
        bounds.getCenter(homeTarget);
        const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
        distance = force.nodes.length === 1 ? 7.5 : 10;
        for (const node of force.nodes) {
          offset.set(node.x, node.y, node.z).sub(homeTarget);
          const depth = offset.dot(viewDirection);
          distance = Math.max(distance,
            depth + (Math.abs(offset.dot(viewRight)) + node.radius + 0.5) / (tangent * camera.aspect * 0.8),
            depth + (Math.abs(offset.dot(viewUp)) + node.radius + 0.5) / (tangent * 0.78));
        }
        homePosition.copy(homeTarget).addScaledVector(viewDirection, distance);
      } else {
        distance = mode === 'cube' ? Math.max(7, 4.5 / camera.aspect) : Math.max(16, 20 / Math.max(camera.aspect, 0.45));
        homePosition.set(0, 0.9, distance);
      }
      controls.maxDistance = Math.max(45, distance * 2);
      camera.far = Math.max(140, distance * 4); camera.updateProjectionMatrix();
      if (snap) { controls.target.copy(homeTarget); camera.position.copy(homePosition); }
      else { controls.target.lerp(homeTarget, 0.14); camera.position.lerp(homePosition, 0.14); }
      controls.update();
    }
    function reset() {
      fitHome(true);
      userMoved = false;
    }
    const resize = () => {
      width = Math.max(1, mount.clientWidth); height = Math.max(1, mount.clientHeight);
      camera.aspect = width / height; camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      leaderLayer.setAttribute('viewBox', `0 0 ${width} ${height}`);
      if (!userMoved) reset();
      delete mount.dataset.ready;
      needsRender = true;
    };
    const observer = new ResizeObserver(resize); observer.observe(mount); resize();
    controls.addEventListener('start', () => { userMoved = true; });
    sceneRef.current = {
      reset,
      relayout: () => { force?.reset(); tickBudget = 0; updateForceObjects(); needsRender = true; },
      zoom: factor => { userMoved = true; camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target); controls.update(); },
      focus: id => {
        const mesh = nodeMap.get(id);
        if (!mesh) return;
        userMoved = true;
        const direction = camera.position.clone().sub(controls.target).normalize();
        controls.target.copy(mesh.position); camera.position.copy(mesh.position).addScaledVector(direction, 6); controls.update();
      },
    };

    // 以画布的实际屏幕边界归一化坐标，支持侧边栏和移动端偏移。
    const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2(10, 10);
    let pointerDown = null, dragging = false, lastHover = null;
    let lastPointerType = 'mouse';
    const pick = () => {
      raycaster.setFromCamera(pointer, camera);
      return raycaster.intersectObjects(meshes, false)[0]?.object.userData.node.id ?? null;
    };
    function move(event) {
      if (event.pointerType) lastPointerType = event.pointerType;
      needsRender = true;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
      if (pointerDown && Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) > 5) dragging = true;
    }
    const down = event => { move(event); pointerDown = { x: event.clientX, y: event.clientY }; dragging = false; };
    const up = event => {
      move(event);
      if (pointerDown && !dragging && event.button === 0) settings.current.onSelect(pick());
      pointerDown = null;
      // 触摸点击用选中节点展示名称，不留下模拟的鼠标悬停。
      if (event.pointerType === 'touch') pointer.set(10, 10);
    };
    const leave = () => { pointer.set(10, 10); pointerDown = null; needsRender = true; };
    const canvas = renderer.domElement;
    canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointerleave', leave);
    let contextLost = false;
    const lost = event => {
      event.preventDefault(); contextLost = true;
      settings.current.onLayoutState?.('unavailable');
      delete mount.dataset.ready;
      setFailure('3D 渲染暂时中断。请重新开启场景，或通过知识点列表继续浏览。');
    };
    canvas.addEventListener('webglcontextlost', lost);
    let inView = true;
    const intersection = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; });
    intersection.observe(mount);
    let frame, previousTime = 0, previousSettings = settings.current;
    const projected = new THREE.Vector3(), viewPoint = new THREE.Vector3();
    let labelMeasurements = new Map(), measuredWidth = 0, measuredActive = undefined;
    let previousLabels = new Map(), disposed = false;
    document.fonts?.ready.then(() => { if (!disposed) labelMeasurements.clear(); });
    function positionLabels(state, active, adjacent, hoverId) {
      // 尺寸读写分批；只在屏宽、字体或选中样式变化时重新测量文字。
      if (measuredWidth !== width || measuredActive !== active || labelMeasurements.size !== labels.length) {
        for (const { label, mesh } of labels) {
          label.dataset.active = String(mesh.userData.node.id === active);
          label.style.display = '';
        }
        labelMeasurements = new Map(labels.map(({ label, mesh }) => [mesh.userData.node.id, { width: label.offsetWidth, height: label.offsetHeight }]));
        measuredWidth = width; measuredActive = active;
      }
      const items = [], planets = [];
      const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      for (const { label, mesh } of labels) {
        const id = mesh.userData.node.id;
        projected.copy(mesh.position).project(camera);
        const x = (projected.x * 0.5 + 0.5) * width, y = (-projected.y * 0.5 + 0.5) * height;
        label.dataset.screenX = x.toFixed(2); label.dataset.screenY = y.toFixed(2);
        label.dataset.worldPosition = mesh.position.toArray().map(value => value.toFixed(4)).join(',');
        viewPoint.copy(mesh.position).applyMatrix4(camera.matrixWorldInverse);
        const depth = -viewPoint.z, r = mesh.scale.x;
        let bounds;
        if (depth <= r) {
          bounds = depth + r > 0 ? { left: 0, top: 0, right: width, bottom: height } : null;
        } else {
          // 相机空间球体包围盒的近/远平面投影，保守覆盖完整球体轮廓。
          const xs = [], ys = [];
          for (const d of [depth - r, depth + r]) for (const sign of [-1, 1]) {
            xs.push((viewPoint.x + sign * r) / (d * tangent * camera.aspect) * width / 2 + width / 2);
            ys.push(height / 2 - (viewPoint.y + sign * r) / (d * tangent) * height / 2);
          }
          bounds = { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
        }
        const onScreen = bounds && bounds.right > 0 && bounds.left < width && bounds.bottom > 0 && bounds.top < height;
        label.dataset.planetBounds = onScreen ? JSON.stringify(bounds) : '';
        if (onScreen) planets.push(bounds);
        if (onScreen && projected.z > -1 && projected.z < 1 && x > 0 && x < width && y > 0 && y < height) {
          const size = labelMeasurements.get(id);
          items.push({ id, x, y, bounds, labelWidth: size.width, labelHeight: size.height, priority: id === active ? 2 : id === state.selectedId ? 1 : 0 });
        }
      }
      // 同时避开摘要卡片、缩放按钮、角标和无关联提示。
      const viewport = mount.parentElement, rect = mount.getBoundingClientRect();
      const obstacles = [...viewport.querySelectorAll('.u-selection-overlay, .universe-viewport-tools, .universe-scene-caption, .universe-compass, .u-no-links')]
        .filter(element => getComputedStyle(element).visibility !== 'hidden' && element.getClientRects().length)
        .map(element => { const box = element.getBoundingClientRect(); return { left: box.left - rect.left, top: box.top - rect.top, right: box.right - rect.left, bottom: box.bottom - rect.top }; });
      // 桌面只显示真正悬停的名称；触摸设备点击后显示选中节点名称。
      const labelId = hoverId ?? (lastPointerType !== 'mouse' ? state.selectedId : null);
      const candidates = state.labelMode === 'hover' ? items.filter(item => item.id === labelId) : items;
      const ordered = [...candidates].sort((a, b) => b.priority - a.priority).slice(0, 35);
      const itemMap = new Map(items.map(item => [item.id, item]));
      const placed = state.showLabels ? placeUniverseLabels(ordered, planets, obstacles, width, height, previousLabels) : new Map();
      previousLabels = placed;
      for (const { label, mesh, leader } of labels) {
        const id = mesh.userData.node.id, box = placed.get(id);
        label.style.display = box ? '' : 'none';
        leader.style.display = box ? '' : 'none';
        label.dataset.active = String(active === id);
        if (!box) continue;
        label.style.transform = `translate(${box.left}px, ${box.top}px)`;
        const opacity = active && !adjacent.has(id) ? force ? '0.5' : '0.25' : '1';
        label.style.opacity = opacity;
        const item = itemMap.get(id);
        const endX = Math.max(box.left, Math.min(item.x, box.right)), endY = Math.max(box.top, Math.min(item.y, box.bottom));
        const dx = endX - item.x, dy = endY - item.y;
        const t = Math.min(1, 1 / Math.max(Math.abs(dx) / ((item.bounds.right - item.bounds.left) / 2), Math.abs(dy) / ((item.bounds.bottom - item.bounds.top) / 2)));
        leader.setAttribute('x1', item.x + dx * t); leader.setAttribute('y1', item.y + dy * t);
        leader.setAttribute('x2', endX); leader.setAttribute('y2', endY);
        leader.style.opacity = active === id ? '0.7' : opacity === '1' ? '0.32' : '0.15';
      }
    }
    function animate(time) {
      frame = requestAnimationFrame(animate);
      // 滚动与 IntersectionObserver 更新可能错开；交互或 React 状态变化仍绘制一次。
      if (settings.current !== previousSettings) { previousSettings = settings.current; needsRender = true; }
      // resize 会清空 drawing buffer；即使在屏幕外也完成一次重绘，再恢复暂停。
      if (contextLost || document.hidden || (!inView && !needsRender)) { previousTime = time; return; }
      const delta = Math.min((time - previousTime) / 1000, 0.05);
      if (quality === 'low' && time - previousTime < 32) return;
      previousTime = time;
      needsRender = false;
      const state = settings.current;
      if (force) {
        if (state.reducedMotion && force.simulation.alpha() > force.simulation.alphaMin()) {
          while (force.simulation.alpha() > force.simulation.alphaMin()) { force.simulation.tick(); layoutTicks++; }
          updateForceObjects(); if (!userMoved) fitHome(true);
        } else if (!state.layoutPaused && force.simulation.alpha() > force.simulation.alphaMin()) {
          tickBudget += delta * 60;
          const steps = Math.min(3, Math.floor(tickBudget));
          tickBudget -= steps;
          for (let i = 0; i < steps && force.simulation.alpha() > force.simulation.alphaMin(); i++) { force.simulation.tick(); layoutTicks++; }
          if (steps) { updateForceObjects(); if (!userMoved && !state.autoRotate) fitHome(); }
        }
        const status = force.simulation.alpha() <= force.simulation.alphaMin() ? 'settled' : state.layoutPaused ? 'paused' : 'running';
        if (status !== layoutStatus) { layoutStatus = status; state.onLayoutState?.(status); }
        mount.dataset.layoutState = status;
        mount.dataset.layoutTicks = String(layoutTicks);
        mount.dataset.layoutAlpha = force.simulation.alpha().toFixed(6);
      }
      controls.autoRotate = state.autoRotate && !state.reducedMotion;
      controls.update(delta);
      if (cube && state.autoRotate && !state.reducedMotion) { cube.rotation.x += delta * 0.22; cube.rotation.y += delta * 0.32; }
      const hit = pointerDown ? null : pick();
      if (hit !== lastHover) { lastHover = hit; state.onHover(hit); }
      canvas.style.cursor = dragging ? 'grabbing' : hit ? 'pointer' : 'grab';
      const active = state.hoveredId ?? state.selectedId;
      const adjacent = new Set(active ? [active] : []);
      for (const line of lines) {
        const relevant = line.userData.source === active || line.userData.target === active;
        if (relevant) { adjacent.add(line.userData.source); adjacent.add(line.userData.target); }
        line.visible = state.showLinks;
        line.material.color.set(relevant ? '#527c59' : '#8fa688');
        line.material.opacity = active ? relevant ? 0.95 : force ? 0.16 : 0.07 : force ? 0.65 : 0.55;
        line.children[0].setColor(relevant ? '#527c59' : '#8fa688');
      }
      for (const mesh of meshes) {
        const id = mesh.userData.node.id, isActive = active === id;
        mesh.scale.setScalar(mesh.userData.radius * (isActive ? 1.16 : 1));
        // 点击选择的颜色不依赖上一次材质颜色，重复点击不会丢失原始色。
        mesh.material.color.set(isActive ? '#e6f7cb' : '#ffffff');
        mesh.material.emissiveIntensity = isActive ? 0.28 : active && !adjacent.has(id) ? 0.015 : 0.045;
        mesh.children[0].material.opacity = isActive ? 0.5 : active && !adjacent.has(id) ? 0.06 : 0.24;
      }
      camera.updateMatrixWorld();
      positionLabels(state, active, adjacent, hit);
      mount.dataset.activeId = active || '';
      mount.dataset.highlightedLinks = String(lines.filter(line => line.userData.source === active || line.userData.target === active).length);
      mount.dataset.camera = camera.position.toArray().map(value => value.toFixed(3)).join(',');
      mount.dataset.cubeRotation = cube ? cube.rotation.y.toFixed(4) : '';
      mount.dataset.visibleLinks = String(lines.filter(line => line.visible).length);
      if (lines[0]) {
        const positions = lines[0].geometry.attributes.position;
        mount.dataset.linkSource = lines[0].userData.source; mount.dataset.linkTarget = lines[0].userData.target;
        mount.dataset.linkStart = [positions.getX(0), positions.getY(0), positions.getZ(0)].map(value => value.toFixed(4)).join(',');
        const end = positions.count - 1;
        mount.dataset.linkEnd = [positions.getX(end), positions.getY(end), positions.getZ(end)].map(value => value.toFixed(4)).join(',');
      }
      renderer.render(scene, camera);
      mount.dataset.ready = 'true';
    }
    frame = requestAnimationFrame(animate);
    return () => {
      disposed = true;
      if (force) { force.simulation.stop(); layoutCache.current = { graph: fullGraph, snapshot: force.snapshot() }; }
      cancelAnimationFrame(frame); observer.disconnect(); intersection.disconnect(); controls.dispose();
      canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointerleave', leave); canvas.removeEventListener('webglcontextlost', lost);
      disposeScene(scene); sphereGeometry.dispose(); glow.dispose(); textures.forEach(texture => texture.dispose());
      renderer.dispose(); renderer.forceContextLoss();
      canvas.remove(); labelLayer.remove(); leaderLayer.remove(); delete mount.dataset.ready;
      sceneRef.current = null;
    };
  }, [graph, fullGraph, mode, quality, attempt, sceneRef, layoutMode]);

  // 错误层与 Three.js 容器分开；React 移除错误层时不会清空新建的画布。
  return <><div className="universe-scene" ref={mountRef} />
    {failure && <div className="universe-webgl-error" role="alert"><Icon name="info" size={28} /><h3>继续探索，换一种方式</h3><p>{failure}</p><button onClick={() => setAttempt(value => value + 1)}>重新开启 3D</button></div>}
  </>;
}
