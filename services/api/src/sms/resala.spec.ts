import { ResalaSmsSender, toResalaPhone } from './sms-sender';

function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { fn, calls };
}

describe('ResalaSmsSender', () => {
  it('requests a 6-digit pin and returns it', async () => {
    const { fn, calls } = fakeFetch(201, { pin: '482913', status: 'accepted' });
    const sms = new ResalaSmsSender({ apiKey: 'k', sender: 'Wasly', fetchFn: fn });
    await expect(sms.sendLoginCode('+218912345678', 6)).resolves.toBe('482913');
    const url = new URL(calls[0].url);
    expect(url.pathname).toBe('/api/v1/pins');
    expect(url.searchParams.get('len')).toBe('6');
    expect(url.searchParams.get('sender')).toBe('Wasly');
    expect(url.searchParams.has('test')).toBe(false);
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer k');
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ phone: '218912345678' });
  });

  it('adds test=true in test mode', async () => {
    const { fn, calls } = fakeFetch(201, { pin: '123456' });
    await new ResalaSmsSender({ apiKey: 'k', test: true, fetchFn: fn }).sendLoginCode('+218912345678', 6);
    expect(new URL(calls[0].url).searchParams.get('test')).toBe('true');
  });

  it('turns provider errors into sms_failed', async () => {
    const { fn } = fakeFetch(400, { type: 'InsufficientCredit', message: 'no balance' });
    const sms = new ResalaSmsSender({ apiKey: 'k', fetchFn: fn });
    await expect(sms.sendLoginCode('+218912345678', 6)).rejects.toMatchObject({ code: 'sms_failed' });
  });

  it('formats phones without the plus sign', () => {
    expect(toResalaPhone('+218912345678')).toBe('218912345678');
  });
});
