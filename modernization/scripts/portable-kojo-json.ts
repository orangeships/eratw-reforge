import { readFile } from "node:fs/promises";

// The index, symbol table and small variant catalog are checked in for offline
// development. Keep the timestamp of the last change to each artifact.
// Only compare the first property of the generated JSON envelope.
export async function portableKojoJson(mirror: string, data: { generatedAt: string }, indent?: number): Promise<string> {
  const next = JSON.stringify(data, null, indent) + "\n";
  let previous: string;
  try {
    previous = await readFile(mirror, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return next;
    throw error;
  }
  const timestamp = /^\{\s*"generatedAt":\s*"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z",/;
  return timestamp.test(previous) && previous.replace(timestamp, "") === next.replace(timestamp, "")
    ? previous
    : next;
}
