-- Add format and R2 blob metadata columns to documents for HTML/MHTML support

ALTER TABLE documents ADD COLUMN format TEXT NOT NULL DEFAULT 'markdown';
ALTER TABLE documents ADD COLUMN blob_key TEXT;
ALTER TABLE documents ADD COLUMN content_type TEXT;
ALTER TABLE documents ADD COLUMN byte_size INTEGER;
