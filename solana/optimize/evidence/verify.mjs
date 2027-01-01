import { readFileSync } from "node:fs";
import { join } from "node:path";

export function verify(dir, files) {
  for (const [name, text] of Object.entries(files)) {
    const path = join(dir, name);
    if (!readFileSync(path).equals(Buffer.from(text)))
      throw Error("Report does not match a fresh replay: " + name);
  }
}
