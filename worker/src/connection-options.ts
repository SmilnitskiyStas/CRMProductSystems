import { readFileSync } from "node:fs";
import type { PoolConfig } from "pg";
type RedisConnectionOptions = {
  host: string; port: number; username?: string; password?: string; db: number;
  maxRetriesPerRequest: null;
  tls?: { servername: string; rejectUnauthorized: boolean; ca?: string };
};

function integer(value: string | undefined, fallback: number, min: number, max: number, name: string): number {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max)
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  return Number(value);
}

/** Pure construction: tests do not open connections or print credential-bearing URLs. */
export function databaseOptions(env: NodeJS.ProcessEnv = process.env, read = (path: string) => readFileSync(path, "utf8")): PoolConfig {
  if (env.NODE_ENV === "production" && !env.DATABASE_URL) throw new Error("DATABASE_URL is required in production");
  const url = new URL(env.DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/shelfguard");
  if (!["postgres:", "postgresql:"].includes(url.protocol)) throw new Error("DATABASE_URL must be a PostgreSQL URL");
  const options: PoolConfig = {
    connectionString: url.toString(),
    max: integer(env.DATABASE_POOL_MAX, 5, 1, 25, "DATABASE_POOL_MAX"),
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 5000,
    application_name: "shelfguard-worker",
  };
  if (env.DATABASE_REQUIRE_TLS && !["true", "false"].includes(env.DATABASE_REQUIRE_TLS))
    throw new Error("DATABASE_REQUIRE_TLS must be true or false");
  if (env.DATABASE_REQUIRE_TLS === "true" || env.DATABASE_SSL_CA_FILE) {
    if (!env.DATABASE_SSL_CA_FILE) throw new Error("DATABASE_SSL_CA_FILE is required for verified TLS");
    const mode = url.searchParams.get("sslmode");
    if (mode && mode !== "verify-full") throw new Error("Verified TLS requires sslmode=verify-full or no sslmode parameter");
    if (["sslcert", "sslkey", "sslrootcert"].some(key => url.searchParams.has(key)))
      throw new Error("Configure worker CA through DATABASE_SSL_CA_FILE, not URL TLS file parameters");
    // node-postgres lets URL sslmode overwrite an explicit ssl object; remove it first.
    url.searchParams.delete("sslmode");
    options.connectionString = url.toString();
    options.ssl = { ca: read(env.DATABASE_SSL_CA_FILE), rejectUnauthorized: true };
  }
  return options;
}

export function redisOptions(env: NodeJS.ProcessEnv = process.env, read = (path: string) => readFileSync(path, "utf8")): RedisConnectionOptions {
  if (env.NODE_ENV === "production" && !env.REDIS_URL) throw new Error("REDIS_URL is required in production");
  const url = new URL(env.REDIS_URL ?? "redis://localhost:6380");
  if (!["redis:", "rediss:"].includes(url.protocol)) throw new Error("REDIS_URL must use redis or rediss");
  const options: RedisConnectionOptions = {
    host: url.hostname,
    port: integer(url.port || undefined, 6379, 1, 65535, "Redis port"),
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: integer(url.pathname.slice(1) || undefined, 0, 0, 15, "Redis database"),
    maxRetriesPerRequest: null,
  };
  if (url.protocol === "rediss:") options.tls = {
    servername: url.hostname,
    rejectUnauthorized: true,
    ...(env.REDIS_SSL_CA_FILE ? { ca: read(env.REDIS_SSL_CA_FILE) } : {}),
  };
  else if (env.REDIS_SSL_CA_FILE) throw new Error("REDIS_SSL_CA_FILE requires rediss");
  return options;
}
