import { createContext, useContext, useEffect, useState } from 'react';
import { api, setToken } from './api.js';
import { cacheClearAll, cacheEnable } from './cache.js';
import { clearProductCache } from './offlineDb.js';
import { setShopName } from './format.js';
import { clearSession, getSession, saveSession } from './session.js';

// Forget every cached list when the session changes hands (see cache.js).
const forgetCaches = () => { clearSession(); cacheClearAll(); clearProductCache().catch(() => {}); };

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(localStorage.getItem('pos_token')));
  const [notice, setNotice] = useState(''); // e.g. "This shop is suspended", shown on the sign-in page
  const [shop, setShop] = useState(null);
  const signedIn = (r) => { setShopName(r.shop?.name); setShop(r.shop ?? null); setUser(r.user); };

  useEffect(() => {
    if (!localStorage.getItem('pos_token')) return;
    // With no internet (or a server that is down) carry on as whoever was signed in here. Only the server saying
    // the session is over (401, handled in api.js) or the shop is suspended signs anyone out.
    let restored = false;
    const restore = () => {
      const s = getSession();
      if (!s?.user) return false;
      restored = true; cacheEnable(); signedIn(s);
      return true;
    };
    const check = () => {
      if (!localStorage.getItem('pos_token')) return Promise.resolve();
      return api('/auth/me', { timeoutMs: 8000 }).then((r) => { cacheEnable(); saveSession(r); signedIn(r); setNotice(''); })
        .catch((e) => {
          if (e.code === 'SHOP_SUSPENDED') { setToken(''); setNotice(e.message); }
          else if (e.status !== 401 && !restored && !restore()) setNotice('Cannot reach the server. Check your internet connection.');
        });
    };
    if (!navigator.onLine) restore();
    check().finally(() => setLoading(false));
    window.addEventListener('online', check);
    return () => window.removeEventListener('online', check);
  }, []);

  useEffect(() => {
    const out = () => { forgetCaches(); setUser(null); };
    const suspended = (e) => { setToken(''); forgetCaches(); setUser(null); setNotice(e.detail || 'This shop is suspended'); };
    window.addEventListener('auth:expired', out);
    window.addEventListener('shop:suspended', suspended);
    return () => { window.removeEventListener('auth:expired', out); window.removeEventListener('shop:suspended', suspended); };
  }, []);

  const login = async (username, password) => {
    const r = await api('/auth/login', { method: 'POST', body: { username, password } });
    forgetCaches(); // anything left from a previous user
    cacheEnable();
    setToken(r.token);
    setNotice('');
    saveSession({ user: r.user, shop: r.shop });
    signedIn(r);
  };
  const logout = () => {
    setToken(''); forgetCaches(); setUser(null);
    try { sessionStorage.removeItem('pos_landed'); } catch { /* private mode */ } // next sign-in opens the dashboard again
  };
  // Changing the password signs out every other session; this one carries on with the fresh token.
  const changePassword = async (currentPassword, newPassword) => {
    const r = await api('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } });
    setToken(r.token);
    saveSession({ ...getSession(), user: r.user });
    setUser(r.user);
  };

  return <Ctx.Provider value={{ user, shop, loading, login, logout, changePassword, notice, isOwner: user?.role === 'owner' }}>{children}</Ctx.Provider>;
}
