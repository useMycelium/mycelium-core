import { describe, it, expect } from "bun:test";
import {
  auditProof,
  boundaryRows,
  evaluation,
  lowerRustToLean,
} from "../src/verifier";
import { PolicyRejection } from "../src/rust-scalar";

const example = (body: string) => `/// @ensures result == x
fn f(x:u8, y:u8) -> u8 { ${body} }`;
const secret = (body: string) => "/// @secret x\n" + example(body);
const version = "Lean (version 4.14.0, test)";
const target = "/// @requires x == 1\n/// @requires y == 2\n" + example("x");

describe("translation and policy", () => {
  it.each([
    "fn f(x:u64)->usize { x }",
    "fn f(x:usize)->u64 { let v:u64 = x; v }",
    "fn f(x:usize)->usize { x + 1u64 }",
    "fn f(x:u64)->u64 { x.wrapping_add(1usize) }",
    "fn f(x:usize)->usize { if x == 0 { x } else { 1u64 } }",
    "fn f(x:u64)->u64 { let mut y = x; y = 0usize; y }",
  ])("preserves the Rust type in %s", (code) => {
    expect(() => lowerRustToLean("/// @ensures true\n" + code)).toThrow(
      /usize and u64/,
    );
  });
  it("checks contract types even when the return expression is cast", () => {
    expect(() =>
      lowerRustToLean(
        "/// @ensures result == x\nfn f(x:usize)->u64 { x as u64 }",
      ),
    ).toThrow(/usize and u64/);
  });
  it("keeps bindings and updates in order", () => {
    const model = lowerRustToLean(
      example("let mut a = x; a = a.wrapping_add(1); a"),
    );
    expect(model.body).toContain("let v1 := (v0 + (BitVec.ofNat 8 1))");
    expect(
      lowerRustToLean(example("let a=x; if a==0 {return 1;} a")).body,
    ).toContain("then (BitVec.ofNat 8 1)");
    expect(lowerRustToLean(example("x ^\ny")).body).toBe("(p0 ^^^ p1)");
  });
  it("preserves operator grouping and nested shifts", () => {
    expect(lowerRustToLean(example("x.wrapping_mul(y + x)")).body).toBe(
      "(p0 * (p1 + p0))",
    );
    expect(lowerRustToLean(example("x.wrapping_add(y >> 1)")).body).toBe(
      "(p0 + (p1 >>> (1 : Nat)))",
    );
  });
  it.each([
    "x; y",
    "mystery(x)",
    "return x; y",
    "if x == 0 { return 1; } else { 2 } y",
    "x = 1; x",
    "if x == 0 { y }",
    "x / 0",
    "x >> 8",
    "let mut a = x; if x==0 { a = y; a } else { y }",
  ])("fails closed on %s", (body) => {
    expect(() => lowerRustToLean(example(body))).toThrow();
  });
  it("rejects extra declarations and typos", () => {
    expect(() =>
      lowerRustToLean(example("x") + " fn extra()->u8 { 1 }"),
    ).toThrow();
    expect(() =>
      lowerRustToLean("/// @secret missing\n" + example("x")),
    ).toThrow();
  });
  it("tracks operand scope and ignores comments", () => {
    expect(lowerRustToLean(secret("x // / %\n")).secrets).toBe(1);
    expect(lowerRustToLean(secret("x ^ (y / 3)")).secrets).toBe(1);
    expect(
      lowerRustToLean(secret("let a=x; let a=y; if a==0 {x} else {y}")).secrets,
    ).toBe(1);
  });
  it.each([
    "x / 3",
    "x % 3",
    "let mut a=y; a=x; if a == 0 {x} else {y}",
    "if x==0 {x} else {y}",
    "if x==0 {return 1;} else {2}",
    "if (x==0) && (y==0) {x} else {y}",
  ])("rejects prohibited flow in %s", (body) => {
    expect(() => lowerRustToLean(secret(body))).toThrow(PolicyRejection);
  });
  it("generates independent boundary cases", () => {
    const check = lowerRustToLean(target);
    const rows = boundaryRows(check.params, check.req);
    expect(rows).toContainEqual([1n, 2n]);
    expect(rows).toContainEqual([0n, 1n]);
  });
  it("requires actual evidence, including the pinned version", () => {
    const model = lowerRustToLean(target);
    const run = (result: string) => ({ exitCode: 0, result });
    expect(() => evaluation(run(version), model)).toThrow();
    expect(() => evaluation(run("EVAL_OK 3"), model)).toThrow();
    expect(() =>
      evaluation(run(version + "\nEVAL_OK 999999"), model),
    ).toThrow();
    expect(evaluation(run(version + "\nEVAL_OK 0"), model).kind).toBe("empty");
    expect(auditProof(run(""), "verifiedSpec")).toBeNull();
    expect(
      auditProof(
        run("'verifiedSpec' depends on axioms: [sorryAx]"),
        "verifiedSpec",
      ),
    ).toBeNull();
    expect(
      auditProof(
        run("'emptyDomain' does not depend on any axioms"),
        "verifiedSpec",
      ),
    ).toBeNull();
  });
});
