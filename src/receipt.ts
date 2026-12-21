import { byteLimit, checkedArtifact, compiler, hash } from "./rattle";

// Accept either the runner's MYC1 record or a raw .so downloaded by the user.
export async function matchReceipt(
  expected: unknown,
  source: Uint8Array,
  artifact: Uint8Array,
) {
  if (!expected || typeof expected !== "object")
    throw Error("Expected a JSON record.");
  const r = expected as Record<string, unknown>;
  const rule = r.check;
  if (
    r.compiler !== compiler ||
    (rule !== "floor" && rule !== "ceil" && rule !== "build") ||
    typeof r.sourceHash !== "string" ||
    typeof r.digest !== "string"
  ) {
    throw Error("Invalid or unsupported receipt metadata.");
  }
  if (
    !source.length ||
    source.length > byteLimit ||
    artifact.length > byteLimit * 2 + 100
  )
    throw Error("Invalid source or artifact size.");
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const text = decoder.decode(source);
  let hex: string;
  if (artifact[0] === 0x7f) {
    hex = Buffer.from(artifact).toString("hex");
  } else {
    const fields = decoder
      .decode(artifact)
      .trim()
      .match(/^MYC1 ([a-f0-9]{40}) (floor|ceil|build) ([0-9a-f]+)$/);
    if (!fields || fields[1] !== compiler || fields[2] !== rule)
      throw Error("Runner metadata mismatch.");
    hex = fields[3]!;
  }
  if ((await hash(source)) !== r.sourceHash)
    throw Error("Source hash mismatch.");
  const bytes = await checkedArtifact(
    { tool: compiler, rule, sourceHash: r.sourceHash, digest: r.digest, hex },
    text,
    rule,
  );
  return { status: "hash-match", bytes: bytes.length, digest: r.digest };
}
