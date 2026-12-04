const { randomBytes } = require('node:crypto');
const copy = value => value == null ? value : structuredClone(value);
const field = (row, key) => key.split('.').reduce((value, part) => value?.[part], row);
function matches(row, query) {
  return Object.entries(query).every(([key, value]) => {
    if (key === '$or') return value.some(item => matches(row, item));
    const actual = field(row, key);
    if (value === null) return actual == null;
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if ('$exists' in value) return (actual !== undefined) === value.$exists;
      if ('$lte' in value) return actual != null && new Date(actual) <= new Date(value.$lte);
    }
    return String(actual) === String(value);
  });
}
function memoryModel({ defaults = {}, unique = [] } = {}) {
  const rows = new Map();
  const queryResult = value => {
    const result = { then: (resolve, reject) => Promise.resolve(copy(value)).then(resolve, reject), select() { return this; }, sort() { if (Array.isArray(value)) value.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)); return this; }, limit(n) { if (Array.isArray(value)) value = value.slice(0, n); return this; }, lean() { return this; } };
    return result;
  };
  return {
    rows,
    findById(id) { return queryResult(rows.get(String(id))); },
    findOne(query) { return queryResult([...rows.values()].find(row => matches(row, query))); },
    find(query) { return queryResult([...rows.values()].filter(row => matches(row, query))); },
    async create(input) {
      const row = { ...copy(defaults), createdAt: new Date(), updatedAt: new Date(), _id: randomBytes(12).toString('hex'), ...copy(input) };
      if (rows.has(String(row._id)) || unique.some(keys => [...rows.values()].some(other => keys.every(key => String(other[key]) === String(row[key]))))) throw Object.assign(new Error('duplicate'), { code: 11000 });
      rows.set(String(row._id), row); return copy(row);
    },
    async findOneAndUpdate(query, update) {
      const row = [...rows.values()].find(item => matches(item, query));
      if (!row) return null;
      Object.assign(row, copy(update.$set || {}));
      for (const [key, value] of Object.entries(update.$inc || {})) row[key] = (row[key] || 0) + value;
      for (const [key, value] of Object.entries(update.$push || {})) {
        row[key] ||= [];
        if (value.$each) { row[key].push(...copy(value.$each)); if (value.$slice) row[key] = row[key].slice(value.$slice); }
        else row[key].push(copy(value));
      }
      row.updatedAt = new Date(); return copy(row);
    },
    async updateOne(query, update) { const row = await this.findOneAndUpdate(query, update); return { modifiedCount: row ? 1 : 0 }; },
  };
}
module.exports = { memoryModel };
