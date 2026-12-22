-- Phase 7: Live Chat (Global lobby + per-table rooms with soft-delete moderation).

CREATE TABLE "ChatMessage" (
    "id" BIGSERIAL NOT NULL,
    "roomKey" TEXT NOT NULL,
    "tableId" UUID,
    "userId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ChatMessage_roomKey_id_idx" ON "ChatMessage"("roomKey", "id");
CREATE INDEX "ChatMessage_userId_createdAt_idx" ON "ChatMessage"("userId", "createdAt");
CREATE INDEX "ChatMessage_tableId_id_idx" ON "ChatMessage"("tableId", "id");

ALTER TABLE "ChatMessage"
  ADD CONSTRAINT "ChatMessage_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ChatMessage"
  ADD CONSTRAINT "ChatMessage_tableId_fkey"
  FOREIGN KEY ("tableId") REFERENCES "Table"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Safety constraints
ALTER TABLE "ChatMessage"
  ADD CONSTRAINT "chat_message_body_length"
  CHECK (char_length("body") >= 1 AND char_length("body") <= 400);

ALTER TABLE "ChatMessage"
  ADD CONSTRAINT "chat_message_room_consistency"
  CHECK (
    ("roomKey" = 'global' AND "tableId" IS NULL)
    OR ("roomKey" LIKE 'table:%' AND "tableId" IS NOT NULL)
  );
