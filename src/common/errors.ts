/** A readable message from anything thrown, for logs. */
export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
