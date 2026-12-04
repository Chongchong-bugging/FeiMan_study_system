export const fields = ['title', 'content', 'contentFormat', 'status', 'reviewList'];
export const noteFields = point => Object.fromEntries(fields.map(field => [field, point[field]]));
export function tokenOwner(token) {
  try {
    const encoded = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '=')));
    return /^[0-9a-f]{24}$/i.test(payload.user?.id || '') ? payload.user.id.toLowerCase() : null;
  } catch { return null; }
}
export function newPointId() { return Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2, '0')).join(''); }
export function retryDelay(attempt) { return Math.min(30000, 1000 * 2 ** Math.min(Math.max(attempt - 1, 0), 5)); }
export function retryable(error) { return !error.response || [408, 429].includes(error.response.status) || error.response.status >= 500; }
export function eligibleOperation(queue, now = Date.now()) {
  const ids = new Set(queue.map(row => row.operationId));
  return queue.filter(row => row.state === 'pending' && (!row.dependsOn || !ids.has(row.dependsOn)) && (row.nextAttemptAt || 0) <= now)
    .sort((a, b) => a.createdAt - b.createdAt || a.operationId.localeCompare(b.operationId))[0];
}
