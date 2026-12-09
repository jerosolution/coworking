const TOKEN_KEY = 'cw_admin_token';
const USER_TOKEN_KEY = 'cw_user_token';
const USER_PROFILE_KEY = 'cw_user_profile';

export function localTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getUserToken() {
  return localStorage.getItem(USER_TOKEN_KEY) || '';
}

export function setUserToken(token) {
  if (token) localStorage.setItem(USER_TOKEN_KEY, token);
  else localStorage.removeItem(USER_TOKEN_KEY);
}

export function getSavedUser() {
  try {
    const raw = localStorage.getItem(USER_PROFILE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setSavedUser(user) {
  if (user) localStorage.setItem(USER_PROFILE_KEY, JSON.stringify(user));
  else localStorage.removeItem(USER_PROFILE_KEY);
}

export function getReceiptUrl(url, role = 'user') {
  if (!url) return '';
  if (!url.startsWith('/api/receipts/') || url.includes('rt=') || url.includes('token=')) return url;
  const tok = role === 'admin' ? getToken() : getUserToken();
  return tok ? `${url}?token=${encodeURIComponent(tok)}` : url;
}

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  if (path.startsWith('/api/admin')) {
    const adminToken = getToken();
    if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
  } else {
    const userToken = getUserToken();
    if (userToken) headers.Authorization = `Bearer ${userToken}`;
  }

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Error ${res.status}`);
  }
  return data;
}

/* ---------- Conexión SSE única compartida (Singleton) ---------- */
const sseListeners = new Set();
let sharedEventSource = null;
let sseRetryTimer = null;

function ensureEventSource() {
  if (sharedEventSource || sseListeners.size === 0) return;
  const es = new EventSource('/api/public/events');
  sharedEventSource = es;

  es.onmessage = (evt) => {
    try {
      const parsed = JSON.parse(evt.data);
      for (const listener of sseListeners) {
        try {
          listener(parsed);
        } catch {
          // ignore listener error
        }
      }
    } catch {
      // ignore malformed event
    }
  };

  es.onerror = () => {
    es.close();
    if (sharedEventSource === es) {
      sharedEventSource = null;
    }
    if (sseListeners.size > 0 && !sseRetryTimer) {
      sseRetryTimer = setTimeout(() => {
        sseRetryTimer = null;
        ensureEventSource();
      }, 2500);
    }
  };
}

export function subscribeRealtime(onEvent) {
  sseListeners.add(onEvent);
  ensureEventSource();

  return () => {
    sseListeners.delete(onEvent);
    if (sseListeners.size === 0) {
      clearTimeout(sseRetryTimer);
      sseRetryTimer = null;
      if (sharedEventSource) {
        sharedEventSource.close();
        sharedEventSource = null;
      }
    }
  };
}

export function formatDurationLabel(minutes) {
  const m = Number(minutes) || 0;
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (rem === 0) return h === 1 ? '1 hora' : `${h} horas`;
  return `${h}h ${rem}m`;
}

export const api = {
  getBootstrap: () => request('/api/public/bootstrap'),
  getSpaceCalendar: (spaceId, month) =>
    request(`/api/public/spaces/${spaceId}/calendar?month=${encodeURIComponent(month)}`),
  getAvailability: (spaceId, date, params = {}) => {
    const clean = { date };
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') clean[k] = String(v);
    }
    const qs = new URLSearchParams(clean);
    return request(`/api/public/spaces/${spaceId}/availability?${qs.toString()}`);
  },
  createBooking: (payload) => request('/api/public/bookings', { method: 'POST', body: JSON.stringify(payload) }),
  uploadReceipt: (file) => {
    const fd = new FormData();
    fd.append('file', file);
    return request('/api/public/receipts', { method: 'POST', body: fd });
  },
  createInquiry: (payload) => request('/api/public/inquiries', { method: 'POST', body: JSON.stringify(payload) }),

  /* Cuenta de Usuario / Cliente */
  userRegister: (payload) => request('/api/user/register', { method: 'POST', body: JSON.stringify(payload) }),
  userLogin: (email, password) => request('/api/user/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  getUserMe: () => request('/api/user/me'),
  updateUserProfile: (payload) => request('/api/user/profile', { method: 'PUT', body: JSON.stringify(payload) }),
  cancelUserBooking: (id) => request(`/api/user/bookings/${id}/cancel`, { method: 'POST' }),
  attachUserBookingReceipt: (id, payment_receipt_url) =>
    request(`/api/user/bookings/${id}/receipt`, {
      method: 'POST',
      body: JSON.stringify({ payment_receipt_url })
    }),

  /* Panel Administrador */
  login: (email, password) => request('/api/admin/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  getAdminMe: () => request('/api/admin/me'),
  getDashboard: () => request('/api/admin/dashboard'),
  uploadImage: (file) => {
    const fd = new FormData();
    fd.append('image', file);
    return request('/api/admin/upload', { method: 'POST', body: fd });
  },
  updateSettings: (key, value) => request(`/api/admin/settings/${key}`, { method: 'PUT', body: JSON.stringify(value) }),
  sendAdminTestEmail: (to) => request('/api/admin/test-email', { method: 'POST', body: JSON.stringify({ to }) }),
  updatePassword: (payload) => request('/api/admin/password', { method: 'PUT', body: JSON.stringify(payload) }),

  createSpace: (payload) => request('/api/admin/spaces', { method: 'POST', body: JSON.stringify(payload) }),
  updateSpace: (id, payload) => request(`/api/admin/spaces/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteSpace: (id) => request(`/api/admin/spaces/${id}`, { method: 'DELETE' }),

  createPlan: (payload) => request('/api/admin/plans', { method: 'POST', body: JSON.stringify(payload) }),
  updatePlan: (id, payload) => request(`/api/admin/plans/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deletePlan: (id) => request(`/api/admin/plans/${id}`, { method: 'DELETE' }),

  createAmenity: (payload) => request('/api/admin/amenities', { method: 'POST', body: JSON.stringify(payload) }),
  updateAmenity: (id, payload) => request(`/api/admin/amenities/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteAmenity: (id) => request(`/api/admin/amenities/${id}`, { method: 'DELETE' }),

  createTestimonial: (payload) => request('/api/admin/testimonials', { method: 'POST', body: JSON.stringify(payload) }),
  updateTestimonial: (id, payload) => request(`/api/admin/testimonials/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteTestimonial: (id) => request(`/api/admin/testimonials/${id}`, { method: 'DELETE' }),

  createFaq: (payload) => request('/api/admin/faqs', { method: 'POST', body: JSON.stringify(payload) }),
  updateFaq: (id, payload) => request(`/api/admin/faqs/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteFaq: (id) => request(`/api/admin/faqs/${id}`, { method: 'DELETE' }),

  createAdminBooking: (payload) => request('/api/admin/bookings', { method: 'POST', body: JSON.stringify(payload) }),
  updateBooking: (id, payload) => request(`/api/admin/bookings/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteBooking: (id) => request(`/api/admin/bookings/${id}`, { method: 'DELETE' }),

  createBlockedSlot: (payload) => request('/api/admin/blocked-slots', { method: 'POST', body: JSON.stringify(payload) }),
  deleteBlockedSlot: (id) => request(`/api/admin/blocked-slots/${id}`, { method: 'DELETE' }),

  updateInquiry: (id, payload) => request(`/api/admin/inquiries/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteInquiry: (id) => request(`/api/admin/inquiries/${id}`, { method: 'DELETE' })
};
