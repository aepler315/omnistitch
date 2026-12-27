/**
 * The images or screen recording waiting to be processed, whether they came from the share sheet
 * or the in-app picker. Each delivery gets a new id, so sharing the same
 * image twice still starts a new run.
 */
export interface Delivery {
  kind: 'images' | 'recording';
  uris: string[];
}

export type InboxItem = { id: number } & ({ status: 'receiving' } | ({ status: 'ready' } & Delivery) | { status: 'error'; message: string });

let item: InboxItem | null = null;
let nextId = 1;
const listeners = new Set<() => void>();

function set(next: InboxItem) {
  item = next;
  for (const l of listeners) l();
}

export const inbox = {
  get: (): InboxItem | null => item,
  subscribe: (fn: () => void): (() => void) => {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  put(d: Delivery) {
    set({ id: nextId++, status: 'ready', ...d });
  },
  /** Deliver files that take a moment to arrive. A newer delivery wins over a slower, older one. */
  async receive(load: () => Promise<Delivery>): Promise<void> {
    const id = nextId++;
    set({ id, status: 'receiving' });
    let result: InboxItem;
    try {
      const d = await load();
      result = d.uris.length ? { id, status: 'ready', ...d } : { id, status: 'error', message: 'No images or videos were shared.' };
    } catch (e) {
      result = { id, status: 'error', message: e instanceof Error ? e.message : String(e) };
    }
    if (item?.id === id) set(result);
  },
};
