DO $$ BEGIN IF current_database()<>'erm_desktop_test' THEN RAISE EXCEPTION 'Disposable desktop database required'; END IF; END $$;
UPDATE tenants SET "Modules"="Modules"||'["procurement"]'::jsonb WHERE "Id"=(SELECT "TenantId" FROM users WHERE "Email"='keeper@demo.local') AND NOT "Modules"@>'["procurement"]'::jsonb;
INSERT INTO user_locations("Id","TenantId","UserId","LocationId","CreatedAt")
SELECT gen_random_uuid(),"TenantId","Id",'77777777-7777-4777-8777-777777777777',now() FROM users WHERE "Email"='keeper@demo.local';
INSERT INTO stock_receipts("Id","TenantId","DestinationLocationId","ViaCentralStore","Status","CreatedBy","Source","Notes")
SELECT '99999999-9999-4999-8999-999999999999',"TenantId",'77777777-7777-4777-8777-777777777777',false,'ordered',"Id",'manual','Synthetic W5-C receiving acceptance' FROM users WHERE "Email"='keeper@demo.local';
INSERT INTO stock_receipt_items("Id","ReceiptId","ProductId","QuantityOrdered","PricePurchase","ExpiryDate","BatchNumber")
SELECT v.id,'99999999-9999-4999-8999-999999999999',s."ProductId",v.quantity,v.price,CURRENT_DATE+90,v.batch
FROM product_stock s CROSS JOIN(VALUES
('aaaaaaaa-1111-4111-8111-111111111111'::uuid,3::numeric,12.50::numeric,'C-KNOWN'),
('bbbbbbbb-1111-4111-8111-111111111111'::uuid,2::numeric,NULL::numeric,'C-UNKNOWN'),
('cccccccc-1111-4111-8111-111111111111'::uuid,1::numeric,0::numeric,'C-ZERO'))v(id,quantity,price,batch)
WHERE s."Id"='88888888-8888-4888-8888-888888888888';
