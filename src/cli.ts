#!/usr/bin/env node
/**
 * Recall CLI
 *
 * Usage:
 *   npx recall <command> [args...]
 *
 * Commands:
 *   add <type> '<json>'              Add memory
 *   get <id> [--with-links]          Get by ID
 *   list <type> [--filter key=val]   List memories
 *   update <id> '<json>'             Update
 *   delete <id>                      Delete
 *   link <from> <relation> <to>      Create link
 *   unlink <from> <relation> <to>    Remove link
 *   linked <id> [relation]           Get linked
 *   search <query> [-t type] [-n N]  Hybrid search
 *   context [-n N] [-t types]        Startup context
 *   weight <id> <1-10>               Set importance
 *   archive <id>                     Archive
 *   unarchive <id>                   Restore
 *   flush <id>                       Reset access
 *   migrate                          Apply schema
 */

import { Command } from "commander";
import {
  add,
  get,
  list,
  update,
  remove,
  link,
  unlink,
  linked,
  search,
  context,
  archive,
  unarchive,
  flush,
  weight,
  migrate,
} from "./client.js";
import { SCHEMA_VERSION, getMigrationSQL } from "./schema.js";

const program = new Command();

program
  .name("recall")
  .description("Memory system for AI agents")
  .version(SCHEMA_VERSION);

// =============================================================================
// CRUD Commands
// =============================================================================

program
  .command("add <type> <json>")
  .description("Add a new memory")
  .action(async (type: string, jsonStr: string) => {
    try {
      const data = JSON.parse(jsonStr);
      const tags = data.tags;
      const weightVal = data.weight;
      delete data.tags;
      delete data.weight;

      const result = await add(type, data, { tags, weight: weightVal });
      if (result) {
        const name = data.content?.slice(0, 50) || data.topic || data.title || result.id;
        console.log(`Added ${type}: ${name}`);
        console.log(`ID: ${result.id}`);
        if (weightVal) console.log(`Weight: ${weightVal}`);
      } else {
        console.error("Failed to add memory");
        process.exit(1);
      }
    } catch (error) {
      console.error("Error:", (error as Error).message);
      process.exit(1);
    }
  });

program
  .command("get <id>")
  .description("Get a memory by ID")
  .option("--with-links", "Include linked records")
  .action(async (id: string, options: { withLinks?: boolean }) => {
    const result = await get(id, options.withLinks);
    if (result) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log("Memory not found");
      process.exit(1);
    }
  });

program
  .command("list <type>")
  .description("List memories by type")
  .option("--filter <key=value>", "Filter by field")
  .option("-n, --limit <number>", "Max results", "100")
  .action(async (type: string, options: { filter?: string; limit: string }) => {
    let filterField: string | undefined;
    let filterValue: string | undefined;

    if (options.filter) {
      const [key, value] = options.filter.split("=");
      filterField = key;
      filterValue = value;
    }

    const results = await list(type, {
      filterField,
      filterValue,
      limit: parseInt(options.limit, 10),
    });

    console.log(JSON.stringify(results, null, 2));
    console.log(`\n${results.length} memories`);
  });

program
  .command("update <id> <json>")
  .description("Update a memory")
  .action(async (id: string, jsonStr: string) => {
    try {
      const data = JSON.parse(jsonStr);
      const tags = data.tags;
      delete data.tags;

      const result = await update(id, data, { tags });
      if (result) {
        console.log(`Updated: ${result.id}`);
      } else {
        console.log("Memory not found");
        process.exit(1);
      }
    } catch (error) {
      console.error("Error:", (error as Error).message);
      process.exit(1);
    }
  });

program
  .command("delete <id>")
  .description("Delete a memory")
  .action(async (id: string) => {
    if (await remove(id)) {
      console.log(`Deleted: ${id}`);
    } else {
      console.log("Memory not found");
      process.exit(1);
    }
  });

// =============================================================================
// Link Commands
// =============================================================================

program
  .command("link <from> <relation> <to>")
  .description("Create a link between memories")
  .option("--bi", "Make link bidirectional")
  .action(
    async (
      from: string,
      relation: string,
      to: string,
      options: { bi?: boolean }
    ) => {
      const result = await link(from, to, relation, {
        bidirectional: options.bi,
      });
      if (result) {
        const arrow = options.bi ? "<--" : "--";
        console.log(`Created link: ${from} ${arrow}${relation}${arrow}> ${to}`);
      } else {
        console.error("Failed to create link");
        process.exit(1);
      }
    }
  );

program
  .command("unlink <from> <relation> <to>")
  .description("Remove a link between memories")
  .action(async (from: string, relation: string, to: string) => {
    if (await unlink(from, to, relation)) {
      console.log(`Removed link: ${from} --${relation}--> ${to}`);
    } else {
      console.log("Link not found");
      process.exit(1);
    }
  });

program
  .command("linked <id> [relation]")
  .description("Get linked memories")
  .option(
    "--dir <direction>",
    "Direction: outgoing, incoming, or both",
    "outgoing"
  )
  .action(
    async (
      id: string,
      relation: string | undefined,
      options: { dir: "outgoing" | "incoming" | "both" }
    ) => {
      const results = await linked(id, { relation, direction: options.dir });
      console.log(JSON.stringify(results, null, 2));
      console.log(`\n${results.length} linked memories`);
    }
  );

// =============================================================================
// Search Commands
// =============================================================================

program
  .command("search <query>")
  .description("Search memories (hybrid: semantic + keyword)")
  .option("-t, --type <type>", "Filter by type")
  .option("-n, --limit <number>", "Max results", "10")
  .action(
    async (query: string, options: { type?: string; limit: string }) => {
      const results = await search(query, {
        type: options.type,
        limit: parseInt(options.limit, 10),
      });

      for (const r of results) {
        const data = r.data as Record<string, unknown>;
        const name =
          (data.content as string)?.slice(0, 50) ||
          (data.topic as string) ||
          (data.title as string) ||
          r.id.slice(0, 8);
        console.log(`[${r.combined_score.toFixed(3)}] ${r.type}: ${name}`);

        const content =
          (data.content as string) ||
          (data.notes as string) ||
          (data.summary as string);
        if (content && content.length > 60) {
          console.log(`         ${content.slice(0, 100)}...`);
        }
        console.log();
      }

      console.log(`${results.length} results`);
    }
  );

// =============================================================================
// Context Commands
// =============================================================================

program
  .command("context")
  .description("Get startup context (most relevant memories)")
  .option("-n, --limit <number>", "Max results", "20")
  .option("-t, --types <types>", "Comma-separated types")
  .action(async (options: { limit: string; types?: string }) => {
    const types = options.types
      ? options.types.split(",").map((t) => t.trim())
      : undefined;

    const results = await context({
      limit: parseInt(options.limit, 10),
      types,
    });

    console.log("Startup Context (by relevance):\n");
    for (const r of results) {
      const data = r.data as Record<string, unknown>;
      const name =
        (data.content as string)?.slice(0, 50) ||
        (data.topic as string) ||
        (data.title as string) ||
        r.id.slice(0, 8);
      const score = r.relevance_score.toFixed(3);

      console.log(`[${score}] ${r.type}: ${name}`);
      console.log(`         weight=${r.weight}, accesses=${r.access_count}`);

      const content =
        (data.content as string) ||
        (data.notes as string) ||
        (data.summary as string);
      if (content && content.length > 60) {
        console.log(`         ${content.slice(0, 80)}...`);
      }
      console.log();
    }

    console.log(`${results.length} memories`);
  });

// =============================================================================
// Relevance Commands
// =============================================================================

program
  .command("weight <id> <value>")
  .description("Set importance weight (1=low, 5=default, 10=high)")
  .action(async (id: string, value: string) => {
    const weightVal = parseInt(value, 10);
    if (weightVal < 1 || weightVal > 10) {
      console.error("Weight must be between 1 and 10");
      process.exit(1);
    }

    if (await weight(id, weightVal)) {
      console.log(`Set weight=${weightVal} for ${id}`);
    } else {
      console.error("Failed to set weight");
      process.exit(1);
    }
  });

program
  .command("archive <id...>")
  .description("Archive memories (exclude from context)")
  .action(async (ids: string[]) => {
    const count = await archive(ids);
    console.log(`Archived ${count} memories`);
  });

program
  .command("unarchive <id...>")
  .description("Restore archived memories")
  .action(async (ids: string[]) => {
    const count = await unarchive(ids);
    console.log(`Unarchived ${count} memories`);
  });

program
  .command("flush <id...>")
  .description("Reset access count (let relevance decay)")
  .action(async (ids: string[]) => {
    const count = await flush(ids);
    console.log(`Flushed ${count} memories (access count reset)`);
  });

// =============================================================================
// Setup Commands
// =============================================================================

program
  .command("migrate")
  .description("Apply database schema to Supabase")
  .option("--dry-run", "Print SQL without executing")
  .action(async (options: { dryRun?: boolean }) => {
    if (options.dryRun) {
      console.log(getMigrationSQL());
      return;
    }

    console.log("Applying Recall schema to Supabase...\n");

    const success = await migrate();
    if (success) {
      console.log("Schema applied successfully!");
      console.log("\nRecall is ready to use. Try:");
      console.log("  npx recall add note '{\"content\": \"Test memory\"}'");
      console.log("  npx recall search \"test\"");
      console.log("  npx recall context");
    } else {
      console.log("\nTo complete setup:");
      console.log("1. Open your Supabase project's SQL Editor");
      console.log("2. Copy the contents of recall-migration.sql");
      console.log("3. Run the SQL");
    }
  });

// =============================================================================
// Run
// =============================================================================

program.parse();
