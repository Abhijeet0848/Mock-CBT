const DB_NAME = 'EXAM_SIMULATOR';
const DB_VERSION = 1;
const STORE_NAME = 'kv_store';

const QUESTIONS_KEY = 'exam_question_bank';
const PASSAGES_KEY = 'exam_passages';
const HISTORY_KEY = 'exam_attempt_history';
const DIAGNOSTICS_KEY = 'exam_last_diagnostics';
const ACTIVE_ATTEMPT_KEY = 'exam_active_attempt';
const CONFIG_KEY = 'exam_config';

// Legacy IndexedDB keys from the UGC NET-only version (migrated automatically)
const LEGACY_KEYS = {
  [QUESTIONS_KEY]: 'ugc_net_question_bank',
  [PASSAGES_KEY]: 'ugc_net_passages',
  [HISTORY_KEY]: 'ugc_net_attempt_history',
  [DIAGNOSTICS_KEY]: 'ugc_net_last_diagnostics',
  [ACTIVE_ATTEMPT_KEY]: 'ugc_net_active_attempt',
};

let dbPromise = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
    });
  }
  return dbPromise;
}

async function getStore(mode = 'readonly') {
  const db = await getDb();
  const tx = db.transaction(STORE_NAME, mode);
  return tx.objectStore(STORE_NAME);
}

function kvGet(key, fallback) {
  return new Promise((resolve) => {
    getStore('readonly')
      .then((store) => {
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result ?? fallback);
        req.onerror = () => resolve(fallback);
      })
      .catch(() => resolve(fallback));
  });
}

function kvSet(key, value) {
  return new Promise((resolve, reject) => {
    getStore('readwrite')
      .then((store) => {
        const req = store.put(value, key);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      })
      .catch(reject);
  });
}

function kvRemove(key) {
  return new Promise((resolve, reject) => {
    getStore('readwrite')
      .then((store) => {
        const req = store.delete(key);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      })
      .catch(reject);
  });
}

function wsKey(key) {
  return `${getWorkspaceId()}::${key}`;
}

async function kvGetMigrated(key, fallback) {
  const scoped = wsKey(key);
  const value = await kvGet(scoped, undefined);
  if (value !== undefined) return value;
  // legacy unscoped key (default workspace)
  if (getWorkspaceId() === 'default') {
    const old = await kvGet(key, undefined);
    if (old !== undefined) {
      await kvSet(scoped, old).catch(() => {});
      return old;
    }
    const legacyKey = LEGACY_KEYS[key];
    if (legacyKey) {
      const legacyValue = await kvGet(legacyKey, fallback);
      if (legacyValue !== undefined && legacyValue !== fallback) {
        await kvSet(scoped, legacyValue).catch(() => {});
      }
      return legacyValue;
    }
  }
  return fallback;
}

async function kvSetScoped(key, value) { return kvSet(wsKey(key), value); }
async function kvRemoveScoped(key) { return kvRemove(wsKey(key)); }

const API_KEY = (import.meta.env.VITE_APP_API_KEY || '').trim();
const AUTH_TOKEN_KEY = 'exam_auth_token';
const AUTH_USER_KEY = 'exam_auth_user';
const DEMO_MODE_KEY = 'exam_demo_mode';
const WORKSPACE_KEY = 'exam_workspace_id';

export function getWorkspaceId() {
  try { return localStorage.getItem(WORKSPACE_KEY) || 'default'; } catch { return 'default'; }
}
export function setWorkspaceId(id) {
  try { localStorage.setItem(WORKSPACE_KEY, id || 'default'); } catch {}
}

export function isDemoMode() {
  try { return localStorage.getItem(DEMO_MODE_KEY) === '1'; } catch { return false; }
}
export function setDemoMode(enabled) {
  try {
    if (enabled) localStorage.setItem(DEMO_MODE_KEY, '1');
    else localStorage.removeItem(DEMO_MODE_KEY);
  } catch {}
}

export function getAuthToken() {
  try { return localStorage.getItem(AUTH_TOKEN_KEY) || ''; } catch { return ''; }
}
export function setAuthSession(token, user) {
  try {
    localStorage.setItem(AUTH_TOKEN_KEY, token || '');
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user || null));
  } catch {}
}
export function clearAuthSession() {
  try {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(AUTH_USER_KEY);
  } catch {}
}
export function getStoredUser() {
  try {
    const raw = localStorage.getItem(AUTH_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

async function apiRequest(path, options = {}) {
  if (isDemoMode() && !path.startsWith('/auth/')) {
    const err = new Error('Demo mode (local only)');
    err.status = 0;
    throw err;
  }
  const method = options.method || 'GET';
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (API_KEY) headers['x-api-key'] = API_KEY;
  headers['x-workspace-id'] = getWorkspaceId();
  const token = getAuthToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`/api${path}`, {
    ...options,
    headers,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    let message = `API ${res.status}`;
    try {
      const parsed = body ? JSON.parse(body) : null;
      if (parsed?.error) message = parsed.error;
    } catch {
      if (body) message = body.slice(0, 200);
    }
    console.warn(`[storage] ${method} /api${path} failed (${res.status}): ${body.slice(0, 200)}`);
    const err = new Error(message);
    err.status = res.status;
    if (res.status === 401) clearAuthSession();
    throw err;
  }
  return res.json();
}

export async function signupUser({ name, email, password }) {
  const data = await apiRequest('/auth/signup', { method: 'POST', body: JSON.stringify({ name, email, password }) });
  if (data?.token) setAuthSession(data.token, data.user);
  return data;
}
export async function loginUser({ email, password }) {
  const data = await apiRequest('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  if (data?.token) setAuthSession(data.token, data.user);
  return data;
}
export async function fetchCurrentUser() {
  const data = await apiRequest('/auth/me');
  if (data?.user) setAuthSession(getAuthToken(), data.user);
  return data?.user || null;
}

export async function changePassword({ currentPassword, newPassword }) {
  return apiRequest('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}
export async function clearLocalUserData() {
  await Promise.all([
    kvRemoveScoped(QUESTIONS_KEY).catch(() => {}),
    kvRemoveScoped(PASSAGES_KEY).catch(() => {}),
    kvRemove(HISTORY_KEY).catch(() => {}),
    kvRemove(DIAGNOSTICS_KEY).catch(() => {}),
    kvRemoveScoped(ACTIVE_ATTEMPT_KEY).catch(() => {}),
    kvRemove(CONFIG_KEY).catch(() => {}),
  ]);
}

export function logoutUser() {
  clearAuthSession();
  setDemoMode(false);
}

export async function checkMongoHealth() {
  try {
    const data = await apiRequest('/health');
    return {
      connected: Boolean(data?.connected),
      dbName: data?.dbName || 'ugc_net_mock_test',
      error: data?.error || null,
    };
  } catch (err) {
    return {
      connected: false,
      dbName: 'ugc_net_mock_test',
      error: err?.message || 'API server unreachable',
    };
  }
}

export async function checkMongoDebug() {
  try {
    const data = await apiRequest('/debug');
    console.info(
      `[storage] MongoDB ${data.connected ? 'CONNECTED' : 'DISCONNECTED'} (${data.dbName})`,
      data.connected ? data.collections : data.errorDetail || data.error,
      'Requests:', data.recentRequests
    );
    return data;
  } catch (err) {
    console.warn('[storage] /api/debug unavailable:', err?.message || err);
    return null;
  }
}

export async function loadQuestions() {
  try {
    const data = await apiRequest('/questions');
    if (Array.isArray(data)) {
      await kvSetScoped(QUESTIONS_KEY, data).catch(() => {});
      return data;
    }
  } catch {
    // Fallback to IndexedDB when MongoDB is unavailable
  }
  const local = await kvGetMigrated(QUESTIONS_KEY, []);
  return Array.isArray(local) ? local : [];
}

export async function saveQuestions(questions) {
  const list = questions || [];
  await kvSetScoped(QUESTIONS_KEY, list).catch(() => {});
  try {
    await apiRequest('/questions', {
      method: 'PUT',
      body: JSON.stringify(list),
    });
  } catch {
    // IndexedDB already updated as fallback
  }
}

export async function clearQuestions() {
  await Promise.all([
    kvRemoveScoped(QUESTIONS_KEY).catch(() => {}),
    kvRemoveScoped(PASSAGES_KEY).catch(() => {}),
    kvRemoveScoped(ACTIVE_ATTEMPT_KEY).catch(() => {}),
  ]);
  try {
    await apiRequest('/questions', { method: 'DELETE' });
  } catch {
    // IndexedDB already cleared
  }
}

export async function loadPassages() {
  try {
    const data = await apiRequest('/passages');
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      await kvSetScoped(PASSAGES_KEY, data).catch(() => {});
      return data;
    }
  } catch {
    // Fallback to IndexedDB
  }
  const local = await kvGetMigrated(PASSAGES_KEY, {});
  return local && typeof local === 'object' && !Array.isArray(local) ? local : {};
}

export async function savePassages(passages) {
  const map = passages || {};
  await kvSetScoped(PASSAGES_KEY, map).catch(() => {});
  try {
    await apiRequest('/passages', {
      method: 'PUT',
      body: JSON.stringify(map),
    });
  } catch {
    // IndexedDB already updated
  }
}

export async function loadDiagnostics() {
  try {
    const data = await apiRequest(`/state/${DIAGNOSTICS_KEY}`);
    if (data !== undefined) {
      await kvSetScoped(DIAGNOSTICS_KEY, data).catch(() => {});
      return data;
    }
  } catch {
    // Fallback to IndexedDB
  }
  return await kvGetMigrated(DIAGNOSTICS_KEY, null);
}

export async function saveDiagnostics(stats) {
  await kvSetScoped(DIAGNOSTICS_KEY, stats).catch(() => {});
  try {
    await apiRequest(`/state/${DIAGNOSTICS_KEY}`, {
      method: 'PUT',
      body: JSON.stringify({ value: stats }),
    });
  } catch {
    // IndexedDB already updated
  }
}

export async function loadHistory() {
  try {
    const data = await apiRequest('/history');
    if (Array.isArray(data)) {
      await kvSetScoped(HISTORY_KEY, data).catch(() => {});
      return data;
    }
  } catch {
    // Fallback to IndexedDB
  }
  const local = await kvGetMigrated(HISTORY_KEY, []);
  return Array.isArray(local) ? local : [];
}

export async function saveAttempt(attempt) {
  try {
    const updated = await apiRequest('/history', {
      method: 'POST',
      body: JSON.stringify(attempt),
    });
    if (Array.isArray(updated)) {
      await kvSetScoped(HISTORY_KEY, updated).catch(() => {});
      return updated;
    }
  } catch {
    // Fallback to IndexedDB
  }
  const existing = await kvGetMigrated(HISTORY_KEY, []);
  const updated = [attempt, ...(Array.isArray(existing) ? existing : [])];
  await kvSetScoped(HISTORY_KEY, updated).catch(() => {});
  return updated;
}

export async function deleteAttempt(id) {
  try {
    const updated = await apiRequest(`/history/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (Array.isArray(updated)) {
      await kvSetScoped(HISTORY_KEY, updated).catch(() => {});
      return updated;
    }
  } catch {
    // fallback
  }
  const existing = await kvGetMigrated(HISTORY_KEY, []);
  const updated = (Array.isArray(existing) ? existing : []).filter((a) => a.id !== id);
  await kvSetScoped(HISTORY_KEY, updated).catch(() => {});
  return updated;
}

export async function clearHistory() {
  try {
    const updated = await apiRequest('/history', { method: 'DELETE' });
    if (Array.isArray(updated)) {
      await kvSetScoped(HISTORY_KEY, updated).catch(() => {});
      return updated;
    }
  } catch {}
  await kvSetScoped(HISTORY_KEY, []).catch(() => {});
  return [];
}



export async function loadActiveAttempt() {
  try {
    const data = await apiRequest(`/state/${ACTIVE_ATTEMPT_KEY}`);
    if (data !== undefined) {
      return data;
    }
  } catch {
    // Fallback to IndexedDB
  }
  return await kvGetMigrated(ACTIVE_ATTEMPT_KEY, null);
}

export async function saveActiveAttempt(attempt) {
  if (!attempt) {
    await kvRemoveScoped(ACTIVE_ATTEMPT_KEY).catch(() => {});
    try {
      await apiRequest(`/state/${ACTIVE_ATTEMPT_KEY}`, { method: 'DELETE' });
    } catch {
      // ignore
    }
    return;
  }

  await kvSetScoped(ACTIVE_ATTEMPT_KEY, attempt).catch(() => {});
  try {
    await apiRequest(`/state/${ACTIVE_ATTEMPT_KEY}`, {
      method: 'PUT',
      body: JSON.stringify({ value: attempt }),
    });
  } catch {
    // IndexedDB already updated
  }
}

export async function loadExamConfig() {
  try {
    const data = await apiRequest(`/state/${CONFIG_KEY}`);
    if (data && typeof data === 'object') {
      await kvSetScoped(CONFIG_KEY, data).catch(() => {});
      return data;
    }
  } catch {
    // Fallback to IndexedDB
  }
  return await kvGet(CONFIG_KEY, null);
}

export async function saveExamConfig(config) {
  if (!config) return;
  await kvSetScoped(CONFIG_KEY, config).catch(() => {});
  try {
    await apiRequest(`/state/${CONFIG_KEY}`, {
      method: 'PUT',
      body: JSON.stringify({ value: config }),
    });
  } catch {
    // IndexedDB already updated
  }
}
