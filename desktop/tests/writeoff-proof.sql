DO $$
DECLARE tenant uuid;approved uuid;rejected uuid;
BEGIN
IF current_database()<>'erm_desktop_test' THEN RAISE EXCEPTION 'Disposable desktop database required'; END IF;
SELECT "TenantId" INTO tenant FROM users WHERE "Email"='manager@demo.local';
SELECT "Id" INTO approved FROM write_offs WHERE "TenantId"=tenant AND "LocationId"='77777777-7777-4777-8777-777777777777' AND "Status"='reversed';
SELECT "Id" INTO rejected FROM write_offs WHERE "TenantId"=tenant AND "LocationId"='77777777-7777-4777-8777-777777777777' AND "Status"='rejected';
IF approved IS NULL OR rejected IS NULL
 OR(SELECT count(*) FROM write_offs WHERE "TenantId"=tenant AND "LocationId"='77777777-7777-4777-8777-777777777777')<>2
 OR(SELECT count(*) FROM write_off_items WHERE "WriteOffId" IN(approved,rejected))<>2
 OR(SELECT "Quantity" FROM write_off_items WHERE "WriteOffId"=approved) IS DISTINCT FROM 4.25
 OR EXISTS(SELECT 1 FROM write_off_items WHERE "WriteOffId" IN(approved,rejected) AND("ProductStockId" IS NOT NULL OR "UnitPrice" IS NOT NULL OR "LossAmount" IS NOT NULL OR "UnitPricePurchase" IS NOT NULL OR "LossAmountPurchase" IS NOT NULL))
 OR(SELECT sum("Quantity") FROM product_stock WHERE "LocationId"='77777777-7777-4777-8777-777777777777') IS DISTINCT FROM 5
 OR(SELECT sum("ValueDelta") FROM inventory_ledger_entries WHERE "TenantId"=tenant AND "LocationId"='77777777-7777-4777-8777-777777777777') IS DISTINCT FROM 37.5000
 OR(SELECT count(*) FROM inventory_ledger_entries WHERE "TenantId"=tenant AND "LocationId"='77777777-7777-4777-8777-777777777777')<>6
 OR(SELECT count(*) FROM business_documents WHERE "TenantId"=tenant AND "SourceSystem" LIKE 'write_off.%')<>3
 OR(SELECT count(*) FROM document_postings p JOIN business_documents d ON d."Id"=p."DocumentId" AND d."TenantId"=p."TenantId" WHERE d."TenantId"=tenant AND d."SourceSystem" LIKE 'write_off.%')<>2
 OR(SELECT count(*) FROM outbox_events o JOIN document_postings p ON p."Id"=o."PostingId" AND p."TenantId"=o."TenantId" JOIN business_documents d ON d."Id"=p."DocumentId" AND d."TenantId"=p."TenantId" WHERE d."TenantId"=tenant AND d."SourceSystem" LIKE 'write_off.%' AND o."DeliveryScope"='live' AND o."Status"='pending' AND o."Attempts"=0)<>2
 OR NOT EXISTS(SELECT 1 FROM business_documents WHERE "TenantId"=tenant AND "SourceId"=approved::text AND "SourceSystem"='write_off.approve.v1' AND "Status"='reversed')
 OR NOT EXISTS(SELECT 1 FROM business_documents d JOIN document_approvals a ON a."DocumentId"=d."Id" AND a."TenantId"=d."TenantId" WHERE d."TenantId"=tenant AND d."SourceId"=rejected::text AND d."SourceSystem"='write_off.reject.v1' AND d."Status"='cancelled' AND a."Decision"='rejected' AND length(a."Reason")>=15)
 OR EXISTS(SELECT 1 FROM document_postings p JOIN business_documents d ON d."Id"=p."DocumentId" AND d."TenantId"=p."TenantId" WHERE d."SourceId"=rejected::text AND d."TenantId"=tenant)
 OR NOT EXISTS(SELECT 1 FROM inventory_ledger_entries e JOIN business_documents d ON d."Id"=e."DocumentId" AND d."TenantId"=e."TenantId" WHERE d."SourceId"=approved::text AND d."SourceSystem"='write_off.approve.v1' AND e."QuantityDelta"=-3 AND e."UnitCost"=12.5 AND e."ValueDelta"=-37.5)
 OR NOT EXISTS(SELECT 1 FROM inventory_ledger_entries e JOIN business_documents d ON d."Id"=e."DocumentId" AND d."TenantId"=e."TenantId" WHERE d."SourceId"=approved::text AND d."SourceSystem"='write_off.approve.v1' AND e."QuantityDelta"=-1.25 AND e."UnitCost" IS NULL AND e."ValueDelta" IS NULL)
 OR(SELECT count(*) FROM inventory_ledger_entries e JOIN inventory_ledger_entries old ON old."Id"=e."ReversesEntryId" AND old."TenantId"=e."TenantId" JOIN business_documents d ON d."Id"=e."DocumentId" AND d."TenantId"=e."TenantId" WHERE d."SourceId"=approved::text AND d."SourceSystem"='write_off.reverse.v1' AND e."QuantityDelta"=-old."QuantityDelta" AND e."UnitCost" IS NOT DISTINCT FROM old."UnitCost" AND e."ValueDelta" IS NOT DISTINCT FROM -old."ValueDelta")<>2
 OR EXISTS(SELECT 1 FROM product_stock s LEFT JOIN inventory_balance_projections b ON b."TenantId"=s."TenantId" AND b."BatchId"=s."Id" WHERE s."LocationId"='77777777-7777-4777-8777-777777777777' AND s."SourceType"='receipt' AND(b."Id" IS NULL OR b."Quantity" IS DISTINCT FROM s."Quantity"))
 OR(SELECT "Status" FROM product_stock WHERE "Id"='88888888-8888-4888-8888-888888888888') IS DISTINCT FROM 'temp_violation'
THEN RAISE EXCEPTION 'Write-off source idempotency, FEFO, reversal, rejection, exact costs and outbox proof failed'; END IF;
END $$;
