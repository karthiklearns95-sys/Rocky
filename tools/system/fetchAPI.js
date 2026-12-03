import dns from 'dns/promises';
import net from 'net';

/**
 * Fetch API Tool - read public JSON from the web (GET only).
 *
 * The address comes from a language model, so it is checked first: only http(s), and never this
 * computer or the local network (Ollama on localhost:11434, the router's admin page, other devices).
 * The host name is resolved and every address it points at is checked, so a public-looking name that
 * resolves to a private address is refused too. Redirects are not followed, since one could lead to
 * a private address.
 */

/** Is this IP address on this computer or a private/local network? */
export function isPrivateAddress(ip) {
  const v = net.isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    if (x === '::' || x === '::1') return true;
    if (x.startsWith('::ffff:')) return isPrivateAddress(x.slice(7));      // IPv4-mapped
    return /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith('ff');   // unique-local, link-local, multicast
  }
  return true;                                                                // not an IP at all: refuse
}

/** Check an address before fetching. Returns { ok: true, url } or { ok: false, error }. */
export async function checkEndpoint(endpoint, { lookup = (h) => dns.lookup(h, { all: true }) } = {}) {
  let url;
  try { url = new URL(String(endpoint)); } catch { return { ok: false, error: `"${endpoint}" is not a web address.` }; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, error: 'Only http and https addresses can be fetched.' };
  if (url.username || url.password) return { ok: false, error: 'Addresses with a user name or password are not fetched.' };
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    return { ok: false, error: 'Rocky does not fetch addresses on this computer or the local network.' };
  }
  let addresses;
  try {
    addresses = net.isIP(host) ? [{ address: host }] : await lookup(host);
  } catch (err) {
    return { ok: false, error: `Could not find ${host} (${err.code || err.message}).` };
  }
  if (!addresses?.length || addresses.some((a) => isPrivateAddress(a.address))) {
    return { ok: false, error: 'Rocky does not fetch addresses on this computer or the local network.' };
  }
  return { ok: true, url: url.href };
}

export default async function fetchAPI(args, { fetchFn = fetch, lookup, timeoutMs = 10000 } = {}) {
  const { endpoint } = args || {};
  if (!endpoint) return { success: false, error: "Grace, Rocky needs an API endpoint." };

  const checked = await checkEndpoint(endpoint, lookup ? { lookup } : {});
  if (!checked.ok) return { success: false, error: checked.error };

  console.log(`[Tool: fetchAPI] Fetching: ${checked.url}`);
  try {
    const response = await fetchFn(checked.url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status >= 300 && response.status < 400) {
      return { success: false, error: 'The address redirects elsewhere; Rocky does not follow redirects.' };
    }
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

    const data = await response.json();
    return { success: true, data: JSON.stringify(data).substring(0, 500) + '...' }; // Limit output length
  } catch (error) {
    console.error(`[Tool: fetchAPI] Error:`, error.message);
    return { success: false, error: "Rocky couldn't fetch the data." };
  }
}
