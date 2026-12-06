import { neon } from "@neondatabase/serverless";
import { drizzle, NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";
import { env } from "@/lib/validation/env";

let cachedDb: NeonHttpDatabase<typeof schema> | null = null;
let cachedUrl: string | null = null;

/**
 * Returns the Drizzle Neon HTTP client using the active DATABASE_URL.
 * Re-initializes safely if DATABASE_URL is loaded lazily (e.g. CLI scripts).
 */
export function getDb(): NeonHttpDatabase<typeof schema> {
  const url = process.env.DATABASE_URL || env.DATABASE_URL;
  if (!cachedDb || cachedUrl !== url) {
    const client = neon(url);
    cachedDb = drizzle(client, { schema });
    cachedUrl = url;
  }
  return cachedDb;
}

export const db: NeonHttpDatabase<typeof schema> = new Proxy(
  {} as NeonHttpDatabase<typeof schema>,
  {
    get(_target, prop) {
      const instance = getDb();
      const value = Reflect.get(instance, prop, instance);
      return typeof value === "function" ? value.bind(instance) : value;
    },
  }
);

export { schema };
export * from "./schema";
