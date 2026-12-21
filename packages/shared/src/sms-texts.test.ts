import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smsParts, smsPinReminder, smsSentToPlace } from './sms-texts';

// The longest links Wasly sends: the pin link with its key, on the public address.
const PIN = 'https://wasl.com.ly/p/AbCdEfGhIjKlMnOp?k=AbCdEfGhIjKlMnOp';
const SHOP = 'متجر الأناقة للملابس';

test('counts Arabic and Latin text messages', () => {
  assert.equal(smsParts('a'.repeat(160)), 1);
  assert.equal(smsParts('a'.repeat(161)), 2);
  assert.equal(smsParts('ب'.repeat(70)), 1);
  assert.equal(smsParts('ب'.repeat(71)), 2);
});

test('the saved-place and window texts go as at most two messages with a long shop name and the full link', () => {
  for (const text of [
    smsSentToPlace(SHOP, 'عند الأهل', PIN),
    smsPinReminder(SHOP, PIN, { areaKnown: true, windows: true }),
    smsPinReminder(SHOP, PIN, { areaKnown: false, windows: true }),
    smsPinReminder(SHOP, PIN, { areaKnown: true, windows: false }),
    smsPinReminder(SHOP, PIN, { areaKnown: false, windows: false }),
  ]) {
    assert.ok(smsParts(text) <= 2, `${text} is ${smsParts(text)} messages`);
    // The words alone, without the link, fit in one.
    assert.equal(smsParts(text.replace(PIN, '')), 1, text);
  }
});
