// Recreates the end-to-end database from the migrations and writes the PostgREST config.
// Requires a running Postgres reachable at E2E_ADMIN_DATABASE_URL and the psql client.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { adminDatabaseUrl, databaseName, databaseUrl, jwtSecret, ports } from "./env.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const psql = (url, ...args) => execFileSync("psql", [url, "-v", "ON_ERROR_STOP=1", "-q", ...args], { stdio: "inherit" });

psql(adminDatabaseUrl, "-c", `drop database if exists ${databaseName} with (force)`, "-c", `create database ${databaseName}`);
const migrations = readdirSync(`${root}supabase/migrations`).filter(name => name.endsWith(".sql")).sort();
psql(databaseUrl, "-f", `${root}tests/e2e/support/supabase-stub.sql`,
  ...migrations.flatMap(name => ["-f", `${root}supabase/migrations/${name}`]));

const postgrestUrl = new URL(databaseUrl);
postgrestUrl.username = "authenticator";
postgrestUrl.password = "authenticator";
mkdirSync(`${root}tests/e2e/.tmp`, { recursive: true });
writeFileSync(`${root}tests/e2e/.tmp/postgrest.conf`, [
  `db-uri = "${postgrestUrl}"`,
  `db-schemas = "public"`,
  `db-anon-role = "anon"`,
  `jwt-secret = "${jwtSecret}"`,
  `server-host = "127.0.0.1"`,
  `server-port = ${ports.postgrest}`,
].join("\n") + "\n");
console.log(`Prepared ${databaseName} with ${migrations.length} migrations.`);
