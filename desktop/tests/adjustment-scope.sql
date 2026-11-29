DO $$ BEGIN IF current_database()<>'erm_desktop_test' THEN RAISE EXCEPTION 'Disposable desktop database required'; END IF; END $$;
INSERT INTO locations("Id","TenantId","Name","Type")
SELECT '77777777-7777-4777-8777-777777777777',"TenantId",'W5 synthetic ERP adjustment','warehouse' FROM users WHERE "Email"='manager@demo.local';
INSERT INTO user_locations("Id","TenantId","UserId","LocationId","CreatedAt")
SELECT gen_random_uuid(),"TenantId","Id",'77777777-7777-4777-8777-777777777777',now() FROM users WHERE "Email"='manager@demo.local';
INSERT INTO product_stock("Id","TenantId","ProductId","LocationId","Quantity","QuantityInitial","ExpiryDate","BatchNumber","Status")
SELECT '88888888-8888-4888-8888-888888888888',u."TenantId",i."Id",'77777777-7777-4777-8777-777777777777',0,0,CURRENT_DATE+90,'W5-SYNTHETIC','temp_violation'
FROM users u CROSS JOIN LATERAL(SELECT "Id" FROM items WHERE "TenantId"=u."TenantId" AND length("Unit")>0 ORDER BY "Id" LIMIT 1)i WHERE u."Email"='manager@demo.local';
SELECT public.erp_w4_activate_scope("TenantId",'77777777-7777-4777-8777-777777777777',gen_random_uuid(),"Id",
public.erp_w4_scope_fingerprint("TenantId",'77777777-7777-4777-8777-777777777777'),'Reviewed synthetic desktop adjustment acceptance only') FROM users WHERE "Email"='manager@demo.local';
