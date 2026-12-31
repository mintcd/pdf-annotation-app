import { defineSchema, Type } from '@mintcd/sync-engine/schema';
import { defineSyncConfig } from '@mintcd/sync-engine';

export const schema = defineSchema({
  Document: {
    sourceKey: Type.String,
    sourceType: Type.String,
    sourceUrl: Type.String,
    fileName: Type.String,
    title: Type.String,
    createdAt: Type.String,
    updatedAt: Type.String,
  },
  Annotation: {
    document: 'Document',
    pageIndex: Type.Int,
    text: Type.String,
    color: Type.String,
    comment: Type.String,
    position: Type.String,
    createdAt: Type.String,
    updatedAt: Type.String,
  },
  HighlightColor: {
    semantics: Type.String,
  },
});

export type AppSchema = typeof schema;

export default defineSyncConfig({
  schema,
  framework: 'vinext',
  binding: 'DB',
  endpoint: '/api/sync',
  dbName: 'pdf-annotation',
  replica: 'partial',
  authorizeModule: './authorize.ts',
  sqlOut: 'migrations/0004_sync_v3_initial.sql',
  clientOut: 'lib/sync.ts',
  snapshotPageSize: 50,
});
