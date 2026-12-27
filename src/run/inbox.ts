/**
 * The images waiting to be processed, whether they came from the share sheet
 * or the in-app picker. Each delivery gets a new id, so sharing the same
 * image twice still starts a new run.
 */
export type InboxItem = { id: number } & ({ status: 'receiving' } | { status: 'ready'; uris: string[] } | { status: 'error'; message: string });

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
  put(uris: string[]) {
    set({ id: nextId++, status: 'ready', uris });
  },
  /** Deliver images that take a moment to arrive. A newer delivery wins over a slower, older one. */
  async receive(load: () => Promise<string[]>): Promise<void> {
    const id = nextId++;
    set({ id, status: 'receiving' });
    let result: InboxItem;
    try {
      const uris = await load();
      result = uris.length ? { id, status: 'ready', uris } : { id, status: 'error', message: 'No images were shared.' };
    } catch (e) {
      result = { id, status: 'error', message: e instanceof Error ? e.message : String(e) };
    }
    if (item?.id === id) set(result);
  },
};
