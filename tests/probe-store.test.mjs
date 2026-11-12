import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createProbeStore } from '../src/probe-store.mjs';

test('synthetic write, retry, conflict, stale rejection and separate-process readback', () => {
  const dir = mkdtempSync(join(tmpdir(), 'amazon-p0-'));
  try {
    const store = createProbeStore(dir);
    assert.equal(store.read().quantity, 1);
    const request = { operationId: 'trial-1', quantity: 2, expectedRevision: 0 };
    const result = store.update(request);
    assert.deepEqual(store.update(request), result);
    assert.throws(() => store.update({ ...request, quantity: 3 }), /conflict/);
    assert.throws(() => store.update({ ...request, operationId: 'trial-2' }), /Stale/);
    const program = `import {createProbeStore} from ${JSON.stringify(new URL('../src/probe-store.mjs', import.meta.url).href)}; console.log(JSON.stringify(createProbeStore(process.argv[1]).read()))`;
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', program, dir], { encoding: 'utf8' });
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout), { sku: 'P0-SYNTHETIC', quantity: 2, revision: 1 });
    const special = { operationId: '__proto__', quantity: 3, expectedRevision: 1 };
    const specialResult = store.update(special);
    assert.deepEqual(createProbeStore(dir).update(special), specialResult);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
