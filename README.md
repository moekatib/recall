# Recall

A simple, graph-based memory system for AI agents. Backed by Supabase with hybrid search and relevance scoring.

## Why Recall?

AI agents need persistent memory. Recall provides:

- **Simple schema**: Just two tables (records + links), not 10+
- **Hybrid search**: Semantic + keyword search with automatic ranking
- **Relevance scoring**: Important things surface, old things fade
- **Graph relationships**: Link related memories together
- **Works anywhere**: CLI, TypeScript, or AI agent skills

## Quick Start

```bash
# Install
npm install recall-memory

# Configure (create .env)
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_KEY=your-service-key
OPENAI_API_KEY=your-openai-key  # Optional, for semantic search

# Apply schema
npx recall migrate

# Start using
npx recall add note '{"content": "My first memory"}'
npx recall search "first"
npx recall context
```

## Core Concepts

### Records

All memories are stored as records with flexible JSON data:

```bash
npx recall add decision '{"topic": "Database", "content": "Using Supabase because..."}'
npx recall add preference '{"content": "Prefers TypeScript", "weight": 8}'
npx recall add note '{"content": "Meeting notes from today"}'
```

Types are user-defined. Common ones: `note`, `decision`, `preference`, `insight`, `context`.

### Relevance

Every record has a relevance score combining:
- **Weight (40%)**: Explicit importance (1-10)
- **Access frequency (30%)**: How often it's retrieved
- **Recency (30%)**: How recently accessed

```bash
# Set importance
npx recall weight <id> 9

# Archive when done
npx recall archive <id>

# Reset access count
npx recall flush <id>
```

### Links

Connect related memories:

```bash
# Bidirectional (A related_to B = B related_to A)
npx recall link <id1> related_to <id2> --bi

# Directional (A supersedes B, but not reverse)
npx recall link <new_id> supersedes <old_id>
```

### Search

Hybrid search combines semantic similarity with keyword matching:

```bash
npx recall search "database decision"    # Finds conceptually related content
npx recall search "API" -t decision      # Filter by type
npx recall context                       # Get most relevant for startup
```

## CLI Reference

```bash
# CRUD
npx recall add <type> '<json>'           # Add memory
npx recall get <id> [--with-links]       # Get by ID
npx recall list <type>                   # List by type
npx recall update <id> '<json>'          # Update
npx recall delete <id>                   # Delete

# Search
npx recall search <query> [-t type] [-n limit]
npx recall context [-n limit] [-t types]

# Links
npx recall link <from> <relation> <to> [--bi]
npx recall unlink <from> <relation> <to>
npx recall linked <id> [relation]

# Relevance
npx recall weight <id> <1-10>            # Set importance
npx recall archive <id>                  # Exclude from context
npx recall unarchive <id>                # Restore
npx recall flush <id>                    # Reset access count

# Setup
npx recall migrate                       # Apply schema
npx recall migrate --dry-run             # Print SQL only
```

## TypeScript API

```typescript
import {
  add,
  get,
  search,
  context,
  link,
  archive,
  weight,
} from 'recall-memory';

// Add a memory
const record = await add('decision', {
  topic: 'API Design',
  content: 'Using REST because...',
}, { weight: 9 });

// Search
const results = await search('API design', { limit: 5 });

// Get startup context
const relevant = await context({ limit: 20 });

// Link memories
await link(record.id, otherId, 'related_to', { bidirectional: true });

// Manage relevance
await weight(record.id, 10);
await archive([oldId]);
```

## For Claude Code Users

Copy the `skills/` folder to `.claude/skills/recall/` to get:

- `/recall-setup` - Guided setup
- `/remember` - Save memories
- `/search` - Search memories
- `/context` - Get startup context

Add to your `CLAUDE.md`:

```markdown
## Memory

Run at session start:
\`\`\`bash
npx recall context
\`\`\`

Save important information:
\`\`\`bash
npx recall add <type> '{"content": "..."}'
\`\`\`
```

## Requirements

- Node.js 18+
- Supabase project with pgvector extension
- OpenAI API key (optional, for semantic search)

## License

MIT
