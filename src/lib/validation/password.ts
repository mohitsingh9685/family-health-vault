import { z } from "zod";

// bcrypt limits bytes, not JavaScript characters. Reject truncation explicitly.
export const passwordSchema = (minimumLength: number) =>
  z.string().min(minimumLength).max(72).refine(
    (value) => new TextEncoder().encode(value).length <= 72,
    "Password must be at most 72 UTF-8 bytes",
  );
