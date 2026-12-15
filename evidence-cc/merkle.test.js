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


test('regression: odd batch is not equivalent to batch with last event duplicated (CVE-2012-2459 class)', () => {
  const w = ['2026-01-01T00:00:00Z', '2026-01-01T00:00:05Z'];
  for (const n of [3, 5, 7]) {
    const events = Array.from({ length: n }, (_, i) => ({ id: i }));
    const dup = [...events, events[n - 1]];
    const a = buildBatch('odd', events, ...w);
    const b = buildBatch('dup', dup, ...w);
    assert.notEqual(a.root, b.root);
    const ghost = b.items[n];
    assert.equal(verifyProof(ghost.event, ghost.proof, a.root), false);
  }
});
