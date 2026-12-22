// Who is signed in on this device, remembered so the till still opens with no internet. The server checks the account
// again as soon as it can be reached. Removed on sign-out.
const KEY = 'pos_session';
export const getSession = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
export const saveSession = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } };
export const clearSession = () => { try { localStorage.removeItem(KEY); } catch { /* private mode */ } };
