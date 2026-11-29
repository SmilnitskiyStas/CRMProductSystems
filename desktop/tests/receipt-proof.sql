DO $$
DECLARE receipt uuid:='99999999-9999-4999-8999-999999999999';doc uuid;posting uuid;
BEGIN
IF current_database()<>'erm_desktop_test' THEN RAISE EXCEPTION 'Disposable desktop database required'; END IF;
SELECT "Id" INTO doc FROM business_documents WHERE "SourceSystem"='receipt.receive.v1' AND "SourceId"=receipt::text;
SELECT "Id" INTO posting FROM document_postings WHERE "DocumentId"=doc;
IF doc IS NULL OR posting IS NULL
 OR(SELECT count(*) FROM business_documents WHERE "SourceSystem"='receipt.receive.v1' AND "SourceId"=receipt::text)<>1
 OR(SELECT count(*) FROM document_postings WHERE "DocumentId"=doc)<>1
 OR(SELECT "Status" FROM stock_receipts WHERE "Id"=receipt) IS DISTINCT FROM 'received'
 OR(SELECT count(*) FROM product_stock WHERE "SourceType"='receipt' AND "SourceId"=receipt)<>2
 OR(SELECT sum("Quantity") FROM product_stock WHERE "SourceType"='receipt' AND "SourceId"=receipt) IS DISTINCT FROM 3.35
 OR(SELECT count(*) FROM inventory_ledger_entries WHERE "DocumentId"=doc)<>2
 OR(SELECT count(*) FROM document_lines WHERE "DocumentId"=doc)<>2
 OR NOT EXISTS(SELECT 1 FROM inventory_ledger_entries WHERE "DocumentId"=doc AND "QuantityDelta"=2.25 AND "UnitCost"=12.50 AND "ValueDelta"=28.1250)
 OR NOT EXISTS(SELECT 1 FROM inventory_ledger_entries WHERE "DocumentId"=doc AND "QuantityDelta"=1.10 AND "UnitCost" IS NULL AND "ValueDelta" IS NULL)
 OR EXISTS(SELECT 1 FROM product_stock s LEFT JOIN inventory_balance_projections b ON b."TenantId"=s."TenantId" AND b."BatchId"=s."Id" WHERE s."SourceType"='receipt' AND s."SourceId"=receipt AND(b."Id" IS NULL OR b."Quantity" IS DISTINCT FROM s."Quantity"))
 OR(SELECT count(*) FROM outbox_events WHERE "PostingId"=posting AND "DeliveryScope"='live' AND "Status"='pending' AND "Attempts"=0)<>1
 OR(SELECT count(*) FROM notification_queue WHERE "EventType"='receipt.created' AND "Payload"::jsonb->>'receiptId'=receipt::text)<>1
 OR(SELECT "Status" FROM product_stock WHERE "Id"='88888888-8888-4888-8888-888888888888') IS DISTINCT FROM 'temp_violation'
THEN RAISE EXCEPTION 'One complete reconciled receiving, exact known cost and preserved unknown cost required'; END IF;
END $$;
