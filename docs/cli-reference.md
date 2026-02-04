# CLI Reference

Complete reference for the `recall` command-line interface.

## Global Options

```bash
npx recall --version    # Show version
npx recall --help       # Show help
```

## CRUD Commands

### add

Add a new memory record.

```bash
npx recall add <type> '<json>'
```

**Arguments:**
- `type`: Record type (note, decision, preference, etc.)
- `json`: JSON object with data

**Special JSON fields:**
- `weight`: Set importance (1-10), removed from data
- `tags`: Array of tags, removed from data

**Examples:**
```bash
npx recall add note '{"content": "Meeting notes"}'
npx recall add decision '{"topic": "API", "content": "Using REST", "weight": 9}'
npx recall add preference '{"content": "Prefers TypeScript", "tags": ["code"]}'
```

### get

Get a memory by ID.

```bash
npx recall get <id> [--with-links]
```

**Options:**
- `--with-links`: Include linked records in response

**Examples:**
```bash
npx recall get abc123
npx recall get abc123 --with-links
```

### list

List memories by type.

```bash
npx recall list <type> [--filter key=value] [-n limit]
```

**Options:**
- `--filter`: Filter by JSON field value
- `-n, --limit`: Maximum results (default: 100)

**Examples:**
```bash
npx recall list note
npx recall list decision --filter topic=API
npx recall list preference -n 10
```

### update

Update a memory.

```bash
npx recall update <id> '<json>'
```

Updates are merged with existing data. Regenerates embedding.

**Examples:**
```bash
npx recall update abc123 '{"content": "Updated content"}'
npx recall update abc123 '{"status": "done", "tags": ["completed"]}'
```

### delete

Delete a memory.

```bash
npx recall delete <id>
```

## Link Commands

### link

Create a link between memories.

```bash
npx recall link <from> <relation> <to> [--bi]
```

**Options:**
- `--bi`: Make link bidirectional

**Examples:**
```bash
# Directional
npx recall link person123 works_at company456

# Bidirectional
npx recall link doc1 related_to doc2 --bi
```

### unlink

Remove a link.

```bash
npx recall unlink <from> <relation> <to>
```

### linked

Get linked memories.

```bash
npx recall linked <id> [relation] [--dir direction]
```

**Options:**
- `relation`: Filter by relation type
- `--dir`: Direction (outgoing, incoming, both). Default: outgoing

For outgoing direction, bidirectional links from incoming are also included.

**Examples:**
```bash
npx recall linked abc123
npx recall linked person123 works_at
npx recall linked company456 --dir incoming
npx recall linked doc1 --dir both
```

## Search Commands

### search

Search memories using hybrid (semantic + keyword) search.

```bash
npx recall search <query> [-t type] [-n limit]
```

**Options:**
- `-t, --type`: Filter by record type
- `-n, --limit`: Maximum results (default: 10)

**Examples:**
```bash
npx recall search "database decision"
npx recall search "API design" -t decision
npx recall search "Jane" -n 20
```

**Output:**
```
[0.847] decision: Database Choice
         Using Supabase for database...

[0.634] note: Database notes
         Compared PostgreSQL and MongoDB...

2 results
```

### context

Get startup context (most relevant memories).

```bash
npx recall context [-n limit] [-t types]
```

**Options:**
- `-n, --limit`: Maximum results (default: 20)
- `-t, --types`: Comma-separated type filter

**Examples:**
```bash
npx recall context
npx recall context -n 10
npx recall context -t decision,preference
```

**Output:**
```
Startup Context (by relevance):

[0.823] preference: Code style
         weight=9, accesses=15
         Prefers TypeScript...

[0.756] decision: API Architecture
         weight=8, accesses=7
         Using REST not GraphQL...

20 memories
```

## Relevance Commands

### weight

Set importance weight.

```bash
npx recall weight <id> <value>
```

**Arguments:**
- `id`: Record ID
- `value`: Weight 1-10 (1=low, 5=default, 10=critical)

**Examples:**
```bash
npx recall weight abc123 9    # Mark as important
npx recall weight abc123 3    # Let it fade
```

### archive

Archive memories (exclude from context).

```bash
npx recall archive <id...>
```

Archived memories are still searchable but won't appear in `context`.

**Examples:**
```bash
npx recall archive abc123
npx recall archive id1 id2 id3
```

### unarchive

Restore archived memories.

```bash
npx recall unarchive <id...>
```

### flush

Reset access count (let relevance decay naturally).

```bash
npx recall flush <id...>
```

Use when something was over-accessed temporarily.

## Setup Commands

### migrate

Apply database schema to Supabase.

```bash
npx recall migrate [--dry-run]
```

**Options:**
- `--dry-run`: Print SQL without executing

If migration fails, SQL is saved to `recall-migration.sql` for manual execution.

## Exit Codes

- `0`: Success
- `1`: Error (invalid arguments, not found, operation failed)

## Environment Variables

Required:
- `SUPABASE_URL`: Your Supabase project URL
- `SUPABASE_SERVICE_KEY`: Service role key (or `SUPABASE_ANON_KEY`)

Optional:
- `OPENAI_API_KEY`: For semantic search embeddings

## Tips

### JSON with Special Characters

Use single quotes around JSON and double quotes inside:
```bash
npx recall add note '{"content": "He said \"hello\""}'
```

### Piping Output

```bash
npx recall search "query" | jq '.[] | .data.content'
npx recall list note | jq 'length'
```

### Scripting

```bash
# Add and capture ID
ID=$(npx recall add note '{"content": "test"}' | grep "ID:" | cut -d' ' -f2)
echo "Created: $ID"

# Archive old items
npx recall list note | jq -r '.[].id' | xargs npx recall archive
```
