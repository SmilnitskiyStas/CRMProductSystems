DO $$ BEGIN IF current_database()<>'erm_desktop_test' THEN RAISE EXCEPTION 'Disposable database required'; END IF; END $$;
INSERT INTO product_stock("Id","TenantId","ProductId","LocationId","Quantity","QuantityInitial","ExpiryDate","BatchNumber","Status")
SELECT 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',"TenantId",'ffffffff-ffff-4fff-8fff-ffffffffffff','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',0,0,CURRENT_DATE+90,'H-EMPTY-HELD','temp_violation' FROM users WHERE "Email"='manager@demo.local';
SELECT public.erp_w4_activate_scope("TenantId",'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',gen_random_uuid(),"Id",
public.erp_w4_scope_fingerprint("TenantId",'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),'Reviewed disposable request destination only') FROM users WHERE "Email"='manager@demo.local';
