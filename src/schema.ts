/**
 * Recall Database Schema
 *
 * Simplified schema with just two tables:
 * - recall_records: All memories
 * - recall_links: Relationships between records
 */

export const SCHEMA_VERSION = "1.0.0";

export const SCHEMA_SQL = `
-- =============================================================================
-- Recall: Memory System for AI Agents
-- Version: ${SCHEMA_VERSION}
-- =============================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- =============================================================================
-- RECORDS: All memories
-- =============================================================================

CREATE TABLE IF NOT EXISTS recall_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    type TEXT NOT NULL,                    -- user-defined (note, decision, preference, etc.)
    data JSONB NOT NULL,                   -- flexible structure
    tags TEXT[],
    embedding vector(1536),
    searchable_text TEXT,
    searchable tsvector GENERATED ALWAYS AS (
        to_tsvector('english', COALESCE(searchable_text, ''))
    ) STORED,

    -- Relevance scoring
    weight INTEGER NOT NULL DEFAULT 5 CHECK (weight BETWEEN 1 AND 10),
    access_count INTEGER NOT NULL DEFAULT 0,
    last_accessed_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- LINKS: Relationships between records
-- =============================================================================

CREATE TABLE IF NOT EXISTS recall_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    from_id UUID NOT NULL REFERENCES recall_records(id) ON DELETE CASCADE,
    to_id UUID NOT NULL REFERENCES recall_records(id) ON DELETE CASCADE,
    relation TEXT NOT NULL,
    bidirectional BOOLEAN NOT NULL DEFAULT false,    -- true = traversable both ways
    metadata JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(from_id, to_id, relation)
);

-- =============================================================================
-- INDEXES
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_recall_records_type ON recall_records(type);
CREATE INDEX IF NOT EXISTS idx_recall_records_tags ON recall_records USING GIN(tags);
CREATE INDEX IF NOT EXISTS idx_recall_records_data ON recall_records USING GIN(data);
CREATE INDEX IF NOT EXISTS idx_recall_records_searchable ON recall_records USING GIN(searchable);
CREATE INDEX IF NOT EXISTS idx_recall_records_status ON recall_records(status);
CREATE INDEX IF NOT EXISTS idx_recall_records_relevance ON recall_records(
    status, weight DESC, access_count DESC, last_accessed_at DESC NULLS LAST
);

CREATE INDEX IF NOT EXISTS idx_recall_links_from ON recall_links(from_id);
CREATE INDEX IF NOT EXISTS idx_recall_links_to ON recall_links(to_id);
CREATE INDEX IF NOT EXISTS idx_recall_links_relation ON recall_links(relation);
CREATE INDEX IF NOT EXISTS idx_recall_links_from_relation ON recall_links(from_id, relation);
CREATE INDEX IF NOT EXISTS idx_recall_links_to_relation ON recall_links(to_id, relation);
CREATE INDEX IF NOT EXISTS idx_recall_links_bidirectional ON recall_links(bidirectional) WHERE bidirectional = true;

-- =============================================================================
-- SCHEMA METADATA
-- =============================================================================

CREATE TABLE IF NOT EXISTS recall_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO recall_meta (key, value) VALUES ('version', '${SCHEMA_VERSION}')
ON CONFLICT (key) DO UPDATE SET value = '${SCHEMA_VERSION}', updated_at = NOW();
`;

// Vector index (created separately)
export const VECTOR_INDEX_SQL = `
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'idx_recall_records_embedding') THEN
        CREATE INDEX idx_recall_records_embedding ON recall_records USING hnsw(embedding vector_cosine_ops);
    END IF;
END $$;
`;

export const FUNCTIONS_SQL = `
-- =============================================================================
-- HYBRID SEARCH
-- Combines semantic similarity with full-text search using RRF
-- =============================================================================

CREATE OR REPLACE FUNCTION recall_hybrid_search(
    query_text TEXT,
    query_embedding vector(1536),
    match_count INT DEFAULT 10,
    filter_type TEXT DEFAULT NULL,
    full_text_weight FLOAT DEFAULT 0.3,
    semantic_weight FLOAT DEFAULT 0.7,
    rrf_k INT DEFAULT 50,
    include_archived BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
    id UUID,
    type TEXT,
    data JSONB,
    tags TEXT[],
    fts_rank FLOAT,
    semantic_rank FLOAT,
    combined_score FLOAT
)
LANGUAGE plpgsql
AS $$
BEGIN
    RETURN QUERY
    WITH fts_results AS (
        SELECT
            r.id,
            ROW_NUMBER() OVER (ORDER BY ts_rank_cd(r.searchable, websearch_to_tsquery('english', query_text)) DESC) AS rank
        FROM recall_records r
        WHERE r.searchable @@ websearch_to_tsquery('english', query_text)
        AND (filter_type IS NULL OR r.type = filter_type)
        AND (include_archived OR r.status = 'active')
        LIMIT match_count * 2
    ),
    semantic_results AS (
        SELECT
            r.id,
            ROW_NUMBER() OVER (ORDER BY r.embedding <=> query_embedding) AS rank
        FROM recall_records r
        WHERE r.embedding IS NOT NULL
        AND (filter_type IS NULL OR r.type = filter_type)
        AND (include_archived OR r.status = 'active')
        ORDER BY r.embedding <=> query_embedding
        LIMIT match_count * 2
    ),
    combined AS (
        SELECT
            COALESCE(fts.id, sem.id) AS id,
            COALESCE(1.0 / (rrf_k + fts.rank), 0.0) AS fts_score,
            COALESCE(1.0 / (rrf_k + sem.rank), 0.0) AS sem_score
        FROM fts_results fts
        FULL OUTER JOIN semantic_results sem ON fts.id = sem.id
    )
    SELECT
        r.id,
        r.type,
        r.data,
        r.tags,
        c.fts_score::FLOAT AS fts_rank,
        c.sem_score::FLOAT AS semantic_rank,
        (c.fts_score * full_text_weight + c.sem_score * semantic_weight)::FLOAT AS combined_score
    FROM combined c
    JOIN recall_records r ON r.id = c.id
    ORDER BY (c.fts_score * full_text_weight + c.sem_score * semantic_weight) DESC
    LIMIT match_count;
END;
$$;

-- =============================================================================
-- RELEVANCE SCORING
-- Combines: weight (40%), access frequency (30%), recency (30%)
-- =============================================================================

CREATE OR REPLACE FUNCTION recall_calculate_relevance(
    p_weight INTEGER,
    p_access_count INTEGER,
    p_last_accessed_at TIMESTAMPTZ,
    p_created_at TIMESTAMPTZ,
    max_access_count INTEGER DEFAULT 100
)
RETURNS FLOAT
LANGUAGE plpgsql
AS $$
DECLARE
    weight_score FLOAT;
    access_score FLOAT;
    recency_score FLOAT;
    days_since_access FLOAT;
BEGIN
    -- Normalize weight to 0-1 (weight is 1-10)
    weight_score := (p_weight - 1) / 9.0;

    -- Normalize access count to 0-1 (capped at max_access_count)
    access_score := LEAST(p_access_count::FLOAT / max_access_count, 1.0);

    -- Calculate recency score (1.0 for today, decays over 30 days to 0.1)
    IF p_last_accessed_at IS NOT NULL THEN
        days_since_access := EXTRACT(EPOCH FROM (NOW() - p_last_accessed_at)) / 86400.0;
        recency_score := GREATEST(1.0 - (days_since_access / 30.0) * 0.9, 0.1);
    ELSE
        -- Never accessed, use created_at with lower base score
        days_since_access := EXTRACT(EPOCH FROM (NOW() - p_created_at)) / 86400.0;
        recency_score := GREATEST(0.5 - (days_since_access / 60.0) * 0.4, 0.1);
    END IF;

    -- Combine scores: weight 40%, access 30%, recency 30%
    RETURN (weight_score * 0.4) + (access_score * 0.3) + (recency_score * 0.3);
END;
$$;

-- =============================================================================
-- CONTEXT: Get most relevant records for startup
-- =============================================================================

CREATE OR REPLACE FUNCTION recall_get_context(
    match_count INT DEFAULT 20,
    filter_types TEXT[] DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    type TEXT,
    data JSONB,
    tags TEXT[],
    weight INTEGER,
    access_count INTEGER,
    relevance_score FLOAT
)
LANGUAGE plpgsql
AS $$
BEGIN
    RETURN QUERY
    SELECT
        r.id,
        r.type,
        r.data,
        r.tags,
        r.weight,
        r.access_count,
        recall_calculate_relevance(r.weight, r.access_count, r.last_accessed_at, r.created_at)::FLOAT AS relevance_score
    FROM recall_records r
    WHERE r.status = 'active'
    AND (filter_types IS NULL OR r.type = ANY(filter_types))
    ORDER BY recall_calculate_relevance(r.weight, r.access_count, r.last_accessed_at, r.created_at) DESC
    LIMIT match_count;
END;
$$;

-- =============================================================================
-- ACCESS TRACKING
-- =============================================================================

CREATE OR REPLACE FUNCTION recall_increment_access(record_ids UUID[])
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    UPDATE recall_records
    SET
        access_count = access_count + 1,
        last_accessed_at = NOW()
    WHERE id = ANY(record_ids);
END;
$$;

-- =============================================================================
-- ARCHIVE / UNARCHIVE
-- =============================================================================

CREATE OR REPLACE FUNCTION recall_archive(record_ids UUID[])
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    affected INTEGER;
BEGIN
    UPDATE recall_records
    SET status = 'archived', updated_at = NOW()
    WHERE id = ANY(record_ids) AND status = 'active';
    GET DIAGNOSTICS affected = ROW_COUNT;
    RETURN affected;
END;
$$;

CREATE OR REPLACE FUNCTION recall_unarchive(record_ids UUID[])
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    affected INTEGER;
BEGIN
    UPDATE recall_records
    SET status = 'active', updated_at = NOW()
    WHERE id = ANY(record_ids) AND status = 'archived';
    GET DIAGNOSTICS affected = ROW_COUNT;
    RETURN affected;
END;
$$;

-- =============================================================================
-- FLUSH: Reset access count
-- =============================================================================

CREATE OR REPLACE FUNCTION recall_flush(record_ids UUID[])
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    affected INTEGER;
BEGIN
    UPDATE recall_records
    SET
        access_count = 0,
        last_accessed_at = NULL,
        updated_at = NOW()
    WHERE id = ANY(record_ids);
    GET DIAGNOSTICS affected = ROW_COUNT;
    RETURN affected;
END;
$$;

-- =============================================================================
-- GRAPH TRAVERSAL
-- Respects bidirectional flag
-- =============================================================================

CREATE OR REPLACE FUNCTION recall_get_record_with_links(record_id UUID)
RETURNS JSONB
LANGUAGE sql
AS $$
    SELECT jsonb_build_object(
        'id', r.id,
        'type', r.type,
        'data', r.data,
        'tags', r.tags,
        'weight', r.weight,
        'access_count', r.access_count,
        'status', r.status,
        'created_at', r.created_at,
        'updated_at', r.updated_at,
        'outgoing', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'relation', l.relation,
                'bidirectional', l.bidirectional,
                'metadata', l.metadata,
                'record', jsonb_build_object(
                    'id', linked.id,
                    'type', linked.type,
                    'data', linked.data
                )
            ))
            FROM recall_links l
            JOIN recall_records linked ON linked.id = l.to_id
            WHERE l.from_id = r.id
        ), '[]'::jsonb),
        'incoming', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'relation', l.relation,
                'bidirectional', l.bidirectional,
                'metadata', l.metadata,
                'record', jsonb_build_object(
                    'id', linked.id,
                    'type', linked.type,
                    'data', linked.data
                )
            ))
            FROM recall_links l
            JOIN recall_records linked ON linked.id = l.from_id
            WHERE l.to_id = r.id
        ), '[]'::jsonb)
    )
    FROM recall_records r
    WHERE r.id = record_id;
$$;

CREATE OR REPLACE FUNCTION recall_get_linked(
    record_id UUID,
    relation_type TEXT DEFAULT NULL,
    direction TEXT DEFAULT 'outgoing'
)
RETURNS TABLE (
    id UUID,
    type TEXT,
    data JSONB,
    relation TEXT,
    bidirectional BOOLEAN,
    link_metadata JSONB
)
LANGUAGE sql
AS $$
    -- Outgoing links (from this record to others)
    SELECT
        r.id,
        r.type,
        r.data,
        l.relation,
        l.bidirectional,
        l.metadata
    FROM recall_links l
    JOIN recall_records r ON r.id = l.to_id
    WHERE l.from_id = record_id
    AND (relation_type IS NULL OR l.relation = relation_type)
    AND (direction = 'outgoing' OR direction = 'both')

    UNION ALL

    -- Incoming links (from others to this record)
    -- Only include if bidirectional=true OR direction includes incoming
    SELECT
        r.id,
        r.type,
        r.data,
        l.relation,
        l.bidirectional,
        l.metadata
    FROM recall_links l
    JOIN recall_records r ON r.id = l.from_id
    WHERE l.to_id = record_id
    AND (relation_type IS NULL OR l.relation = relation_type)
    AND (
        direction = 'incoming'
        OR direction = 'both'
        OR l.bidirectional = true
    );
$$;

-- =============================================================================
-- LINK OPERATIONS
-- =============================================================================

CREATE OR REPLACE FUNCTION recall_create_link(
    from_record_id UUID,
    to_record_id UUID,
    relation_type TEXT,
    is_bidirectional BOOLEAN DEFAULT false,
    link_metadata JSONB DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
AS $$
DECLARE
    link_id UUID;
BEGIN
    INSERT INTO recall_links (from_id, to_id, relation, bidirectional, metadata)
    VALUES (from_record_id, to_record_id, relation_type, is_bidirectional, link_metadata)
    ON CONFLICT (from_id, to_id, relation) DO UPDATE
    SET bidirectional = is_bidirectional,
        metadata = COALESCE(link_metadata, recall_links.metadata)
    RETURNING id INTO link_id;
    RETURN link_id;
END;
$$;

CREATE OR REPLACE FUNCTION recall_remove_link(
    from_record_id UUID,
    to_record_id UUID,
    relation_type TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
BEGIN
    DELETE FROM recall_links
    WHERE from_id = from_record_id
    AND to_id = to_record_id
    AND relation = relation_type;
    RETURN FOUND;
END;
$$;

-- =============================================================================
-- TRIGGERS
-- =============================================================================

CREATE OR REPLACE FUNCTION recall_extract_searchable_text(record_type TEXT, record_data JSONB)
RETURNS TEXT
LANGUAGE plpgsql
AS $$
BEGIN
    -- Generic extraction: concatenate all string values
    RETURN (SELECT string_agg(value::TEXT, ' ')
            FROM jsonb_each_text(record_data)
            WHERE value IS NOT NULL AND value != '');
END;
$$;

CREATE OR REPLACE FUNCTION recall_records_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.searchable_text := recall_extract_searchable_text(NEW.type, NEW.data);
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS recall_records_before_upsert ON recall_records;
CREATE TRIGGER recall_records_before_upsert
BEFORE INSERT OR UPDATE ON recall_records
FOR EACH ROW
EXECUTE FUNCTION recall_records_trigger();
`;

// Full migration SQL (combines schema + vector index + functions)
export function getMigrationSQL(): string {
  return `${SCHEMA_SQL}\n\n${VECTOR_INDEX_SQL}\n\n${FUNCTIONS_SQL}`;
}
