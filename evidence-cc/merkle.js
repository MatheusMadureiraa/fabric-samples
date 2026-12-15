'use strict';

const crypto = require('crypto');
const fs = require('fs');

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const hashLeaf = (event) => {
  const serialized = typeof event === 'string' ? event : JSON.stringify(event);
  return sha256(Buffer.concat([Buffer.from([0]), Buffer.from(serialized, 'utf8')]));
};
const hashPair = (left, right) => sha256(Buffer.concat([
  Buffer.from([1]),
  Buffer.from(left, 'hex'),
  Buffer.from(right, 'hex'),
]));

function buildBatch(batchId, events, start, end) {
  if (typeof batchId !== 'string' || batchId.length === 0) {
    throw new Error('O identificador do lote não pode ser vazio');
  }
  if (!Array.isArray(events) || events.length === 0) {
    throw new Error('O lote precisa conter pelo menos um evento');
  }
  if (typeof start !== 'string' || typeof end !== 'string'
    || !Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end))
    || Date.parse(start) > Date.parse(end)) {
    throw new Error('A janela deve conter timestamps válidos start e end em ordem');
  }

  const leaves = events.map(hashLeaf);
  const levels = [leaves];
  while (levels[levels.length - 1].length > 1) {
    const level = levels[levels.length - 1];
    const parents = [];
    for (let i = 0; i < level.length; i += 2) {
      // RFC 6962: nó ímpar sobe sem ser duplicado (evita root([a,b,c]) == root([a,b,c,c]))
      parents.push(i + 1 < level.length ? hashPair(level[i], level[i + 1]) : level[i]);
    }
    levels.push(parents);
  }

  const items = events.map((event, leafIndex) => {
    let index = leafIndex;
    const proof = [];
    for (let levelIndex = 0; levelIndex < levels.length - 1; levelIndex += 1) {
      const level = levels[levelIndex];
      const siblingIndex = index ^ 1;
      if (siblingIndex < level.length) {
        proof.push({
          side: siblingIndex < index ? 'left' : 'right',
          hash: level[siblingIndex],
        });
      } // sem irmão: o nó foi promovido, nenhum passo na prova
      index = Math.floor(index / 2);
    }
    return { event, proof };
  });

  return {
    batchId,
    root: levels[levels.length - 1][0],
    count: events.length,
    window: { start, end },
    items,
  };
}

function verifyProof(event, proof, root) {
  if (!Array.isArray(proof) || !/^[a-f0-9]{64}$/.test(root)) return false;
  let current = hashLeaf(event);
  for (const step of proof) {
    if (!step || !/^[a-f0-9]{64}$/.test(step.hash)) return false;
    if (step.side === 'left') current = hashPair(step.hash, current);
    else if (step.side === 'right') current = hashPair(current, step.hash);
    else return false;
  }
  return current === root;
}

function main(args) {
  const [command, ...values] = args;
  if (command === 'build' && values.length === 5) {
    const [batchId, eventsPath, outputPath, start, end] = values;
    const events = JSON.parse(fs.readFileSync(eventsPath, 'utf8'));
    const batch = buildBatch(batchId, events, start, end);
    fs.writeFileSync(outputPath, `${JSON.stringify(batch, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify({ batchId, root: batch.root, count: batch.count })}\n`);
    return;
  }

  if (command === 'verify' && values.length === 3) {
    const [batchPath, indexValue, anchoredRoot] = values;
    const batch = JSON.parse(fs.readFileSync(batchPath, 'utf8'));
    const index = Number(indexValue);
    if (!Number.isSafeInteger(index) || index < 0 || index >= batch.items.length) {
      throw new Error('Índice do evento fora do lote');
    }
    const { event, proof } = batch.items[index];
    const valid = verifyProof(event, proof, anchoredRoot);
    process.stdout.write(`${JSON.stringify({ batchId: batch.batchId, index, valid })}\n`);
    if (!valid) process.exitCode = 1;
    return;
  }

  if (command === 'benchmark' && values.length === 3) {
    const [batchPath, anchoredRoot, iterationsValue] = values;
    const batch = JSON.parse(fs.readFileSync(batchPath, 'utf8'));
    const iterations = Number(iterationsValue);
    if (!Number.isSafeInteger(iterations) || iterations <= 0 || batch.items.length === 0) {
      throw new Error('A quantidade de verificações e o lote devem ser válidos');
    }

    const durations = [];
    for (let i = 0; i < iterations; i += 1) {
      const { event, proof } = batch.items[i % batch.items.length];
      const start = process.hrtime.bigint();
      const valid = verifyProof(event, proof, anchoredRoot);
      durations.push(Number(process.hrtime.bigint() - start) / 1000);
      if (!valid) throw new Error(`Prova inválida no índice ${i % batch.items.length}`);
    }
    durations.sort((a, b) => a - b);
    const totalUs = durations.reduce((sum, duration) => sum + duration, 0);
    process.stdout.write(`${JSON.stringify({
      verifications: iterations,
      average_us: totalUs / iterations,
      p95_us: durations[Math.ceil(iterations * 0.95) - 1],
      verifications_per_second: iterations * 1000000 / totalUs,
    })}\n`);
    return;
  }

  throw new Error(
    'Uso: node merkle.js build <batchId> <events.json> <batch.json> <start> <end>\n'
      + '  ou: node merkle.js verify <batch.json> <índice> <raiz-anotada>\n'
      + '  ou: node merkle.js benchmark <batch.json> <raiz-anotada> <verificações>',
  );
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { buildBatch, hashLeaf, verifyProof };
