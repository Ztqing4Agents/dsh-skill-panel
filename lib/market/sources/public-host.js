/**
 * The public-host guard: one hostname check shared by the Git cache and the JSON fetcher.
 *
 * A literal private or loopback host is refused before any lookup happens; a hostname gets
 * one DNS lookup and is refused when any returned address is private, loopback or link-local.
 * The guard is the single implementation of "is this host allowed to be contacted", so the
 * add chain, the Git refresh check and every JSON request hop cannot drift apart.
 */
import { lookup as dnsLookup } from 'node:dns/promises';

import { marketError } from '../errors.js';
import { isPrivateAddress, isPrivateHostLiteral } from './git-address.js';

/**
 * Build one host guard bound to a DNS lookup.
 * @param {{lookup?: (host: string, settings?: object) => Promise<object|object[]>}} [options] -
 *   injectable DNS lookup; defaults to `node:dns/promises.lookup`.
 * @returns {(url: string) => Promise<void>} resolves when the host is public.
 */
export function createHostGuard(options = {}) {
  const lookup = typeof options.lookup === 'function'
    ? options.lookup
    : (host, settings) => dnsLookup(host, settings);

  /**
   * Refuse a host that is a private literal or resolves to a private or loopback address.
   * @param {string} url - normalized https URL.
   * @returns {Promise<void>} resolves when the host is public.
   * @throws {import('../errors.js').MarketError} E_SOURCE_PRIVATE_ADDRESS or
   *   E_SOURCE_UNREACHABLE.
   */
  async function assertPublicHost(url) {
    let host = '';
    try {
      host = new URL(String(url)).hostname.toLowerCase();
    } catch {
      throw marketError('E_SOURCE_INPUT_INVALID', 'the address could not be parsed');
    }
    if (host === '') throw marketError('E_SOURCE_INPUT_INVALID', 'the address has no host');
    if (isPrivateHostLiteral(host)) {
      throw marketError('E_SOURCE_PRIVATE_ADDRESS', 'private or loopback addresses are not supported');
    }
    // IP literals were already judged above; a hostname gets one DNS lookup.
    if (/^[\d.]+$/.test(host) || host.includes(':')) return;
    let addresses;
    try {
      addresses = await lookup(host, { all: true });
    } catch {
      throw marketError('E_SOURCE_UNREACHABLE', 'the source host could not be resolved');
    }
    const list = Array.isArray(addresses) ? addresses : [addresses];
    if (list.length === 0) throw marketError('E_SOURCE_UNREACHABLE', 'the source host could not be resolved');
    if (list.some((entry) => isPrivateAddress(entry?.address))) {
      throw marketError('E_SOURCE_PRIVATE_ADDRESS', 'private or loopback addresses are not supported');
    }
  }

  return assertPublicHost;
}
