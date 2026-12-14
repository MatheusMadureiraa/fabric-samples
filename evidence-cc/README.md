# Evidências com raízes Merkle - colocar na wiki depois

O modo Merkle mantém os eventos e suas provas em um arquivo JSON fora da blockchain e grava uma raiz por lote no ledger. Cada evento é serializado em JSON e recebe `SHA-256(0x00 || evento)`; nós internos usam `SHA-256(0x01 || hash_esquerdo || hash_direito)`. Quando um nível tem quantidade ímpar de hashes, o último é combinado consigo mesmo.

## Criar um lote e ancorar a raiz

Prepare um arquivo `events.json` contendo um array de eventos e defina os limites da janela como timestamps:

```bash
node merkle.js build lote-001 events.json lote-001.json \
  2026-11-18T19:00:00Z 2026-11-18T19:00:05Z
```

O arquivo `lote-001.json` guarda os eventos, as provas, a raiz e a janela. Envie a raiz ao chaincode uma vez:

```bash
peer chaincode invoke ... -c "$(jq -nc \
  --arg id lote-001 --arg root '<raiz retornada pelo build>' --argjson count 100 \
  --arg start 2026-11-18T19:00:00Z --arg end 2026-11-18T19:00:05Z \
  '{function:"registerBatchRoot",Args:[$id,$root,($count|tostring),({start:$start,end:$end}|tojson)]}')"
```

Para recuperar a raiz ancorada, use a consulta `getBatchRoot` com o `batchId`. Verifique o evento de índice zero usando a raiz devolvida pelo ledger (não use a raiz local como fonte de confiança):

```bash
node merkle.js verify lote-001.json 0 '<raiz consultada do ledger>'
```

O resultado `valid: true` confirma que o evento e a prova levam à raiz consultada. Eventos alterados, provas incorretas ou uma raiz diferente retornam `valid: false`.

Para medir verificações localmente contra uma raiz recuperada do ledger:

```bash
node merkle.js benchmark lote-001.json '<raiz consultada do ledger>' 1000
```

## Benchmark

Em `fabric-samples/test-network`, com a rede e o chaincode `evidence` implantados e o ambiente Org1 exportado:

```bash
./bench.sh full 100
./bench.sh hash 100
BATCH_SIZE=100 ./bench.sh merkle 1000
./bench.sh verify-merkle 1000 merkle-batches/batch-RUN-N.json '<raiz consultada do ledger>'
```

No modo Merkle, o argumento é o número de eventos e `BATCH_SIZE` (padrão 100) controla quantos eventos cada transação ancora. Os arquivos de eventos/provas ficam em `test-network/merkle-batches` por padrão; `MERKLE_STORE` pode apontar para outro diretório. A latência medida é da transação do peer CLI, não apenas do commit do Fabric.

O benchmark MERKLE informa throughput por evento e por transação, bytes das provas/arquivos off-chain e o tamanho serializado dos registros consultados no ledger. O benchmark de prova informa média, p95 e verificações por segundo. FULL e HASH podem ser comparados com os modos existentes `full` e `hash`; a Merkle tree reduz o número de transações, não a latência individual de uma transação. Cada evento espera o fechamento do seu lote.
