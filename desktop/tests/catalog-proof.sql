DO $$
DECLARE t uuid; item uuid; original uuid; revision uuid;
BEGIN
IF current_database()<>'erm_desktop_test' THEN RAISE EXCEPTION 'Disposable database required'; END IF;
SELECT "TenantId" INTO t FROM users WHERE "Email"='manager@demo.local';
SELECT "Id" INTO item FROM items WHERE "TenantId"=t AND "Name"='W5-I manufactured salad';
SELECT "Id" INTO original FROM recipes WHERE "TenantId"=t AND "Name"='W5-I exact recipe';
SELECT "Id" INTO revision FROM recipes WHERE "TenantId"=t AND "Name"='W5-I revised recipe';
IF item IS NULL OR original IS NULL OR revision IS NULL OR original=revision
 OR (SELECT count(*) FROM items WHERE "TenantId"=t AND "Name"='W5-I manufactured salad')<>1
 OR (SELECT "Unit" FROM items WHERE "Id"=item)<>'kg'
 OR (SELECT "PricePurchase" FROM items WHERE "Id"=item) IS NOT NULL
 OR (SELECT "PriceRetail" FROM items WHERE "Id"=item) IS NOT NULL
 OR (SELECT "Qty" FROM recipe_ingredients WHERE "RecipeId"=original)<>4.5
 OR (SELECT "Qty" FROM recipe_ingredients WHERE "RecipeId"=revision)<>3
 OR NOT (SELECT "IsActive" FROM recipes WHERE "Id"=original)
 OR (SELECT count(*) FROM production_orders WHERE "TenantId"=t AND "RecipeId"=original AND "Status"='Done')<>1
 OR EXISTS(SELECT 1 FROM production_orders WHERE "TenantId"=t AND "RecipeId"=revision)
 OR (SELECT sum("Quantity") FROM product_stock WHERE "TenantId"=t AND "ProductId"=item)<>2
 OR (SELECT count(*) FROM business_documents WHERE "TenantId"=t AND "SourceSystem" LIKE 'catalog.%.v1' AND "Status"='approved')<>4
 OR (SELECT count(*) FROM document_approvals a JOIN business_documents d ON d."Id"=a."DocumentId" WHERE d."TenantId"=t AND d."SourceSystem" LIKE 'catalog.%.v1')<>4
 OR EXISTS(SELECT 1 FROM document_postings p JOIN business_documents d ON d."Id"=p."DocumentId" WHERE d."TenantId"=t AND d."SourceSystem" LIKE 'catalog.%.v1')
 OR (SELECT count(*) FROM document_postings WHERE "TenantId"=t)<>2
 OR (SELECT count(*) FROM inventory_ledger_entries WHERE "TenantId"=t)<>5
 OR (SELECT count(*) FROM outbox_events WHERE "TenantId"=t AND "DeliveryScope"='live' AND "Status"='pending')<>2
 OR EXISTS(SELECT 1 FROM inventory_ledger_entries WHERE "TenantId"=t AND "ItemId"=item AND ("UnitCost" IS NOT NULL OR "ValueDelta" IS NOT NULL))
THEN RAISE EXCEPTION 'Catalog identity/revision, actual output, audit and unknown cost invariants required'; END IF;
END $$;
