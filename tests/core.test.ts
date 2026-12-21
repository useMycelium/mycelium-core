import { readFileSync } from "node:fs";
import { test, expect } from "bun:test";
import { verify } from "../src/run";
import { lowerComparison, lowerRustToLean } from "../src/verifier";
import { compiler, hash } from "../src/rattle";
import { matchReceipt } from "../src/receipt";
const example = (name: string) =>
  readFileSync(new URL("../examples/" + name, import.meta.url), "utf8");
const before = example("before.rs");
const regression = example("regression.rs");
const refactor = example("refactor.rs");
const identity = lowerRustToLean(example("identity.rs"));
test("comparison rejects a changed input domain", () => {
  expect(() =>
    lowerComparison(before, regression.replace("1000000", "100")),
  ).toThrow(/domain/);
});
test("rejects a missing Lean toolchain", () => {
  expect(() => verify(identity, "/missing-lean-test/binary")).toThrow(/4.14.0/);
});
test("build example is tied to the source bytes and pinned compiler", async () => {
  const spec = JSON.parse(example("fee.expected.json"));
  expect(spec.compiler).toBe(compiler);
  expect(await hash(new TextEncoder().encode(example("fee.rt")))).toBe(
    spec.sourceHash,
  );
});
test("check raw bytes and runner output against an independent expected record", async () => {
  const source = Buffer.from("sample");
  // Header-shaped fixture for parser tests only.
  const bin = Buffer.alloc(64);
  bin.set([127, 69, 76, 70, 2, 1, 1]);
  bin.set([3, 0, 247, 0], 16);
  bin[48] = 3;
  const r = {
    compiler,
    check: "floor",
    sourceHash: await hash(source),
    digest: await hash(bin),
  };
  const encode = (mode: string) =>
    Buffer.from(
      "MYC1 " + compiler + " " + mode + " " + bin.toString("hex") + "\n",
    );
  expect((await matchReceipt(r, source, bin)).status).toBe("hash-match");
  expect((await matchReceipt(r, source, encode("floor"))).bytes).toBe(64);
  await expect(matchReceipt(r, source, encode("ceil"))).rejects.toThrow(
    /metadata/,
  );
  await expect(matchReceipt(r, Buffer.from("other"), bin)).rejects.toThrow(
    /Source/,
  );
  bin[62] = 55;
  await expect(matchReceipt(r, source, bin)).rejects.toThrow(/changed/);
});
const integration =
  process.env.MYCELIUM_REQUIRE_LEAN === "1" ? test : test.skip;
integration(
  "finds a fee regression",
  () => {
    const r = verify(lowerComparison(before, regression));
    expect(r.status).toBe("counterexample");
    expect(r.detail).toContain("amount=334 -> result=before=1, after=0");
  },
  100000,
);
integration(
  "proves an equivalent fee rewrite",
  () => {
    expect(verify(lowerComparison(before, refactor)).status).toBe(
      "proved-model",
    );
  },
  100000,
);
integration(
  "proves an annotated identity",
  () => {
    expect(verify(identity).status).toBe("proved-model");
  },
  100000,
);
integration(
  "never accepts an empty input domain as a successful proof",
  () => {
    const empty = before.replace("amount <= 1000000", "amount < 0");
    expect(verify(lowerComparison(empty, empty)).status).toBe("empty-domain");
  },
  100000,
);
