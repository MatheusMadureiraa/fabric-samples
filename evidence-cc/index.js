'use strict';
// Chaincode mínimo para registro de evidência de produção (IC - DPP + Hyperledger Fabric)
// Duas estratégias: FULL (payload on-chain) e HASH (só digest on-chain, dado fica off-chain)
const { Contract } = require('fabric-contract-api');
const crypto = require('crypto');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

class EvidenceContract extends Contract {

  // Estratégia A: payload completo on-chain; o hash é calculado pelo chaincode
  async registerEvidenceFull(ctx, id, productDid, payloadJson) {
    await this._assertNew(ctx, id);
    JSON.parse(payloadJson); // valida JSON
    const rec = {
      docType: 'evidence', id, productDid, mode: 'FULL',
      hash: sha256(payloadJson), payload: payloadJson,
      registeredBy: ctx.clientIdentity.getMSPID(),
      ts: this._ts(ctx),
    };
    await ctx.stub.putState(id, Buffer.from(JSON.stringify(rec)));
    return rec.hash;
  }

  // Estratégia B: só hash + metadados on-chain (payload guardado fora da blockchain)
  async registerEvidenceHash(ctx, id, productDid, hash, metadataJson) {
    await this._assertNew(ctx, id);
    const rec = {
      docType: 'evidence', id, productDid, mode: 'HASH',
      hash, metadata: JSON.parse(metadataJson || '{}'),
      registeredBy: ctx.clientIdentity.getMSPID(),
      ts: this._ts(ctx),
    };
    await ctx.stub.putState(id, Buffer.from(JSON.stringify(rec)));
    return hash;
  }

  async registerBatchRoot(ctx, batchId, root, count, windowJson) {
    const key = `batch:${batchId}`;
    await this._assertNew(ctx, key);

    if (!/^[a-f0-9]{64}$/.test(root)) {
      throw new Error('A raiz do lote deve ser um hash SHA-256 hexadecimal');
    }

    const eventCount = Number(count);
    if (!Number.isSafeInteger(eventCount) || eventCount <= 0) {
      throw new Error('A quantidade de eventos deve ser um inteiro positivo');
    }

    const window = JSON.parse(windowJson);
    if (!window || typeof window.start !== 'string' || typeof window.end !== 'string'
      || !Number.isFinite(Date.parse(window.start)) || !Number.isFinite(Date.parse(window.end))
      || Date.parse(window.start) > Date.parse(window.end)) {
      throw new Error('A janela deve conter timestamps válidos start e end em ordem');
    }

    const rec = {
      docType: 'batchRoot', batchId, root, count: eventCount, window,
      registeredBy: ctx.clientIdentity.getMSPID(),
      ts: this._ts(ctx),
    };
    await ctx.stub.putState(key, Buffer.from(JSON.stringify(rec)));
    return root;
  }

  async getBatchRoot(ctx, batchId) {
    const data = await ctx.stub.getState(`batch:${batchId}`);
    if (!data || data.length === 0) throw new Error(`Lote ${batchId} não existe`);
    return JSON.parse(data.toString());
  }

  // Verificação: compara o hash recalculado/fornecido com o registrado
  async verifyEvidence(ctx, id, hashToCheck) {
    const rec = await this.getEvidence(ctx, id);
    return JSON.stringify({ id, valid: rec.hash === hashToCheck, mode: rec.mode, ts: rec.ts });
  }

  async getEvidence(ctx, id) {
    const data = await ctx.stub.getState(id);
    if (!data || data.length === 0) throw new Error(`Evidência ${id} não existe`);
    return JSON.parse(data.toString());
  }

  async queryByProduct(ctx, productDid) {
    const q = { selector: { docType: 'evidence', productDid }, use_index: ['_design/idxProduct', 'idxProduct'] };
    const it = await ctx.stub.getQueryResult(JSON.stringify(q));
    const out = [];
    for (let r = await it.next(); !r.done; r = await it.next()) {
      out.push(JSON.parse(r.value.value.toString()));
    }
    return JSON.stringify(out);
  }

  async _assertNew(ctx, id) {
    const d = await ctx.stub.getState(id);
    if (d && d.length > 0) throw new Error(`Evidência ${id} já existe`);
  }

  // timestamp determinístico da transação (não usar Date.now() em chaincode)
  _ts(ctx) {
    const t = ctx.stub.getTxTimestamp();
    return new Date(t.seconds.low * 1000).toISOString();
  }
}

module.exports.EvidenceContract = EvidenceContract;
module.exports.contracts = [EvidenceContract];

/* --- Também criar:

package.json:
{
  "name": "evidence", "version": "1.0.0", "main": "index.js",
  "engines": { "node": ">=18" },
  "scripts": { "start": "fabric-chaincode-node start" },
  "dependencies": { "fabric-contract-api": "^2.5.0", "fabric-shim": "^2.5.0" }
}

META-INF/statedb/couchdb/indexes/idxProduct.json:
{ "index": { "fields": ["docType", "productDid"] }, "ddoc": "idxProduct", "name": "idxProduct", "type": "json" }
*/