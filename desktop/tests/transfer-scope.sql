DO $$ BEGIN IF current_database()<>'erm_desktop_test' THEN RAISE EXCEPTION 'Disposable desktop database required'; END IF; END $$;
INSERT INTO locations("Id","TenantId","Name","Type")
SELECT 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',"TenantId",'W5-D destination warehouse','warehouse' FROM users WHERE "Email"='manager@demo.local';
INSERT INTO user_locations("Id","TenantId","UserId","LocationId","CreatedAt")
SELECT gen_random_uuid(),"TenantId","Id",'dddddddd-dddd-4ddd-8ddd-dddddddddddd',now() FROM users WHERE "Email" IN('manager@demo.local','keeper@demo.local');
INSERT INTO product_stock("Id","TenantId","ProductId","LocationId","Quantity","QuantityInitial","ExpiryDate","BatchNumber","Status")
SELECT 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',"TenantId","ProductId",'dddddddd-dddd-4ddd-8ddd-dddddddddddd',0,0,CURRENT_DATE+90,'D-EMPTY','temp_violation' FROM product_stock WHERE "Id"='88888888-8888-4888-8888-888888888888';
SELECT public.erp_w4_activate_scope("TenantId",'dddddddd-dddd-4ddd-8ddd-dddddddddddd',gen_random_uuid(),"Id",
public.erp_w4_scope_fingerprint("TenantId",'dddddddd-dddd-4ddd-8ddd-dddddddddddd'),'Reviewed disposable Desktop transfer acceptance only') FROM users WHERE "Email"='manager@demo.local';
UPDATE stock_receipt_items SET "QuantityReceived"=CASE WHEN "BatchNumber"='C-ZERO' THEN 0 ELSE "QuantityOrdered" END
WHERE "ReceiptId"='99999999-9999-4999-8999-999999999999';
