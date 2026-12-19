import axios from 'axios';

export const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '');
export const api = axios.create({ baseURL: `${API_URL}/api`, timeout: 60_000 });

export function errorText(e) {
  if (e?.response?.data?.error) return e.response.data.error;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 'You are offline. Reconnect and try again.';
  if (e?.code === 'ECONNABORTED') return 'That took too long. Check your connection and try again.';
  return 'Could not reach JustInk. Check your connection and try again.';
}

export const ORDER_ID = /^JIK-[0-9A-F]{8,40}$/;
export const cleanOrderId = (v) => String(v || '').trim().toUpperCase();

// Student orders: tracking tokens stay in this browser, never in a URL.
const ORDERS_KEY = 'justink.orders';
const CURRENT_KEY = 'justink.current';
const readOrders = () => { try { return JSON.parse(localStorage.getItem(ORDERS_KEY)) || {}; } catch { return {}; } };
export const studentOrders = {
  token: (orderId) => readOrders()[orderId] || null,
  save(orderId, token) {
    localStorage.setItem(ORDERS_KEY, JSON.stringify({ ...readOrders(), [orderId]: token }));
    localStorage.setItem(CURRENT_KEY, orderId);
  },
  current: () => localStorage.getItem(CURRENT_KEY),
  clearCurrent: () => localStorage.removeItem(CURRENT_KEY),
  headers: (orderId) => ({ 'x-tracking-token': readOrders()[orderId] || '' }),
};

// Owner session.
const OWNER_KEY = 'justink.owner';
export const owner = {
  get() {
    try {
      const s = JSON.parse(localStorage.getItem(OWNER_KEY));
      return s && s.expiresAt > Date.now() ? s : null;
    } catch { return null; }
  },
  save: (token, user) => localStorage.setItem(OWNER_KEY, JSON.stringify({ token, user, expiresAt: Date.now() + 12 * 3600_000 - 60_000 })),
  clear: () => localStorage.removeItem(OWNER_KEY),
  headers: () => ({ authorization: `Bearer ${owner.get()?.token || ''}` }),
};

export const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2, maximumFractionDigits: 2 })}`;
export const timeOf = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');
export const dateTimeOf = (iso) => (iso ? new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
export const LABELS = {
  colorMode: { BW: 'Black & white', COLOR: 'Colour' },
  sides: { SINGLE: 'Single-sided', DOUBLE: 'Double-sided' },
};
