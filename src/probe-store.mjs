// Synthetic P0 storage only. This is not the planned PostgreSQL business service.
import { mkdirSync, readFileSync, writeFileSync, renameSync, openSync, closeSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

export function createProbeStore(directory) {
  mkdirSync(directory, { recursive: true });
  const filename = join(directory, 'synthetic-product.json');
  const read = () => {
    try { return JSON.parse(readFileSync(filename, 'utf8')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return { sku: 'P0-SYNTHETIC', quantity: 1, revision: 0, receipts: {} };
    }
  };
  return {
    read() {
      const { receipts, ...product } = read();
      return product;
    },
    update({ operationId, quantity, expectedRevision }) {
      if (!/^[a-zA-Z0-9_-]{1,80}$/.test(operationId)) throw new Error('Invalid operation ID');
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) throw new Error('Invalid quantity');
      if (!Number.isInteger(expectedRevision) || expectedRevision < 0) throw new Error('Invalid revision');
      const lock = openSync(join(directory, 'write.lock'), 'wx');
      try {
        const state = read();
        const request = JSON.stringify({ quantity, expectedRevision });
        const prior = Object.hasOwn(state.receipts, operationId) ? state.receipts[operationId] : undefined;
        if (prior) {
          if (prior.request !== request) throw new Error('Operation ID conflict');
          return prior.result;
        }
        if (state.revision !== expectedRevision) throw new Error('Stale revision');
        const result = { sku: state.sku, before: state.quantity, quantity, revision: state.revision + 1 };
        state.quantity = quantity;
        state.revision = result.revision;
        Object.defineProperty(state.receipts, operationId, {
          value: { request, result }, enumerable: true, configurable: true, writable: true,
        });
        writeFileSync(filename + '.tmp', JSON.stringify(state), { encoding: 'utf8', flush: true });
        renameSync(filename + '.tmp', filename);
        return result;
      } finally {
        closeSync(lock);
        unlinkSync(join(directory, 'write.lock'));
      }
    },
  };
}
