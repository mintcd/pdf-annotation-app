'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { PdfPlugin, PdfPluginHostContext } from './types.ts';

type Listener = () => void;

class PdfPluginStateStore {
  private readonly states = new Map<string, unknown>();
  private readonly listeners = new Map<string, Set<Listener>>();

  public get(id: string): unknown {
    return this.states.get(id);
  }

  public set(id: string, value: unknown): void {
    if (this.states.has(id) && Object.is(this.states.get(id), value)) return;
    this.states.set(id, value);
    this.emit(id);
  }

  public delete(id: string): void {
    if (!this.states.has(id)) return;
    this.states.delete(id);
    this.emit(id);
  }

  public subscribe(id: string, listener: Listener): () => void {
    let set = this.listeners.get(id);
    if (!set) {
      set = new Set();
      this.listeners.set(id, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set?.size === 0) this.listeners.delete(id);
    };
  }

  private emit(id: string): void {
    const set = this.listeners.get(id);
    if (!set) return;
    for (const listener of set) listener();
  }
}

type PdfPluginRegistryValue = {
  readonly plugins: readonly PdfPlugin<unknown>[];
  readonly pluginIds: ReadonlySet<string>;
  readonly store: PdfPluginStateStore;
};

const PdfPluginRegistryContext = createContext<PdfPluginRegistryValue | null>(null);
const PdfHostReactContext = createContext<PdfPluginHostContext | null>(null);

function PluginRunner({
  plugin,
  host,
  store,
}: {
  readonly plugin: PdfPlugin<unknown>;
  readonly host: PdfPluginHostContext;
  readonly store: PdfPluginStateStore;
}) {
  const state = plugin.usePlugin ? plugin.usePlugin(host) : undefined;

  useEffect(() => {
    store.set(plugin.id, state);
  }, [plugin.id, state, store]);

  useEffect(() => {
    return () => {
      store.delete(plugin.id);
    };
  }, [plugin.id, store]);

  return null;
}

export function PdfPluginProvider({
  host,
  plugins,
  children,
}: {
  readonly host: PdfPluginHostContext;
  readonly plugins: readonly PdfPlugin<unknown>[];
  readonly children: ReactNode;
}) {
  const [store] = useState(() => new PdfPluginStateStore());

  const pluginIds = useMemo(
    () => new Set(plugins.map((plugin) => plugin.id)),
    [plugins],
  );

  const registryValue = useMemo<PdfPluginRegistryValue>(
    () => ({ plugins, pluginIds, store }),
    [pluginIds, plugins, store],
  );

  return (
    <PdfPluginRegistryContext.Provider value={registryValue}>
      <PdfHostReactContext.Provider value={host}>
        {plugins.map((plugin) => (
          <PluginRunner key={plugin.id} plugin={plugin} host={host} store={store} />
        ))}
        {children}
      </PdfHostReactContext.Provider>
    </PdfPluginRegistryContext.Provider>
  );
}

export function usePdfHost(): PdfPluginHostContext | null {
  return useContext(PdfHostReactContext);
}

export function usePdfPlugin<TState>(plugin: PdfPlugin<TState>): TState | undefined {
  const registry = useContext(PdfPluginRegistryContext);
  const pluginId = plugin.id;

  const subscribe = useCallback(
    (onStoreChange: Listener) => {
      if (!registry) return () => undefined;
      return registry.store.subscribe(pluginId, onStoreChange);
    },
    [pluginId, registry],
  );

  const getSnapshot = useCallback((): TState | undefined => {
    if (!registry || !registry.pluginIds.has(pluginId)) return undefined;
    return registry.store.get(pluginId) as TState | undefined;
  }, [pluginId, registry]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
