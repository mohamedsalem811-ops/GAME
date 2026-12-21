import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_FEATURE_SETTINGS, featureFlags, featureOn, featureSettingsSchema, FEATURES, mergeFeatureSettings } from './features';
import { handlingBlocked, handlingClash, handlingSchema } from './orders';

const shop = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';

test('everything starts off and the defaults pass the schema', () => {
  assert.ok(featureSettingsSchema.safeParse(DEFAULT_FEATURE_SETTINGS).success);
  for (const f of FEATURES) assert.equal(featureOn(DEFAULT_FEATURE_SETTINGS, f, shop), false);
});

test('the three positions of a switch', () => {
  const s = mergeFeatureSettings({ switches: { handling: { mode: 'chosen', chosen: [shop] }, whatsapp: { mode: 'everyone', chosen: [] } } });
  assert.equal(featureOn(s, 'handling', shop), true);
  assert.equal(featureOn(s, 'handling', other), false);
  assert.equal(featureOn(s, 'handling'), false);
  assert.equal(featureOn(s, 'whatsapp', other), true);
  assert.equal(featureOn(s, 'whatsapp'), true);
  assert.equal(featureOn(s, 'bankPayouts', shop), false);
  const flags = featureFlags(s, shop);
  assert.equal(flags.handling, true);
  assert.equal(flags.tryAtDoor, false);
});

test('saved settings merge over the defaults and bad values fall back', () => {
  const s = mergeFeatureSettings({ switches: { handling: { mode: 'sideways' } }, numbers: { maxAddresses: 5, tryFee5: -1, unknown: 3 } });
  assert.equal(s.switches.handling.mode, 'off');
  assert.equal(s.numbers.maxAddresses, 5);
  assert.equal(s.numbers.tryFee5, DEFAULT_FEATURE_SETTINGS.numbers.tryFee5);
  assert.ok(!('unknown' in s.numbers));
  assert.deepEqual(mergeFeatureSettings(null), DEFAULT_FEATURE_SETTINGS);
});

test('handling options that clash', () => {
  assert.deepEqual(handlingClash(['no_open', 'try_on']), ['no_open', 'try_on']);
  assert.equal(handlingClash(['no_open', 'fragile', 'no_try']), null);
  assert.deepEqual(handlingBlocked(['no_open']).sort(), ['inspect', 'try_on']);
  assert.deepEqual(handlingBlocked(['try_on']).sort(), ['no_open', 'no_try']);
  assert.equal(handlingSchema.safeParse(['fragile', 'fragile']).success, false);
  assert.equal(handlingSchema.safeParse(['fragile', 'food']).success, true);
});
