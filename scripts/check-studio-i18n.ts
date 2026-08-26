import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve('apps/web/studio/i18n');
const load = async (name: string): Promise<Record<string, unknown>> =>
  JSON.parse(await readFile(resolve(root, `${name}.json`), 'utf8')) as Record<
    string,
    unknown
  >;

const [en, zh] = await Promise.all([load('en'), load('zh-Hans')]);
const enKeys = Object.keys(en).sort();
const zhKeys = Object.keys(zh).sort();

assert.deepEqual(zhKeys, enKeys, 'Studio locale key sets differ');
for (const key of enKeys) {
  assert.equal(typeof en[key], 'string', `en:${key} must be a string`);
  assert.equal(typeof zh[key], 'string', `zh-Hans:${key} must be a string`);
  assert.ok(String(en[key]).trim().length > 0, `en:${key} is empty`);
  assert.ok(String(zh[key]).trim().length > 0, `zh-Hans:${key} is empty`);
}

console.log(
  JSON.stringify({
    outcome: 'studio_i18n_parity_passed',
    locales: ['en', 'zh-Hans'],
    keys: enKeys.length,
  }),
);

