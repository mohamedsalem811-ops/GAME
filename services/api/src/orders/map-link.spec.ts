import { describe, expect, it } from 'vitest';
import { allowedMapUrl, resolveMapLink } from './map-link';

const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });

describe('short map links', () => {
  it('follows Google redirects to the pin', async () => {
    const seen: string[] = [];
    const fake = (async (url: URL) => {
      seen.push(url.toString());
      if (url.hostname === 'maps.app.goo.gl') return redirect('https://www.google.com/maps/place/Shop/@32.88,13.18,17z/data=!3d32.8872!4d13.1913');
      return new Response('no');
    }) as unknown as typeof fetch;
    expect(await resolveMapLink('https://maps.app.goo.gl/Ab12Cd', fake)).toEqual({ lat: 32.8872, lng: 13.1913 });
    expect(seen).toEqual(['https://maps.app.goo.gl/Ab12Cd']);
  });

  it('never leaves Google, and gives up on a page with no pin', async () => {
    let calls = 0;
    const toElsewhere = (async () => {
      calls++;
      return redirect('http://169.254.169.254/latest/meta-data');
    }) as unknown as typeof fetch;
    expect(await resolveMapLink('https://maps.app.goo.gl/Ab12Cd', toElsewhere)).toBeNull();
    expect(calls).toBe(1);
    expect(await resolveMapLink('https://evil.example/x', toElsewhere)).toBeNull();
    expect(calls).toBe(1);
    expect(allowedMapUrl('http://maps.app.goo.gl/x')).toBeNull();
    expect(allowedMapUrl('https://maps.app.goo.gl:8080/x')).toBeNull();
    const noPin = (async () => new Response('<html>')) as unknown as typeof fetch;
    expect(await resolveMapLink('https://maps.app.goo.gl/Ab12Cd', noPin)).toBeNull();
  });
});
