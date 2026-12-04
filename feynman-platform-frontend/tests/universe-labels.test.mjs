import test from 'node:test';
import assert from 'node:assert/strict';
import { placeUniverseLabels, rectanglesOverlap } from '../src/utils/universeLabels.js';

const item = (id, x, y, priority = 0, labelWidth = 90) => ({ id, x, y, priority, labelWidth, labelHeight: 24, bounds: { left: x - 18, top: y - 18, right: x + 18, bottom: y + 18 } });

test('标签下方有另一个星球时换方向，避开所有星球和界面', () => {
  const node = item('a', 150, 85);
  const blocker = { left: 110, top: 110, right: 190, bottom: 155 };
  const toolbar = { left: 240, top: 0, right: 300, bottom: 180 };
  const placed = placeUniverseLabels([node], [node.bounds, blocker], [toolbar], 300, 200);
  const label = placed.get('a');
  assert.ok(label, '应找到另一个可用方向');
  for (const obstacle of [node.bounds, blocker, toolbar]) assert.equal(rectanglesOverlap(label, obstacle), false);
});

test('窄屏长标题优先给选中节点保留位置，其他标签不重叠', () => {
  const nodes = [item('a', 105, 100, 0, 130), item('selected', 155, 112, 2, 130), item('c', 115, 145, 0, 130)];
  const placed = placeUniverseLabels(nodes, nodes.map(node => node.bounds), [], 280, 230);
  assert.ok(placed.has('selected'));
  const labels = [...placed.values()];
  for (const label of labels) {
    assert.ok(label.left >= 10 && label.top >= 10 && label.right <= 270 && label.bottom <= 220);
    for (const node of nodes) assert.equal(rectanglesOverlap(label, node.bounds), false);
  }
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) assert.equal(rectanglesOverlap(labels[i], labels[j]), false);
});

test('没有安全空间时隐藏名称，保留星球完整轮廓', () => {
  const node = item('a', 70, 45, 2, 110);
  const placed = placeUniverseLabels([node], [{ left: 0, top: 0, right: 140, bottom: 90 }], [], 140, 90);
  assert.equal(placed.size, 0);
});
