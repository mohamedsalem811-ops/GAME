import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseChat, pointFromText } from './chat-parse';

test('reads the pin from a WhatsApp or Google Maps location', () => {
  // WhatsApp "send location" on Android and iPhone.
  assert.deepEqual(pointFromText('https://maps.google.com/?q=32.887209,13.191338'), { lat: 32.887209, lng: 13.191338 });
  assert.deepEqual(pointFromText('https://maps.google.com/maps?q=loc:32.8872,13.1913'), { lat: 32.8872, lng: 13.1913 });
  // A place link: its own pin, not the map's centre.
  assert.deepEqual(
    pointFromText('https://www.google.com/maps/place/x/@32.8800,13.1800,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d32.8872!4d13.1913'),
    { lat: 32.8872, lng: 13.1913 },
  );
  assert.deepEqual(pointFromText('https://www.google.com/maps/@32.8872,13.1913,15z'), { lat: 32.8872, lng: 13.1913 });
  assert.deepEqual(pointFromText('https://www.google.com/maps/search/32.8872,+13.1913'), { lat: 32.8872, lng: 13.1913 });
  assert.deepEqual(pointFromText('geo:32.8872,13.1913?z=16'), { lat: 32.8872, lng: 13.1913 });
  // Encoded inside a consent page, and plain coordinates in Arabic digits.
  assert.deepEqual(pointFromText('https://consent.google.com/m?continue=https%3A%2F%2Fwww.google.com%2Fmaps%2F%4032.8872%2C13.1913%2C15z'), { lat: 32.8872, lng: 13.1913 });
  assert.deepEqual(pointFromText('موقعي ٣٢٫٨٨٧٢، ١٣٫١٩١٣'.replace(/٫/g, '.')), { lat: 32.8872, lng: 13.1913 });
  // Not Libya, or no pin at all.
  assert.equal(pointFromText('https://maps.google.com/?q=48.8566,2.3522'), null);
  assert.equal(pointFromText('https://maps.google.com/?q=Tripoli'), null);
});

test('a message with a location: the pin, and its digits are not taken as a phone or price', () => {
  const p = parseChat('منى 0925551234\nhttps://maps.google.com/?q=32.887209,13.191338\n150 دينار');
  assert.deepEqual(p.point, { lat: 32.887209, lng: 13.191338 });
  assert.equal(p.recipientPhone, '+218925551234');
  assert.equal(p.goodsLyd, 150);
  const short = parseChat('هذا موقعي https://maps.app.goo.gl/Ab12Cd34Ef 0912345678');
  assert.equal(short.mapLink, 'https://maps.app.goo.gl/Ab12Cd34Ef');
  assert.equal(short.point, undefined);
  assert.equal(short.goodsLyd, undefined);
});
