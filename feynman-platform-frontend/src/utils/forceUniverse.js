import { forceSimulation, forceManyBody, forceCenter, forceLink, forceCollide, forceX, forceY, forceZ } from 'd3-force-3d';
import { universeLayout } from './universe.js';

// D3 会改写节点坐标和 link.source/target；只传入副本，保护 React 和二维图谱数据。
export function createUniverseSimulation(graph, snapshot) {
  const seed = universeLayout(graph);
  const nodes = graph.nodes.map(node => {
    const [x, y, z] = seed.get(node.id).position;
    return { id: node.id, radius: Math.max(0.42, seed.get(node.id).radius) * 1.2, x, y, z, ...snapshot?.positions.get(node.id) };
  });
  const links = graph.links.map(link => ({ source: link.source, target: link.target }));
  // 先停止 D3 默认计时器：统一由场景 RAF 驱动，避免双重 tick 和离屏运算。
  const simulation = forceSimulation(nodes, 3).stop()
    .alpha(snapshot?.alpha ?? 1).alphaMin(0.004).alphaDecay(0.026).velocityDecay(0.34)
    .force('charge', forceManyBody().strength(-1.8).distanceMax(30))
    .force('center', forceCenter(0, 0, 0))
    .force('link', forceLink(links).id(node => node.id).distance(2.6).strength(0.28))
    .force('collision', forceCollide(node => node.radius * 1.16 + 0.2).iterations(2))
    .force('x', forceX(0).strength(0.018))
    .force('y', forceY(0).strength(0.018))
    .force('z', forceZ(0).strength(0.018));
  return {
    simulation, nodes, links,
    snapshot: () => ({ alpha: simulation.alpha(), positions: new Map(nodes.map(({ id, x, y, z, vx, vy, vz }) => [id, { x, y, z, vx, vy, vz }])) }),
    reset: () => {
      nodes.forEach(node => {
        [node.x, node.y, node.z] = seed.get(node.id).position;
        node.vx = node.vy = node.vz = 0;
      });
      simulation.alpha(1);
    },
  };
}
