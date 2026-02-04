# Getting Started with Recall

This guide walks you through setting up Recall from scratch.

## Prerequisites

- **Node.js 18+**: Check with `node --version`
- **Supabase account**: Free tier works fine
- **OpenAI API key** (optional): For semantic search

## Step 1: Create a Supabase Project

1. Go to [supabase.com](https://supabase.com) and sign in
2. Click **New Project**
3. Choose a name and password
4. Wait for the project to be created (~2 minutes)

## Step 2: Enable pgvector

In your Supabase project:

1. Go to **SQL Editor**
2. Run this SQL:

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

This enables the vector similarity search used for semantic matching.

## Step 3: Install Recall

In your project directory:

```bash
npm install recall-memory
```

Or globally:

```bash
npm install -g recall-memory
```

## Step 4: Configure Environment

Create a `.env` file:

```bash
# Required
SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_SERVICE_KEY=eyJhbGci...your-service-role-key

# Optional (for semantic search)
OPENAI_API_KEY=sk-...your-openai-key
```

**Where to find these:**
- `SUPABASE_URL`: Project Settings > API > Project URL
- `SUPABASE_SERVICE_KEY`: Project Settings > API > service_role (secret)
- `OPENAI_API_KEY`: [platform.openai.com/api-keys](https://platform.openai.com/api-keys)

**Important:** Use the service role key, not the anon key. The service key bypasses Row Level Security for full access.

## Step 5: Apply Schema

```bash
npx recall migrate
```

This creates:
- `recall_records` table for all memories
- `recall_links` table for relationships
- All necessary functions and indexes

If migration fails, it saves SQL to `recall-migration.sql`. Run that SQL manually in the Supabase SQL Editor.

## Step 6: Verify Setup

```bash
# Add a test memory
npx recall add note '{"content": "Hello, Recall!"}'

# Search for it
npx recall search "hello"

# Get context
npx recall context
```

You should see your test memory in the results.

## Step 7: Start Using Recall

### Add memories

```bash
# Notes
npx recall add note '{"content": "Meeting with Jane went well"}'

# Decisions with rationale
npx recall add decision '{"topic": "Framework", "content": "Using Next.js because...", "weight": 8}'

# Preferences (high weight to always surface)
npx recall add preference '{"content": "Prefers TypeScript", "weight": 9}'
```

### Search

```bash
npx recall search "Jane"
npx recall search "framework decision" -t decision
```

### Get context at session start

```bash
npx recall context
```

## For AI Agent Integration

If you're using Recall with Claude Code or another AI agent:

1. Copy `skills/` to your project's skill directory
2. Add the CLAUDE.md snippet from the README
3. Run `npx recall context` at session start

## Troubleshooting

### "SUPABASE_URL must be set"

Make sure your `.env` file exists and contains the correct values.

### "Failed to generate embedding"

This is a warning, not an error. Semantic search requires OpenAI. Without it, search falls back to keyword-only mode.

### "relation recall_records does not exist"

Run the migration: `npx recall migrate`

### Migration fails

Copy `recall-migration.sql` and run it directly in Supabase SQL Editor.

## Next Steps

- Read [Concepts](./concepts.md) to understand how Recall works
- See [CLI Reference](./cli-reference.md) for all commands
- Check [Skills Guide](./skills-guide.md) for AI agent integration
