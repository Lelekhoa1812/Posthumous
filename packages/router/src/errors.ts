import { redact } from "./redact.js";

export class RouterError extends Error {
  constructor(message: unknown) {
    super(redact(message));
    this.name = "RouterError";
  }
}

export class NotConfigured extends RouterError {
  constructor(message: unknown) {
    super(message);
    this.name = "NotConfigured";
  }
}

export class Exhausted extends RouterError {
  constructor(message: unknown) {
    super(message);
    this.name = "Exhausted";
  }
}

export class SchemaViolation extends RouterError {
  constructor(message: unknown) {
    super(message);
    this.name = "SchemaViolation";
  }
}

export class AllBusy extends Exhausted {
  constructor(message: unknown) {
    super(message);
    this.name = "AllBusy";
  }
}