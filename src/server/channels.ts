/**
 * Postgres LISTEN/NOTIFY channels.
 *
 * - `TABLE_EVENTS_CHANNEL`: `recordTableEvent` sends `${tableId}:${eventId}`
 *   inside the same transaction as the event insert.
 * - `CHAT_EVENTS_CHANNEL`: `chat-service` sends `msg:${roomKey}:${id}` or
 *   `del:${roomKey}:${id}` inside the same transaction as the chat write.
 *
 * Kept dependency-free so both Next route bundles and the custom server can
 * import it.
 */
export const TABLE_EVENTS_CHANNEL = "wager_table_events";
export const CHAT_EVENTS_CHANNEL = "wager_chat_events";
