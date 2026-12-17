/** Every error the API returns on purpose. Anything else becomes a logged 500. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) => new AppError(400, "BAD_REQUEST", message, details);
export const unauthorized = (message = "Sign in to continue.") => new AppError(401, "UNAUTHORIZED", message);
export const forbidden = (message = "Your role does not allow this.") => new AppError(403, "FORBIDDEN", message);
export const notFound = (what: string) => new AppError(404, "NOT_FOUND", `${what} not found.`);
export const conflict = (message: string) => new AppError(409, "CONFLICT", message);
export const tooMany = (message: string) => new AppError(429, "RATE_LIMITED", message);
