DO $$
DECLARE tenant uuid;first_transfer uuid;second_transfer uuid;
BEGIN
IF current_database()<>'erm_desktop_test' THEN RAISE EXCEPTION 'Disposable desktop database required'; END IF;
SELECT "TenantId" INTO tenant FROM users WHERE "Email"='manager@demo.local';
SELECT "Id" INTO first_transfer FROM stock_transfers WHERE "TenantId"=tenant AND "FromLocationId"='77777777-7777-4777-8777-777777777777';
SELECT "Id" INTO second_transfer FROM stock_transfers WHERE "TenantId"=tenant AND "FromLocationId"='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
IF first_transfer IS NULL OR second_transfer IS NULL
 OR(SELECT count(*) FROM stock_transfers WHERE "TenantId"=tenant)<>2
 OR(SELECT "Status" FROM stock_transfers WHERE "Id"=first_transfer) IS DISTINCT FROM 'received'
 OR(SELECT "Status" FROM stock_transfers WHERE "Id"=second_transfer) IS DISTINCT FROM 'cancelled'
 OR(SELECT sum("Quantity") FROM product_stock WHERE "TenantId"=tenant AND "LocationId" IN('77777777-7777-4777-8777-777777777777','dddddddd-dddd-4ddd-8ddd-dddddddddddd')) IS DISTINCT FROM 5
 OR(SELECT sum("Quantity") FROM product_stock WHERE "LocationId"='77777777-7777-4777-8777-777777777777') IS DISTINCT FROM 0
 OR(SELECT count(*) FROM inventory_ledger_entries WHERE "TenantId"=tenant AND "LocationId" IN('77777777-7777-4777-8777-777777777777','dddddddd-dddd-4ddd-8ddd-dddddddddddd'))<>8
 OR(SELECT sum("ValueDelta") FROM inventory_ledger_entries WHERE "TenantId"=tenant AND "LocationId" IN('77777777-7777-4777-8777-777777777777','dddddddd-dddd-4ddd-8ddd-dddddddddddd')) IS DISTINCT FROM 37.5000
 OR(SELECT count(*) FROM business_documents WHERE "TenantId"=tenant AND "SourceSystem" LIKE 'transfer.%')<>4
 OR(SELECT count(*) FROM document_postings p JOIN business_documents d ON d."Id"=p."DocumentId" AND d."TenantId"=p."TenantId" WHERE d."TenantId"=tenant AND d."SourceSystem" LIKE 'transfer.%')<>4
 OR(SELECT count(*) FROM outbox_events o JOIN document_postings p ON p."Id"=o."PostingId" AND p."TenantId"=o."TenantId" JOIN business_documents d ON d."Id"=p."DocumentId" AND d."TenantId"=p."TenantId" WHERE d."TenantId"=tenant AND d."SourceSystem" LIKE 'transfer.%' AND o."DeliveryScope"='live' AND o."Status"='pending' AND o."Attempts"=0)<>4
 OR NOT EXISTS(SELECT 1 FROM inventory_ledger_entries e JOIN business_documents d ON d."Id"=e."DocumentId" AND d."TenantId"=e."TenantId" WHERE d."SourceId"=first_transfer::text AND d."SourceSystem"='transfer.receive.v1' AND e."QuantityDelta"=3 AND e."UnitCost"=12.5 AND e."ValueDelta"=37.5)
 OR NOT EXISTS(SELECT 1 FROM inventory_ledger_entries e JOIN business_documents d ON d."Id"=e."DocumentId" AND d."TenantId"=e."TenantId" WHERE d."SourceId"=first_transfer::text AND d."SourceSystem"='transfer.receive.v1' AND e."QuantityDelta"=2 AND e."UnitCost" IS NULL AND e."ValueDelta" IS NULL)
 OR EXISTS(SELECT 1 FROM product_stock s LEFT JOIN inventory_balance_projections b ON b."TenantId"=s."TenantId" AND b."BatchId"=s."Id" WHERE s."TenantId"=tenant AND s."SourceType" IN('receipt','transfer') AND (b."Id" IS NULL OR b."Quantity" IS DISTINCT FROM s."Quantity"))
 OR NOT EXISTS(SELECT 1 FROM inventory_ledger_entries e JOIN inventory_ledger_entries old ON old."Id"=e."ReversesEntryId" AND old."TenantId"=e."TenantId" JOIN business_documents d ON d."Id"=e."DocumentId" AND d."TenantId"=e."TenantId" WHERE d."SourceId"=second_transfer::text AND d."SourceSystem"='transfer.cancel.v1' AND e."QuantityDelta"=-old."QuantityDelta" AND e."ValueDelta"=-old."ValueDelta")
 OR NOT EXISTS(SELECT 1 FROM business_documents WHERE "TenantId"=tenant AND "SourceId"=second_transfer::text AND "SourceSystem"='transfer.dispatch.v1' AND "Status"='reversed')
 OR(SELECT count(*) FROM product_stock WHERE "Id" IN('88888888-8888-4888-8888-888888888888','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee') AND "Quantity"=0 AND "Status"='temp_violation')<>2
THEN RAISE EXCEPTION 'Transfer exactly-once, conservation, reversal, cost and outbox proof failed'; END IF;
END $$;
