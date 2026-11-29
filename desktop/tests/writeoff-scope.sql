DO $$ BEGIN IF current_database()<>'erm_desktop_test' THEN RAISE EXCEPTION 'Disposable desktop database required'; END IF; END $$;
UPDATE stock_receipt_items SET "QuantityReceived"=CASE WHEN "BatchNumber"='C-ZERO' THEN 0 ELSE "QuantityOrdered" END,
"ExpiryDate"=CASE WHEN "BatchNumber"='C-KNOWN' THEN CURRENT_DATE+60 ELSE CURRENT_DATE+90 END
WHERE "ReceiptId"='99999999-9999-4999-8999-999999999999';
