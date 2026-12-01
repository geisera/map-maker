// Shared settings for the end-to-end stack. Everything here is local and test-only.
import { createHmac } from "node:crypto";

export const ports = { app: 3200, postgrest: 3300, services: 5600 };
export const adminDatabaseUrl = process.env.E2E_ADMIN_DATABASE_URL || "postgres://postgres:postgres@127.0.0.1:5432/postgres";
export const databaseName = "mapmaker_e2e";
export const databaseUrl = (() => {
  const url = new URL(adminDatabaseUrl);
  url.pathname = `/${databaseName}`;
  return url.toString();
})();

// PostgREST verifies this HS256 secret. It signs only the local service-role token below.
export const jwtSecret = "map-maker-e2e-only-secret-not-for-production-use";
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
const unsigned = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ role: "service_role", exp: 4102444800 })}`;
export const serviceRoleKey = `${unsigned}.${createHmac("sha256", jwtSecret).update(unsigned).digest("base64url")}`;

export const servicesUrl = `http://127.0.0.1:${ports.services}`;
