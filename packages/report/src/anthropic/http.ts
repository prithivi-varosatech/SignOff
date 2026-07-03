export interface HttpDeps {
  fetch: typeof fetch;
  adminKey: string;
  version?: string;
}

export const ANTHROPIC_BASE = "https://api.anthropic.com";
export const ANTHROPIC_VERSION = "2023-06-01";

/** GET `url?params` with Anthropic admin headers; throw a clear error on non-2xx. */
export async function getJson(
  deps: HttpDeps,
  url: string,
  params: Record<string, string>,
): Promise<unknown> {
  const qs = new URLSearchParams(params).toString();
  const full = qs ? `${url}?${qs}` : url;
  const res = await deps.fetch(full, {
    headers: {
      "x-api-key": deps.adminKey,
      "anthropic-version": deps.version ?? ANTHROPIC_VERSION,
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Anthropic API ${res.status} for ${url}: ${body.slice(0, 200)}`);
  }
  return res.json();
}

/**
 * Generic cursor paginator. Calls getJson repeatedly, threading `nextCursor`
 * back as `cursorParam`, accumulating `items`, until `extract` returns
 * `nextCursor === null`. A page cap guards against a runaway loop.
 */
export async function paginate<T>(
  deps: HttpDeps,
  url: string,
  baseParams: Record<string, string>,
  extract: (body: unknown) => { items: T[]; nextCursor: string | null },
  cursorParam: string,
): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 10000; page++) {
    const params = cursor ? { ...baseParams, [cursorParam]: cursor } : { ...baseParams };
    const body = await getJson(deps, url, params);
    const { items, nextCursor } = extract(body);
    out.push(...items);
    if (!nextCursor) break;
    cursor = nextCursor;
  }
  return out;
}
