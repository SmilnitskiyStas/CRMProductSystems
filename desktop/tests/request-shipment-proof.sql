DO $$
DECLARE t uuid; r uuid; finished uuid; shipment uuid;
BEGIN
IF current_database()<>'erm_desktop_test' THEN RAISE EXCEPTION 'Disposable database required'; END IF;
SELECT "TenantId" INTO t FROM users WHERE "Email"='manager@demo.local';
SELECT "Id","ShipmentTransferId" INTO r,shipment FROM production_requests WHERE "TenantId"=t AND "StoreLocationId"='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
SELECT "Id" INTO finished FROM product_stock WHERE "TenantId"=t AND "SourceType"='production';
IF (SELECT count(*) FROM production_requests WHERE "TenantId"=t)<>1
 OR (SELECT "Status" FROM production_requests WHERE "Id"=r)<>'fulfilled'
 OR (SELECT "Status" FROM stock_transfers WHERE "Id"=shipment)<>'received'
 OR (SELECT count(*) FROM stock_transfers WHERE "TenantId"=t AND "Status"='cancelled')<>1
 OR (SELECT count(*) FROM stock_transfers WHERE "TenantId"=t AND "Status"='received')<>1
 OR (SELECT count(*) FROM production_orders WHERE "TenantId"=t AND "Status"='Done')<>1
 OR (SELECT count(*) FROM production_order_consumptions WHERE "ProductionOrderId" IN(SELECT "Id" FROM production_orders WHERE "TenantId"=t))<>2
 OR (SELECT sum("QtyConsumed") FROM production_order_consumptions WHERE "ProductionOrderId" IN(SELECT "Id" FROM production_orders WHERE "TenantId"=t))<>4.5
 OR (SELECT "Quantity" FROM product_stock WHERE "Id"=finished)<>0
 OR (SELECT sum("Quantity") FROM product_stock WHERE "TenantId"=t AND "LocationId"='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')<>2
 OR (SELECT count(*) FROM product_stock WHERE "TenantId"=t AND "LocationId"='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' AND "Quantity">0)<>1
 OR (SELECT count(*) FROM inventory_ledger_entries WHERE "TenantId"=t)<>9
 OR (SELECT count(*) FROM document_postings WHERE "TenantId"=t)<>6
 OR (SELECT count(*) FROM outbox_events WHERE "TenantId"=t AND "DeliveryScope"='live' AND "Status"='pending' AND "Attempts"=0)<>6
THEN RAISE EXCEPTION 'Exactly one production and dispatch/cancel/reship/receive graph required'; END IF;
IF (SELECT count(*) FROM business_documents WHERE "TenantId"=t AND "SourceSystem"='requests.shipment.v1' AND "Status"='approved')<>2
 OR (SELECT count(*) FROM document_links l JOIN business_documents d ON d."Id"=l."FromDocumentId" WHERE d."TenantId"=t AND d."SourceSystem"='requests.shipment.v1' AND l."RelationType"='fulfills_request')<>2
 OR EXISTS(SELECT 1 FROM document_postings p JOIN business_documents d ON d."Id"=p."DocumentId" WHERE d."TenantId"=t AND d."SourceSystem"='requests.shipment.v1')
 OR EXISTS(SELECT 1 FROM inventory_ledger_entries e JOIN business_documents d ON d."Id"=e."DocumentId" WHERE d."TenantId"=t AND d."SourceSystem" LIKE 'transfer.%.v1' AND (e."UnitCost" IS NOT NULL OR e."ValueDelta" IS NOT NULL))
 OR EXISTS(SELECT 1 FROM inventory_balance_projections b JOIN product_stock s ON s."Id"=b."BatchId" WHERE b."TenantId"=t AND b."Quantity"<>s."Quantity")
 OR (SELECT "ExpiryDate" FROM product_stock WHERE "TenantId"=t AND "LocationId"='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' AND "Quantity">0)<>(SELECT "ExpiryDate" FROM product_stock WHERE "Id"=finished)
THEN RAISE EXCEPTION 'Shipment audit, unknown costs, projections and expiry must be retained'; END IF;
END $$;
