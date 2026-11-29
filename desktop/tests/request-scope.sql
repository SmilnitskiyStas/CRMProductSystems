INSERT INTO locations("Id","TenantId","Name","Type","LocationType","IsActive","CreatedAt")
SELECT 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',"TenantId",'W5-G requesting store','shop','retail_store',true,now() FROM users WHERE "Email"='manager@demo.local';
INSERT INTO user_locations("Id","TenantId","UserId","LocationId","CreatedAt")
SELECT gen_random_uuid(),"TenantId","Id",'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',now() FROM users WHERE "Email"='manager@demo.local';
