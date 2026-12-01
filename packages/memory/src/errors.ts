/** Domain failure. `message` is a reason code. It never carries story text, quotes or prompts. */
export class MemoryError extends Error {
  readonly code: "invalid" | "not_found" | "forbidden" | "conflict";

  constructor(code: MemoryError["code"], message: string) {
    super(message);
    this.name = "MemoryError";
    this.code = code;
  }
}
