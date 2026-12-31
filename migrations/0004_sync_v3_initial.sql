CREATE TABLE IF NOT EXISTS "__sync_check__" ("ok" INTEGER NOT NULL CHECK ("ok" = 1));

CREATE TABLE IF NOT EXISTS "app_Document" (
  "scope" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "_rev" INTEGER NOT NULL CHECK ("_rev" >= 1 AND "_rev" <= 9007199254740991),
  "sourceKey" TEXT NOT NULL,
  "sourceType" TEXT NOT NULL,
  "sourceUrl" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL,
  PRIMARY KEY ("scope", "id")
);

CREATE TABLE IF NOT EXISTS "app_Annotation" (
  "scope" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "_rev" INTEGER NOT NULL CHECK ("_rev" >= 1 AND "_rev" <= 9007199254740991),
  "document" TEXT NOT NULL,
  "pageIndex" INTEGER NOT NULL CHECK ("pageIndex" >= -9007199254740991 AND "pageIndex" <= 9007199254740991),
  "text" TEXT NOT NULL,
  "color" TEXT NOT NULL,
  "comment" TEXT NOT NULL,
  "position" TEXT NOT NULL,
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL,
  PRIMARY KEY ("scope", "id"),
  FOREIGN KEY ("scope", "document") REFERENCES "app_Document" ("scope", "id") DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS "app_HighlightColor" (
  "scope" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "_rev" INTEGER NOT NULL CHECK ("_rev" >= 1 AND "_rev" <= 9007199254740991),
  "semantics" TEXT NOT NULL,
  PRIMARY KEY ("scope", "id")
);

CREATE TABLE IF NOT EXISTS "sync_state" (
  "scope" TEXT NOT NULL,
  "lastSeq" INTEGER NOT NULL CHECK ("lastSeq" >= 0 AND "lastSeq" <= 9007199254740991),
  "minRetainedSeq" INTEGER NOT NULL CHECK ("minRetainedSeq" >= 0 AND "minRetainedSeq" <= 9007199254740991),
  PRIMARY KEY ("scope")
);

CREATE TABLE IF NOT EXISTS "sync_auth" (
  "scope" TEXT NOT NULL,
  "replica" TEXT NOT NULL,
  "issuer" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "minRetainedOriginSeq" INTEGER NOT NULL CHECK ("minRetainedOriginSeq" >= 0 AND "minRetainedOriginSeq" <= 9007199254740991),
  PRIMARY KEY ("scope", "replica"),
  CHECK ("state" IN ('active', 'revoked'))
);

CREATE TABLE IF NOT EXISTS "sync_log" (
  "scope" TEXT NOT NULL,
  "seq" INTEGER NOT NULL CHECK ("seq" >= 1 AND "seq" <= 9007199254740991),
  "origin" TEXT NOT NULL,
  "originSeq" INTEGER NOT NULL CHECK ("originSeq" >= 1 AND "originSeq" <= 9007199254740991),
  "txId" TEXT NOT NULL,
  "digest" BLOB NOT NULL,
  PRIMARY KEY ("scope", "seq")
);

CREATE UNIQUE INDEX IF NOT EXISTS "sync_by_tx" ON "sync_log" ("scope", "origin", "txId");

CREATE TABLE IF NOT EXISTS "sync_change" (
  "scope" TEXT NOT NULL,
  "seq" INTEGER NOT NULL CHECK ("seq" >= 1 AND "seq" <= 9007199254740991),
  "position" INTEGER NOT NULL CHECK ("position" >= 0 AND "position" <= 9007199254740991),
  "entity" TEXT NOT NULL,
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "beforePayload" BLOB,
  "afterPayload" BLOB,
  PRIMARY KEY ("scope", "seq", "position"),
  FOREIGN KEY ("scope", "seq") REFERENCES "sync_log" ("scope", "seq") DEFERRABLE INITIALLY DEFERRED,
  CHECK ("kind" IN ('insert', 'update', 'delete')),
  CHECK (("kind" IN ('update', 'delete') AND "beforePayload" IS NOT NULL) OR ("kind" NOT IN ('update', 'delete') AND "beforePayload" IS NULL)),
  CHECK (("kind" IN ('insert', 'update') AND "afterPayload" IS NOT NULL) OR ("kind" NOT IN ('insert', 'update') AND "afterPayload" IS NULL))
);
