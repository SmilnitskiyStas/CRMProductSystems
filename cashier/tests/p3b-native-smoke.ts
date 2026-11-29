import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { openDatabase, SqliteKv, SqlitePromotionsPersistence, SqliteOutboxRepo, SqliteCatalogPersistence } from '../electron/sqlite';
import { OutboxService, type OutboxRow } from '../electron/outbox';

// Run under Electron's Node mode, against an isolated synthetic database; never loads userData or opens windows.
const mode = process.argv[2];
const root = resolve(process.argv[3]);
const token = 'lo1.synthetic-original';
const receipt: OutboxRow = {
  clientTransactionId: 'synthetic-p3b-receipt', payload: { shiftId: 'synthetic-shift',
    items: [{ barcode: 'synthetic', quantity: 1, priceSnapshot: 'lc1.pb1.synthetic' }],
    paymentType: 'Cash', paymentAmount: 100, clientTransactionId: 'synthetic-p3b-receipt',
    expectedTotal: 75, loyaltyMembershipId: 'synthetic-member', loyaltySnapshot: token,
    promotionSnapshot: 'pr1.synthetic', expectedPriceSegments: [{ line: 0, quantity: 1, unitPrice: 75, ruleId: null, versionId: null }] },
  status: 'sending', attempts: 0, lastError: null, createdAt: 1000, nextAttemptAt: 0, localReceiptNo: 'L-synthetic',
  serverReceiptNo: null, receipt: { transactionId: '', receiptNumber: 'L-synthetic', subtotal: 75,
    paymentType: 'Cash', paymentAmount: 100, change: 25, fiscalStatus: 'offline', fiscalNumber: null,
    createdAt: '2026-10-29T10:00:00Z', items: [], local: true },
};

async function main() {
  if (mode === 'write') {
    const db = openDatabase(root); const kv = new SqliteKv(db);
    new SqlitePromotionsPersistence(kv).save({ rules: [], etag: 'original', fetchedAt: null,
      promotionSnapshot: 'pr1.synthetic', promotionSnapshotExpiresAt: '2026-11-10T00:00:00Z' });
    new SqliteOutboxRepo(db).insert(receipt);
    const catalog = new SqliteCatalogPersistence(db, kv);
    catalog.applyDelta([{ id:'synthetic', name:'Original', barcodes:['synthetic'],price:75,vatRate:20,unit:'kg',priceSnapshot:'pb1.synthetic',priceSnapshotExpiresAt:'2026-11-10T00:00:00Z' }],[],null,null,
      {contract:'scoped-base.v1',tenantId:'t',storeId:'s',registerId:'r',generation:'a'.repeat(64),mode:'planned',at:'2026-10-29T10:00:00Z',nextBoundary:null,expiresAt:'2026-11-10T00:00:00Z',binding:JSON.stringify(['https://test.invalid','s','r'])});
    db.exec('BEGIN IMMEDIATE');
    db.exec('UPDATE catalog_items SET price=999');
    kv.set('catalog.scopedContext','{}');
    kv.set('promotions.snapshot.v1', '{"rules":[],"promotionSnapshot":"corrupt-uncommitted"}');
    new SqliteOutboxRepo(db).update(receipt.clientTransactionId, { payload: { ...receipt.payload, loyaltySnapshot: 'corrupt-uncommitted' } });
    process.exit(17); // Deliberately no COMMIT and no db.close().
  }
  assert.equal(mode, 'parent');
  mkdirSync(root, { recursive: true });
  const file = join(root, `p3b-${randomUUID()}.sqlite`);
  const child = spawnSync(process.execPath, [__filename, 'write', file], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', windowsHide: true,
  });
  assert.equal(child.status, 17, child.stderr);
  const db = openDatabase(file); const kv = new SqliteKv(db); const repo = new SqliteOutboxRepo(db);
  assert.equal(new SqlitePromotionsPersistence(kv).load()?.promotionSnapshot, 'pr1.synthetic');
  assert.equal(JSON.stringify(repo.get(receipt.clientTransactionId)!.payload), JSON.stringify(receipt.payload));
  let sent = '';
  const outbox = new OutboxService(repo, { now: () => 2000, mergeServerSale: r => r.receipt,
    send: async rows => { sent = JSON.stringify(rows[0]); return { kind: 'network' }; } });
  outbox.recoverStuck(); assert.equal(repo.get(receipt.clientTransactionId)!.status, 'pending');
  await outbox.syncNow(true);
  assert.equal(sent, JSON.stringify(receipt.payload));
  assert.equal(repo.get(receipt.clientTransactionId)!.payload.loyaltySnapshot, token);
  const catalog = new SqliteCatalogPersistence(db,kv); const saved=catalog.load();
  assert.equal(saved.items[0].price,75); assert.equal(saved.items[0].priceSnapshot,'pb1.synthetic');
  assert.equal(saved.scoped!.generation,'a'.repeat(64));
  db.exec("CREATE TRIGGER reject_catalog_metadata BEFORE INSERT ON kv WHEN NEW.key='catalog.scopedContext' BEGIN SELECT RAISE(ABORT,'synthetic metadata write failure'); END");
  assert.throws(()=>catalog.applyDelta([{...saved.items[0],price:999}],[],null,null,{...saved.scoped!,generation:'b'.repeat(64)}));
  assert.equal(catalog.load().items[0].price,75); assert.equal(catalog.load().scoped!.generation,'a'.repeat(64));
  const sqlite = db.prepare('SELECT sqlite_version() AS version').get(); db.close();
  const report = { passed: true, electron: process.versions.electron, nativeAbi: process.versions.modules, sqlite,
    database: file, abruptProcessExit: true, uncommittedChangesRolledBack: true, committedProofsRetained: true,
    stuckSendingRecovered: true, originalPayloadRetried: true, scopedCatalogMetadataRetained:true, catalogAndMetadataAtomicRollback:true, userApplicationInstalledOrOpened: false };
  writeFileSync(join(root, 'report.json'), JSON.stringify(report, null, 2));
  process.stdout.write(JSON.stringify(report));
}
void main().catch(e => { process.stderr.write(String(e)); process.exit(1); });
