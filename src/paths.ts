const SEGMENT = /^[A-Za-z0-9_.-]+$/;

/**
 * Checks a path parameter that may contain "/" (e.g. the journal path `theses/<id>`) and returns it
 * unchanged ("/" is not escaped). Each segment may only use letters, digits, `_`, `-` and `.`;
 * empty, `.` and `..` segments are rejected, so the request can never leave its endpoint.
 * @internal
 */
export function wildcardPath(value: string): string {
  if (typeof value !== "string" || value.length < 1 || value.length > 256) {
    throw new TypeError(`invalid path ${JSON.stringify(value)}: must be a string of 1-256 characters`);
  }
  for (const seg of value.split("/")) {
    if (seg === "" || seg === "." || seg === ".." || !SEGMENT.test(seg)) {
      throw new TypeError(
        `invalid path ${JSON.stringify(value)}: use segments of letters, digits, '_', '-', '.' separated by '/'`,
      );
    }
  }
  return value;
}
