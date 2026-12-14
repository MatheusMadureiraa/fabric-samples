'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildBatch, verifyProof } = require('./merkle');

test('builds verifiable proofs for odd and even batch sizes', () => {
  for (const events of [
    [{ id: 'one' }],
    [{ id: 'one' }, { id: 'two' }, { id: 'three' }],
    [{ id: 'one' }, { id: 'two' }, { id: 'three' }, { id: 'four' }],
  ]) {
    const batch = buildBatch('batch-1', events, '2026-01-01T00:00:00Z', '2026-01-01T00:00:05Z');
    assert.equal(batch.count, events.length);
    batch.items.forEach((item) => assert.equal(verifyProof(item.event, item.proof, batch.root), true));
  }
});

test('proves an event in a 1000-event batch with 10 sibling hashes', () => {
  const events = Array.from({ length: 1000 }, (_, index) => ({ id: index }));
  const batch = buildBatch('batch-1000', events, '2026-01-01T00:00:00Z', '2026-01-01T00:00:05Z');
  const item = batch.items[436];
  assert.equal(item.proof.length, 10);
  assert.equal(verifyProof(item.event, item.proof, batch.root), true);
});

test('rejects altered events and empty batches', () => {
  const batch = buildBatch(
    'batch-2',
    [{ value: 42 }],
    '2026-01-01T00:00:00Z',
    '2026-01-01T00:00:05Z',
  );
  assert.equal(verifyProof({ value: 43 }, batch.items[0].proof, batch.root), false);
  assert.throws(
    () => buildBatch('empty', [], '2026-01-01T00:00:00Z', '2026-01-01T00:00:05Z'),
    /pelo menos um evento/,
  );
});
