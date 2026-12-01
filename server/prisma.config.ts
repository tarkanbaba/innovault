import { readFileSync } from "node:fs";
import { defineConfig } from "prisma/config";

try {
  process.loadEnvFile();
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}
const file = process.env.DATABASE_URL_FILE;
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: file ? readFileSync(file, "utf8").trim() : process.env.DATABASE_URL },
});
