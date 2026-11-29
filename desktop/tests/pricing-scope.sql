DO $$ DECLARE tenant uuid; actor uuid; BEGIN
IF current_database()<>'erm_desktop_test' THEN RAISE EXCEPTION 'Disposable Desktop database required'; END IF;
SELECT "TenantId","Id" INTO tenant,actor FROM users WHERE "Email"='manager@demo.local';
IF tenant IS NULL THEN RAISE EXCEPTION 'Synthetic manager missing'; END IF;
INSERT INTO locations("Id","TenantId","Name","Type","LocationType") VALUES('77777777-7777-4777-8777-777777777777',tenant,'Pricing acceptance store','store','store');
INSERT INTO user_locations("Id","TenantId","UserId","LocationId","CreatedAt") VALUES(gen_random_uuid(),tenant,actor,'77777777-7777-4777-8777-777777777777',now());
INSERT INTO items("Id","TenantId","Name","Unit","Barcodes","PriceRetail","VatRate","MinStock","MaxStock","SafetyBuffer")
VALUES('88888888-8888-4888-8888-888888888888',tenant,'W5-J milk','l','["W5J-MILK"]',32.50,20,0,0,0);
END $$;
