DO $$ BEGIN IF current_database()<>'erm_desktop_test' THEN RAISE EXCEPTION 'Disposable desktop database required'; END IF; END $$;
INSERT INTO locations("Id","TenantId","Name","Type","LocationType")
SELECT '77777777-7777-4777-8777-777777777777',"TenantId",'W5-F synthetic production','production','production' FROM users WHERE "Email"='manager@demo.local';
INSERT INTO user_locations("Id","TenantId","UserId","LocationId","CreatedAt")
SELECT gen_random_uuid(),"TenantId","Id",'77777777-7777-4777-8777-777777777777',now() FROM users WHERE "Email"='manager@demo.local';
INSERT INTO product_stock("Id","TenantId","ProductId","LocationId","Quantity","QuantityInitial","ExpiryDate","BatchNumber","Status")
SELECT '88888888-8888-4888-8888-888888888888',u."TenantId",i."Id",'77777777-7777-4777-8777-777777777777',0,0,CURRENT_DATE+90,'F-HELD-ZERO','temp_violation'
FROM users u CROSS JOIN LATERAL(SELECT "Id" FROM items WHERE "TenantId"=u."TenantId" AND length("Unit")>0 ORDER BY "Id" LIMIT 1)i WHERE u."Email"='manager@demo.local';
SELECT public.erp_w4_activate_scope("TenantId",'77777777-7777-4777-8777-777777777777',gen_random_uuid(),"Id",
public.erp_w4_scope_fingerprint("TenantId",'77777777-7777-4777-8777-777777777777'),'Reviewed disposable Desktop production acceptance only') FROM users WHERE "Email"='manager@demo.local';
UPDATE tenants SET "Modules"="Modules"||'["production"]'::jsonb WHERE "Id"=(SELECT "TenantId" FROM users WHERE "Email"='manager@demo.local') AND NOT "Modules"@>'["production"]'::jsonb;
INSERT INTO items("Id","TenantId","Name","Unit","ShelfLifeDays","PricePurchase","PriceRetail","MinStock","MaxStock","SafetyBuffer")
SELECT 'ffffffff-ffff-4fff-8fff-ffffffffffff',"TenantId",'W5-F finished product','kg',5,777,999,0,0,0 FROM users WHERE "Email"='manager@demo.local';
INSERT INTO recipes("Id","TenantId","Name","OutputItemId","OutputQty","Unit","IsActive","CreatedAt","UpdatedAt")
SELECT 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',"TenantId",'W5-F synthetic BOM','ffffffff-ffff-4fff-8fff-ffffffffffff',2,'kg',true,now(),now() FROM users WHERE "Email"='manager@demo.local';
INSERT INTO recipe_ingredients("Id","RecipeId","ItemId","Qty","Unit")
SELECT gen_random_uuid(),'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',s."ProductId",4.5,i."Unit" FROM product_stock s JOIN items i ON i."Id"=s."ProductId" WHERE s."Id"='88888888-8888-4888-8888-888888888888';
