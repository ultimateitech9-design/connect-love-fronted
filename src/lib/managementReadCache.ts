import { getManagementToken } from './auth';

const values = new Map<string, { until: number; value: unknown }>();
const pending = new Map<string, Promise<unknown>>();
let identity: string | null = null;
let revision = 0;
function key(path: string) {
  const token = getManagementToken();
  if (token !== identity) { clearManagementReads(); identity = token; }
  return `${token || ''}:${path}`;
}
export function peekManagementRead<T>(path: string): T | undefined { return values.get(key(path))?.value as T | undefined; }
export function clearManagementReads() { revision++; values.clear(); pending.clear(); }
export async function cachedManagementRead<T>(path: string, load: (signal: AbortSignal) => Promise<T>, ttl = 15000): Promise<T> {
  const cacheKey = key(path), token = identity;
  const version = revision;
  const hit = values.get(cacheKey);
  if (hit && hit.until > Date.now()) return hit.value as T;
  const existing = pending.get(cacheKey);
  if (existing) return existing as Promise<T>;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  const work = Promise.resolve().then(() => load(controller.signal)).then(value => {
    if (version === revision && identity === token && getManagementToken() === token) {
      if (values.size >= 32) values.delete(values.keys().next().value!);
      values.set(cacheKey, { until: Date.now() + ttl, value });
    }
    return value;
  }).catch(error => { if (controller.signal.aborted) throw new Error('The server took too long. Please try again.'); throw error; })
    .finally(() => { clearTimeout(timer); if (pending.get(cacheKey) === work) pending.delete(cacheKey); });
  pending.set(cacheKey, work);
  return work;
}
