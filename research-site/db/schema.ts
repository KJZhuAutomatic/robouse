import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// The evidence snapshot ships with the application. D1 stores edits and new records.
export const records = sqliteTable("research_records", {
  id: text("id").primaryKey(),
  collection: text("collection").notNull(),
  version: integer("version").notNull(),
  body: text("body").notNull(),
});
