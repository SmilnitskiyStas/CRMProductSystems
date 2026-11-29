import assert from "node:assert/strict";
import { test } from "node:test";
import { databaseOptions, redisOptions } from "./connection-options";

test("bounded pool, production credentials and invalid pool limits", () => {
  assert.equal(databaseOptions({}).max, 5);
  assert.throws(() => databaseOptions({ NODE_ENV: "production" }), /required/);
  for (const value of ["0", "26", "1.5", "five", ""]) assert.throws(() => databaseOptions({ DATABASE_POOL_MAX: value }));
  assert.equal(databaseOptions({ DATABASE_POOL_MAX: "3" }).max, 3);
});
test("CA verified TLS survives node-postgres URL parsing without weakening hostname checks", () => {
  const options = databaseOptions({ DATABASE_URL: "postgres://worker:secret@data.internal/shelfguard?sslmode=verify-full", DATABASE_REQUIRE_TLS: "true", DATABASE_SSL_CA_FILE: "/ca.pem" }, () => "TEST-CA");
  assert.equal(new URL(options.connectionString!).searchParams.has("sslmode"), false);
  assert.deepEqual(options.ssl, { ca: "TEST-CA", rejectUnauthorized: true });
  for (const mode of ["disable", "require", "no-verify"])
    assert.throws(() => databaseOptions({ DATABASE_URL: `postgres://data/db?sslmode=${mode}`, DATABASE_SSL_CA_FILE: "/ca" }, () => "CA"));
  assert.throws(() => databaseOptions({ DATABASE_REQUIRE_TLS: "true" }), /CA_FILE/);
});
test("Redis supports encoded ACL credentials, DB selection and verified TLS", () => {
  const options = redisOptions({ REDIS_URL: "rediss://worker:pass%40word@data.internal:6380/2", REDIS_SSL_CA_FILE: "/ca" }, () => "CA");
  assert.equal(options.username, "worker"); assert.equal(options.password, "pass@word"); assert.equal(options.db, 2);
  assert.deepEqual(options.tls, { servername: "data.internal", rejectUnauthorized: true, ca: "CA" });
  assert.throws(() => redisOptions({ REDIS_URL: "http://data" }));
  assert.throws(() => redisOptions({ REDIS_URL: "redis://data/16" }));
  assert.throws(() => redisOptions({ NODE_ENV: "production" }));
});
