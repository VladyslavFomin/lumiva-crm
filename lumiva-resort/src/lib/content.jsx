import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from './api.js';

const Ctx = createContext(null);
export const useSite = () => useContext(Ctx);

/** Всё содержание сайта приходит из CRM одним ответом */
export function ContentProvider({ fallback, children }) {
  const [state, setState] = useState({ data: null, error: null });
  const load = useCallback(() => api('content').then((data) => setState({ data, error: null })).catch((error) => setState({ data: null, error })), []);
  useEffect(() => { load(); }, [load]);
  const value = useMemo(() => {
    const d = state.data;
    if (!d) return null;
    const by = (section, parentId) => d.items.filter((i) => i.section === section && (parentId === undefined || i.parentId === parentId));
    return { ...d, by, cur: d.hotel.currency };
  }, [state.data]);
  return value ? <Ctx.Provider value={value}>{children}</Ctx.Provider> : fallback(state.error, load);
}

/** Запрос с состояниями: { data, error, loading, reload, set } */
export function useApi(path) {
  const [s, setS] = useState({ path: null, data: null, error: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return undefined;
    let live = true;
    api(path).then((data) => live && setS({ path, data, error: null })).catch((error) => live && setS({ path, data: null, error }));
    return () => { live = false; };
  }, [path, tick]);
  const fresh = s.path === path;
  return { data: fresh ? s.data : null, error: fresh ? s.error : null, loading: !!path && !fresh, reload: () => setTick((t) => t + 1), set: (data) => setS({ path, data, error: null }) };
}
