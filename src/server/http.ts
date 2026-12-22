import type { ZodType } from "zod";
import { AppError, isAppError } from "@/lib/errors";

/** JSON response that survives bigint values (serialized as decimal strings). */
export function json(data: unknown, status = 200): Response {
  const body = JSON.stringify(data, (_key, value) =>
    typeof value === "bigint" ? value.toString() : value,
  );
  return new Response(body, {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export function errorJson(error: unknown): Response {
  if (isAppError(error)) {
    return json({ error: { code: error.code, message: error.message } }, error.status);
  }
  console.error("[api] unhandled error", error);
  return json({ error: { code: "INTERNAL", message: "Internal server error" } }, 500);
}

/** Validates an already-parsed JSON body against a zod schema, or throws a 400. */
export function parseJsonBody<T>(schema: ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      400,
      parsed.error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`).join("; "),
    );
  }
  return parsed.data;
}
