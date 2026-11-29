DO $$ DECLARE tenant uuid; logical uuid; first_id uuid; BEGIN
SELECT "TenantId" INTO tenant FROM users WHERE "Email"='manager@demo.local';
SELECT "ListKey","Id" INTO logical,first_id FROM price_lists WHERE "TenantId"=tenant AND "Name"='W5-J planned prices' AND "Version"=1;
IF logical IS NULL OR (SELECT count(*) FROM price_lists WHERE "TenantId"=tenant)<>2
 OR (SELECT count(*) FROM price_list_items WHERE "TenantId"=tenant)<>2
 OR (SELECT "Price" FROM price_list_items WHERE "PriceListId"=first_id) IS DISTINCT FROM 19.95
 OR (SELECT l."Price" FROM price_list_items l JOIN price_lists p ON p."TenantId"=l."TenantId" AND p."Id"=l."PriceListId" WHERE p."TenantId"=tenant AND p."Version"=2) IS DISTINCT FROM 18.75
 OR (SELECT count(*) FROM price_lists WHERE "TenantId"=tenant AND "ListKey"=logical)<>2
 OR (SELECT count(*) FROM business_documents WHERE "TenantId"=tenant AND "SourceSystem"='pricing.plan.v1' AND "Status"='approved')<>2
 OR (SELECT count(*) FROM document_approvals a JOIN business_documents d ON d."TenantId"=a."TenantId" AND d."Id"=a."DocumentId" WHERE d."TenantId"=tenant AND d."SourceSystem"='pricing.plan.v1')<>2
 OR (SELECT count(*) FROM document_postings p JOIN business_documents d ON d."TenantId"=p."TenantId" AND d."Id"=p."DocumentId" WHERE d."TenantId"=tenant AND d."SourceSystem"='pricing.plan.v1')<>0
 OR (SELECT count(*) FROM inventory_ledger_entries WHERE "TenantId"=tenant AND "ItemId"='88888888-8888-4888-8888-888888888888')<>0
 OR (SELECT "PriceRetail" FROM items WHERE "Id"='88888888-8888-4888-8888-888888888888') IS DISTINCT FROM 32.50
 OR (SELECT count(*) FROM product_stock WHERE "TenantId"=tenant AND "ProductId"='88888888-8888-4888-8888-888888888888')<>0
 OR (SELECT count(*) FROM price_resolution_snapshots WHERE "TenantId"=tenant AND ("Payload"->>'plannedPrice')::numeric=19.95 AND ("Payload"->>'legacyBasePrice')::numeric=32.50)<>1
 OR EXISTS(SELECT 1 FROM outbox_events e WHERE e."TenantId"=tenant AND (e."AggregateId" IN (SELECT "Id" FROM price_lists WHERE "TenantId"=tenant) OR e."AggregateId" IN (SELECT "Id" FROM price_resolution_snapshots WHERE "TenantId"=tenant)))
THEN RAISE EXCEPTION 'Planned price revisions/snapshot changed checkout or lost immutable evidence'; END IF;
END $$;
