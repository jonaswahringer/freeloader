import { z } from "zod";

/**
 * What the apps and the AI relay say to each other: one `POST /ask` with an
 * `AskRequest`, answered by a stream of `AskEvent`s. Closing the connection
 * cancels the question.
 */
export const askRequestSchema = z.strictObject({
  prompt: z.string().min(1),
  /** Replaces Claude Code's own instructions, which are about programming. */
  system: z.string().min(1).optional(),
  model: z.enum(["haiku", "sonnet", "opus"]),
  effort: z.enum(["low", "medium", "high"]).optional(),
  /** A reader is waiting for an interactive answer. It goes ahead of background work. */
  priority: z.enum(["interactive", "background"]),
  /** Keep the conversation, so that a later question can name it in `resume`. */
  keepSession: z.boolean().optional(),
  resume: z.uuid().optional(),
  /** JSON Schema for the answer. The result is then in `output`. */
  schema: z.record(z.string(), z.unknown()).optional(),
  timeoutSeconds: z.number().int().min(1).max(1800).optional(),
});

export const askErrorCodes = [
  "invalid",      // the request does not match the protocol
  "busy",         // too many questions are waiting
  "unavailable",  // the claude command is not installed
  "signed-out",   // claude needs a login on the relay's machine
  "limit",        // the subscription's allowance is used up
  "timeout",
  "failed",
] as const;

export const askEventSchema = z.discriminatedUnion("type", [
  /** Sent while all slots are taken; `ahead` questions come first. */
  z.object({ type: z.literal("queued"), ahead: z.number().int().min(0) }),
  z.object({ type: z.literal("started") }),
  /** The next piece of the answer. */
  z.object({ type: z.literal("text"), text: z.string() }),
  /** Always last when it worked. `text` is the whole answer. */
  z.object({ type: z.literal("done"), text: z.string(), sessionId: z.string().optional(), output: z.unknown().optional(), durationMs: z.number() }),
  /** Always last when it did not. */
  z.object({ type: z.literal("error"), code: z.enum(askErrorCodes), message: z.string() }),
]);

export const relayHealthSchema = z.object({
  claude: z.enum(["available", "missing"]),
  running: z.number().int(),
  waiting: z.number().int(),
});

export type AskRequest = z.infer<typeof askRequestSchema>;
export type AskEvent = z.infer<typeof askEventSchema>;
export type AskErrorCode = (typeof askErrorCodes)[number];
export type RelayHealth = z.infer<typeof relayHealthSchema>;

export function encodeEvent(event: AskEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

/** Turns the relay's stream back into events, however the network cuts it up. */
export class EventDecoder {
  #rest = "";

  push(chunk: string): AskEvent[] {
    const parts = (this.#rest + chunk).split("\n\n");
    this.#rest = parts.pop()!;
    return parts.flatMap((part) => {
      const data = part.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
      return data ? [askEventSchema.parse(JSON.parse(data))] : [];
    });
  }
}
