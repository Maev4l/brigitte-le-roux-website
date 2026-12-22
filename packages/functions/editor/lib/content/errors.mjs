// Refusals carry a code the tools can act on and an English message the assistant reads.
export class EditError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'EditError';
    this.code = code;
    this.details = details;
  }
}
