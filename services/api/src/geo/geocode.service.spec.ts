import { describe, expect, it } from 'vitest';
import { MemoryKvStore } from '../common/kv-store';
import { GeocodeService, shortName } from './geocode.service';
import type { AppConfig } from '../config';
import type { Db } from '../db/database';

const answer = {
  status: 'OK',
  results: [
    {
      address_components: [
        { long_name: '12', types: ['street_number'] },
        { long_name: 'شارع عمر المختار', types: ['route'] },
        { long_name: 'الظهرة', types: ['neighborhood', 'political'] },
        { long_name: 'طرابلس', types: ['locality', 'political'] },
      ],
    },
  ],
};

function service(key: string | undefined, reply: unknown) {
  const s = new GeocodeService({ GOOGLE_MAPS_API_KEY: key } as AppConfig, new MemoryKvStore(), {} as Db);
  let calls = 0;
  s.fetchImpl = (async () => {
    calls++;
    return { json: async () => reply } as Response;
  }) as typeof fetch;
  return { s, calls: () => calls };
}

describe('street names from Google', () => {
  it('reads the street and the neighbourhood', () => {
    expect(shortName(answer)).toBe('شارع عمر المختار، الظهرة');
    expect(shortName({ status: 'OK', results: [{ address_components: [{ long_name: 'Unnamed Road', types: ['route'] }, { long_name: 'سوق الجمعة', types: ['sublocality'] }] }] })).toBe('سوق الجمعة');
    expect(shortName({ status: 'ZERO_RESULTS', results: [] })).toBeNull();
  });

  it('asks Google once per spot, and nothing without a key or on an error', async () => {
    const a = service('AIza-test', answer);
    expect(await a.s.streetName(32.8955, 13.181)).toBe('شارع عمر المختار، الظهرة');
    expect(await a.s.streetName(32.89551, 13.18101)).toBe('شارع عمر المختار، الظهرة');
    expect(a.calls()).toBe(1);

    const none = service(undefined, answer);
    expect(await none.s.streetName(32.8955, 13.181)).toBeNull();
    expect(none.calls()).toBe(0);

    const denied = service('AIza-test', { status: 'REQUEST_DENIED' });
    expect(await denied.s.streetName(32.8955, 13.181)).toBeNull();
  });
});
