import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { createDefaultRegistry, type ToolRegistry } from '../engine/tools/registry';
import { fileStorage } from './fileStorage';
import { SettingsStore, type Settings } from './store';

interface Ctx {
  store: SettingsStore;
  registry: ToolRegistry;
}

const SettingsContext = createContext<Ctx | null>(null);

export function SettingsProvider({ children, store: given }: { children: ReactNode; store?: SettingsStore }) {
  const value = useMemo<Ctx>(() => ({ store: given ?? new SettingsStore(fileStorage()), registry: createDefaultRegistry() }), [given]);
  useEffect(() => {
    if (!value.store.loaded) value.store.load();
  }, [value.store]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

function useCtx(): Ctx {
  const c = useContext(SettingsContext);
  if (!c) throw new Error('useSettings must be used inside <SettingsProvider>');
  return c;
}

/** Current settings plus the store to change them; re-renders on every change. */
export function useSettings(): { settings: Settings; store: SettingsStore; registry: ToolRegistry } {
  const { store, registry } = useCtx();
  const settings = useSyncExternalStore(store.subscribe, store.get);
  return { settings, store, registry };
}
