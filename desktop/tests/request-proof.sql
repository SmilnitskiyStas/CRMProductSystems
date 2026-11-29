DO $$
DECLARE t uuid; o uuid;
BEGIN
SELECT "TenantId" INTO t FROM users WHERE "Email"='manager@demo.local';
IF (SELECT count(*) FROM production_requests WHERE "TenantId"=t AND "StoreLocationId"='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')<>2
 OR (SELECT count(*) FROM production_requests WHERE "TenantId"=t AND "Status"='partial')<>1
 OR (SELECT count(*) FROM production_requests WHERE "TenantId"=t AND "Status"='cancelled')<>1
 OR (SELECT count(*) FROM production_orders WHERE "TenantId"=t AND "LocationId"='77777777-7777-4777-8777-777777777777')<>1
THEN RAISE EXCEPTION 'Exactly one partial request, one cancellation and one planned order required'; END IF;
SELECT "Id" INTO o FROM production_orders WHERE "TenantId"=t AND "LocationId"='77777777-7777-4777-8777-777777777777';
IF (SELECT "Status" FROM production_orders WHERE "Id"=o)<>'Planned'
 OR (SELECT "PlannedQty" FROM production_orders WHERE "Id"=o)<>1.5
 OR (SELECT count(*) FROM production_order_request_lines WHERE "TenantId"=t AND "ProductionOrderId"=o)<>1
 OR (SELECT sum("Qty") FROM production_order_request_lines WHERE "TenantId"=t AND "ProductionOrderId"=o)<>1.5
 OR (SELECT count(*) FROM business_documents WHERE "TenantId"=t AND "SourceSystem" LIKE 'requests.desktop.%.v1' AND "Status"='approved')<>6
 OR (SELECT count(*) FROM document_approvals WHERE "TenantId"=t AND "DocumentId" IN (SELECT "Id" FROM business_documents WHERE "TenantId"=t AND "SourceSystem" LIKE 'requests.desktop.%.v1'))<>6
 OR EXISTS(SELECT 1 FROM document_postings WHERE "TenantId"=t AND "DocumentId" IN (SELECT "Id" FROM business_documents WHERE "TenantId"=t AND "SourceSystem" LIKE 'requests.desktop.%.v1'))
 OR EXISTS(SELECT 1 FROM production_order_consumptions WHERE "ProductionOrderId"=o)
 OR EXISTS(SELECT 1 FROM product_stock WHERE "TenantId"=t AND "SourceId"=o)
 OR (SELECT count(*) FROM notification_queue WHERE "TenantId"=t AND "EventType"='production_request.submitted')<>2
THEN RAISE EXCEPTION 'Request planning must have one exact allocation, six audits, two notifications and no inventory facts'; END IF;
END $$;
