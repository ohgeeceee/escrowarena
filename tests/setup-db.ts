import { afterAll } from "vitest";
import { prisma } from "@/server/db";

/**
 * Each test file runs in its own fork (isolate: true, fileParallelism: false).
 * Closing the pg pool when the file finishes lets the worker exit promptly.
 */
afterAll(async () => {
  await prisma.$disconnect();
});
