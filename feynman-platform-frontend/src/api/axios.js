import axios from 'axios';

const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  headers: { 'Content-Type': 'application/json' },
});

apiClient.interceptors.request.use((config) => {
  if (config.data instanceof FormData) config.headers.delete('Content-Type');
  const token = localStorage.getItem('token');
  if (token && !config.headers.Authorization) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

apiClient.interceptors.response.use(response => response, error => {
  if (error.response?.status === 401 && error.config?.headers?.Authorization === `Bearer ${localStorage.getItem('token')}` && !/\/users\/(login|register)/.test(error.config?.url || '')) {
    window.dispatchEvent(new Event('auth-expired'));
  }
  return Promise.reject(error);
});
export default apiClient;
