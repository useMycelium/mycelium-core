import assert from "node:assert/strict";
import { getAddressCodec } from "@solana/kit";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const token = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const codec = getAddressCodec();
// A strict review policy. Duplicate configured keys are ambiguous for quorum review.
export function parseMultisig(account) {
  assert.equal(account.owner, token, "Expected SPL Token owner");
  assert.equal(account.executable, false);
  assert.equal(typeof account.hex, "string");
  assert.match(account.hex, /^[a-fA-F0-9]{710}$/, "Expected 355 bytes");
  const data = Buffer.from(account.hex, "hex");
  const [m, n, initialized] = data;
  assert.equal(initialized, 1, "Uninitialized or malformed multisig");
  assert(1 <= m && m <= n && n <= 11, "Invalid threshold");
  const members = Array.from({ length: n }, (_, i) =>
    codec.decode(data.subarray(3 + i * 32, 35 + i * 32)),
  );
  assert.equal(new Set(members).size, n, "Duplicate configured member");
  return { m, n, members };
}

export function comparePolicies(a, b) {
  const before = parseMultisig(a),
    after = parseMultisig(b);
  const retained = before.members.filter((k) => after.members.includes(k));
  return {
    before,
    after,
    added: after.members.filter((k) => !before.members.includes(k)),
    removed: before.members.filter((k) => !after.members.includes(k)),
    retained,
    thresholdReduced: after.m < before.m,
    retainedCanAuthorize: retained.length >= after.m,
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  assert.equal(
    process.argv.length,
    4,
    "node policy.mjs BEFORE.json AFTER.json",
  );
  console.log(
    JSON.stringify(
      comparePolicies(
        ...process.argv
          .slice(2)
          .map((p) => JSON.parse(readFileSync(p, "utf8"))),
      ),
      null,
      2,
    ),
  );
}
