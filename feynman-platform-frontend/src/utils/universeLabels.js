export function rectanglesOverlap(a, b, gap = 0) {
  return a.left < b.right + gap && a.right > b.left - gap && a.top < b.bottom + gap && a.bottom > b.top - gap;
}

// 在屏幕空间排文字：星球、界面和已放置的名字都是禁入区域。
export function placeUniverseLabels(items, planets, obstacles, width, height, previous = new Map()) {
  const placed = new Map(), occupied = [...obstacles];
  const inset = 10;
  for (const item of [...items].sort((a, b) => b.priority - a.priority)) {
    const { id, x, y, bounds, labelWidth: w, labelHeight: h } = item;
    const candidates = [];
    for (const gap of [8, 20, 34]) {
      const left = bounds.left - gap - w, right = bounds.right + gap;
      const top = bounds.top - gap - h, bottom = bounds.bottom + gap;
      for (const [side, px, py] of [
        ['bottom', x - w / 2, bottom], ['right', right, y - h / 2],
        ['left', left, y - h / 2], ['top', x - w / 2, top],
        ['bottom-right', right, bottom], ['bottom-left', left, bottom],
        ['top-right', right, top], ['top-left', left, top],
      ]) candidates.push({ left: px, top: py, right: px + w, bottom: py + h, side, gap });
    }
    // 旋转或模拟运动时，仍安全的原方位优先，减少标签来回跳动。
    const last = previous.get(id);
    if (last) candidates.sort((a, b) => Number(b.side === last.side && b.gap === last.gap) - Number(a.side === last.side && a.gap === last.gap));
    const box = candidates.find(candidate => candidate.left >= inset && candidate.top >= inset
      && candidate.right <= width - inset && candidate.bottom <= height - inset
      && !planets.some(planet => rectanglesOverlap(candidate, planet, 5))
      && !occupied.some(other => rectanglesOverlap(candidate, other, 5)));
    if (box) { placed.set(id, box); occupied.push(box); }
  }
  return placed;
}
