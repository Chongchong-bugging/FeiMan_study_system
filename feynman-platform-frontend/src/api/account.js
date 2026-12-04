import api from './axios.js';

// 个人中心的数据都走 /users/me：统计在后端聚合，前端不拉原始记录。
export const fetchAccountStats = () => api.get('/users/me/stats', { timeout: 20000 }).then(({ data }) => data);

export const renameAccount = username => api.patch('/users/me', { username }, { timeout: 10000 }).then(({ data }) => data);

export const changePassword = (currentPassword, newPassword) => api
  .put('/users/me/password', { currentPassword, newPassword }, { timeout: 15000 })
  .then(({ data }) => data);