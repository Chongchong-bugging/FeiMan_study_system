// 分类推断的回归测试：范围是“标题/正文关键词 → 分类”，不依赖数据库。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categories, categoryOf, countCategories, otherCategory } from '../src/utils/knowledgeCategory.js';

const cases = [
  ['java继承', 'java 用 extends 复用父类。', 'java'],
  ['java封装', 'private 字段 + getter/setter。', 'java'],
  ['面向对象三大特性', '封装、继承、多态。', 'java'],
  ['多态', '父类引用指向子类对象。', 'java'],
  ['方法重写', '子类给出同签名实现。', 'java'],
  ['JVM内存结构', '堆、方法区、虚拟机栈。', 'java'],
  ['垃圾回收机制', 'GC Roots 可达性分析。', 'java'],
  ['React组件通信', 'props 与 Context。', 'frontend'],
  ['Vue响应式原理', 'Proxy 依赖收集。', 'frontend'],
  ['前端工程化', '构建、规范、CI。', 'frontend'],
  ['力学基础', '牛顿三定律。', 'physics'],
  ['能量守恒定律', '孤立系统总能量不变。', 'physics'],
  ['Three.js 入门', '场景、相机、渲染器。', 'design'],
  ['随便写的日记', '今天天气不错。', 'other'],
];

test('标题与正文关键词映射到正确分类', () => {
  for (const [title, content, expected] of cases) {
    assert.equal(categoryOf({ title, content }).key, expected, `${title} 应归类为 ${expected}`);
  }
});

test('标题命中比正文命中权重更高', () => {
  // 正文满是物理词，但标题是 React —— 标题权重 3 份，应判为前端
  const point = { title: 'React 入门', content: '物 理 力 学 牛 顿 加 速 度 动 量 能 量' };
  assert.equal(categoryOf(point).key, 'frontend');
  assert.ok(categoryOf(point).score > 0);
});

test('拉丁关键词按词边界匹配，不误伤子串', () => {
  // "gc" 不应命中 "cgpa"
  assert.equal(categoryOf({ title: '我的 CGPA 记录', content: '这学期成绩还行。' }).key, 'other');
  // 但 "GC" 作为独立词出现时应当命中 Java
  assert.equal(categoryOf({ title: 'GC 调优', content: '调整堆大小。' }).key, 'java');
});

test('无标题、无正文、非字符串输入都不崩', () => {
  for (const input of [undefined, null, {}, { title: '' }, { title: '无', content: null }, { title: '无', content: 123 }]) {
    const result = categoryOf(input);
    assert.equal(result.key, 'other');
    assert.deepEqual(result, otherCategory);
  }
});

test('countCategories 覆盖全部分类且总数等于输入条数', () => {
  const points = cases.map(([title, content]) => ({ title, content }));
  const counts = countCategories(points);
  const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
  assert.equal(total, points.length);
  for (const key of counts.keys()) {
    assert.ok([...categories.map(c => c.key), 'other'].includes(key), `未知分类 ${key}`);
  }
});

test('分类枚举是稳定的 key/label/tone，便于样式复用', () => {
  assert.deepEqual(categories.map(c => c.key), ['java', 'frontend', 'physics', 'design']);
  for (const item of [...categories, otherCategory]) {
    assert.ok(item.label && item.tone, `${item.key} 缺少 label 或 tone`);
  }
});