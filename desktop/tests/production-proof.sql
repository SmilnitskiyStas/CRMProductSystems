DO $$
DECLARE tenant uuid;done uuid;cancelled uuid;doc uuid;posting uuid;
BEGIN
IF current_database()<>'erm_desktop_test' THEN RAISE EXCEPTION 'Disposable desktop database required'; END IF;
SELECT "TenantId" INTO tenant FROM users WHERE "Email"='manager@demo.local';
SELECT "Id" INTO done FROM production_orders WHERE "TenantId"=tenant AND "LocationId"='77777777-7777-4777-8777-777777777777' AND "Status"='Done';
SELECT "Id" INTO cancelled FROM production_orders WHERE "TenantId"=tenant AND "LocationId"='77777777-7777-4777-8777-777777777777' AND "Status"='Cancelled';
SELECT "Id" INTO doc FROM business_documents WHERE "TenantId"=tenant AND "SourceSystem"='production.complete.v1' AND "SourceId"=done::text;
SELECT "Id" INTO posting FROM document_postings WHERE "TenantId"=tenant AND "DocumentId"=doc;
IF done IS NULL OR cancelled IS NULL OR doc IS NULL OR posting IS NULL
 OR(SELECT count(*) FROM production_orders WHERE "TenantId"=tenant AND "LocationId"='77777777-7777-4777-8777-777777777777')<>2
 OR(SELECT count(*) FROM product_stock WHERE "TenantId"=tenant AND "SourceType"='production' AND "SourceId"=done AND "Quantity"=2 AND "ProductId"='ffffffff-ffff-4fff-8fff-ffffffffffff' AND "ExpiryDate"=CURRENT_DATE+5)<>1
 OR(SELECT sum("Quantity") FROM product_stock WHERE "LocationId"='77777777-7777-4777-8777-777777777777' AND "ProductId"<>'ffffffff-ffff-4fff-8fff-ffffffffffff') IS DISTINCT FROM 0.5
 OR(SELECT count(*) FROM production_order_consumptions WHERE "ProductionOrderId"=done)<>2
 OR(SELECT sum("QtyConsumed") FROM production_order_consumptions WHERE "ProductionOrderId"=done) IS DISTINCT FROM 4.5
 OR(SELECT count(*) FROM inventory_ledger_entries WHERE "TenantId"=tenant AND "LocationId"='77777777-7777-4777-8777-777777777777')<>5
 OR(SELECT count(*) FROM inventory_ledger_entries WHERE "TenantId"=tenant AND "PostingId"=posting)<>3
 OR NOT EXISTS(SELECT 1 FROM inventory_ledger_entries WHERE "TenantId"=tenant AND "PostingId"=posting AND "QuantityDelta"=-3 AND "UnitCost"=12.5 AND "ValueDelta"=-37.5)
 OR NOT EXISTS(SELECT 1 FROM inventory_ledger_entries WHERE "TenantId"=tenant AND "PostingId"=posting AND "QuantityDelta"=-1.5 AND "UnitCost" IS NULL AND "ValueDelta" IS NULL)
 OR NOT EXISTS(SELECT 1 FROM inventory_ledger_entries WHERE "TenantId"=tenant AND "PostingId"=posting AND "QuantityDelta"=2 AND "ItemId"='ffffffff-ffff-4fff-8fff-ffffffffffff' AND "UnitCost" IS NULL AND "ValueDelta" IS NULL)
 OR(SELECT count(*) FROM business_documents WHERE "TenantId"=tenant AND "SourceSystem"='production.complete.v1')<>1
 OR(SELECT count(*) FROM document_postings WHERE "TenantId"=tenant AND "DocumentId"=doc)<>1
 OR(SELECT count(*) FROM outbox_events WHERE "TenantId"=tenant AND "PostingId"=posting AND "DeliveryScope"='live' AND "Status"='pending' AND "Attempts"=0)<>1
 OR(SELECT count(*) FROM business_documents WHERE "TenantId"=tenant AND "SourceSystem" LIKE 'production.desktop.%')<>2
 OR(SELECT count(*) FROM document_approvals a JOIN business_documents d ON d."TenantId"=a."TenantId" AND d."Id"=a."DocumentId" WHERE d."TenantId"=tenant AND d."SourceSystem" LIKE 'production.desktop.%' AND length(a."Reason")>=15)<>2
 OR EXISTS(SELECT 1 FROM document_postings p JOIN business_documents d ON d."TenantId"=p."TenantId" AND d."Id"=p."DocumentId" WHERE d."TenantId"=tenant AND d."SourceSystem" LIKE 'production.desktop.%')
 OR EXISTS(SELECT 1 FROM production_order_consumptions WHERE "ProductionOrderId"=cancelled)
 OR EXISTS(SELECT 1 FROM product_stock WHERE "SourceType"='production' AND "SourceId"=cancelled)
 OR EXISTS(SELECT 1 FROM product_stock s LEFT JOIN inventory_balance_projections b ON b."TenantId"=s."TenantId" AND b."BatchId"=s."Id" WHERE s."LocationId"='77777777-7777-4777-8777-777777777777' AND s."SourceType" IN('receipt','production') AND(b."Id" IS NULL OR b."Quantity" IS DISTINCT FROM s."Quantity"))
 OR(SELECT "Status" FROM product_stock WHERE "Id"='88888888-8888-4888-8888-888888888888') IS DISTINCT FROM 'temp_violation'
THEN RAISE EXCEPTION 'Production source audit, FEFO, exact cost provenance, output, replay and outbox proof failed'; END IF;
END $$;
