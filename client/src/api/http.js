import axios from 'axios';

function resolveApiUrl() {
  const configured = import.meta.env.VITE_API_URL;
  if (!configured) return '/api';
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (configured.includes('localhost') && host !== 'localhost' && host !== '127.0.0.1') {
      return '/api';
    }
  }
  return configured;
}

export const API_URL = resolveApiUrl();

export const http = axios.create({
  baseURL: API_URL,
  withCredentials: true,
  timeout: 10000,
});

let accessTokenMemory = null;
let refreshPromise = null;
let onUnauthorizedCallback = null;

export function setAccessToken(token) {
  accessTokenMemory = token || null;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('cg-token-updated'));
  }
}

export function getAccessToken() {
  return accessTokenMemory;
}

export function setUnauthorizedHandler(fn) {
  onUnauthorizedCallback = fn;
}

http.interceptors.request.use((config) => {
  if (accessTokenMemory) {
    config.headers.Authorization = `Bearer ${accessTokenMemory}`;
  }
  return config;
});

http.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    const status = error.response?.status;
    const url = original?.url || '';

    const skipRefresh =
      url.includes('/auth/login') ||
      url.includes('/auth/refresh') ||
      url.includes('/auth/student/otp');

    if (status === 401 && !original?._retry && !skipRefresh) {
      original._retry = true;
      try {
        if (!refreshPromise) {
          refreshPromise = axios
            .post(`${API_URL}/auth/refresh`, {}, { withCredentials: true })
            .then((r) => {
              setAccessToken(r.data.accessToken);
              return r.data.accessToken;
            })
            .finally(() => {
              refreshPromise = null;
            });
        }
        const newToken = await refreshPromise;
        original.headers.Authorization = `Bearer ${newToken}`;
        return http(original);
      } catch (refreshErr) {
        setAccessToken(null);
        if (onUnauthorizedCallback) onUnauthorizedCallback();
        return Promise.reject(refreshErr);
      }
    }

    return Promise.reject(error);
  }
);
