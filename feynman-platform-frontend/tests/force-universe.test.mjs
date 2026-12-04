import test from 'node:test';
import assert from 'node:assert/strict';
import { createUniverseSimulation } from '../src/utils/forceUniverse.js';
import { demoUniverse } from '../src/utils/universe.js';

function settle(force) {
  let ticks = 0;
  while (force.simulation.alpha() > force.simulation.alphaMin() && ticks < 1000) { force.simulation.tick(); ticks++; }
  assert.ok(ticks < 1000, '布局应在有限步内降温');
  return ticks;
}
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test('真实三维模拟移动节点、有限步收敛，且不修改 API 节点和边', () => {
  const graph = JSON.parse(JSON.stringify(demoUniverse));
  graph.nodes.forEach(Object.freeze); graph.links.forEach(Object.freeze);
  Object.freeze(graph.nodes); Object.freeze(graph.links); Object.freeze(graph);
  const before = JSON.stringify(graph);
  const force = createUniverseSimulation(graph);
  try {
    const initial = force.nodes.map(({ x, y, z }) => [x, y, z]);
    assert.equal(force.simulation.numDimensions(), 3);
    force.simulation.tick(20);
    assert.ok(force.nodes.some((node, i) => Math.abs(node.x - initial[i][0]) > 0.1));
    assert.ok(force.nodes.some((node, i) => Math.abs(node.z - initial[i][2]) > 0.1));
    settle(force);
    assert.ok(force.nodes.every(node => [node.x, node.y, node.z].every(Number.isFinite)));
    assert.ok(force.nodes.some(node => Math.abs(node.z) > 0.1), '结果保留深度');
    for (let i = 0; i < force.nodes.length; i++) for (let j = i + 1; j < force.nodes.length; j++) {
      assert.ok(distance(force.nodes[i], force.nodes[j]) > (force.nodes[i].radius + force.nodes[j].radius) * 0.95, '星球不重叠');
    }
    assert.equal(JSON.stringify(graph), before);
    assert.equal(typeof graph.links[0].source, 'string');
    assert.equal(typeof force.links[0].source, 'object', 'D3 在副本上解析边端点');
  } finally { force.simulation.stop(); }
});

test('连边产生引力，使两个节点比未连边时更靠近', () => {
  const graph = { nodes: [{ id: 'a' }, { id: 'b' }], links: [{ source: 'a', target: 'b' }] };
  const connected = createUniverseSimulation(graph);
  const isolated = createUniverseSimulation({ ...graph, links: [] });
  try {
    settle(connected); settle(isolated);
    assert.ok(distance(...connected.nodes) < distance(...isolated.nodes));
  } finally { connected.simulation.stop(); isolated.simulation.stop(); }
});

test('筛选或质量变化可恢复同一布局快照，重新布局恢复初始位置', () => {
  const force = createUniverseSimulation(demoUniverse);
  const initial = force.snapshot();
  force.simulation.tick(65);
  const snapshot = force.snapshot();
  const restored = createUniverseSimulation(demoUniverse, snapshot);
  try {
    assert.deepEqual(restored.snapshot(), snapshot);
    restored.reset();
    assert.deepEqual(restored.snapshot().positions, initial.positions);
    assert.equal(restored.simulation.alpha(), 1);
  } finally { force.simulation.stop(); restored.simulation.stop(); }
});

test('空图、孤立节点和无关联知识点均得到有限坐标', () => {
  for (const count of [0, 1, 32]) {
    const force = createUniverseSimulation({ nodes: Array.from({ length: count }, (_, i) => ({ id: String(i) })), links: [] });
    try {
      settle(force);
      assert.equal(force.nodes.length, count);
      assert.ok(force.nodes.every(node => [node.x, node.y, node.z].every(Number.isFinite)));
      if (count === 1) assert.ok(Math.hypot(force.nodes[0].x, force.nodes[0].y, force.nodes[0].z) < 0.001);
    } finally { force.simulation.stop(); }
  }
});
