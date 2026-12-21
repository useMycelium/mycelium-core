import { bitWidth, leanType, parseScalar, type Parameter } from "./rust-scalar";

export type CommandResult = { exitCode: number; result?: string };
export type Check = ReturnType<typeof lowerRustToLean>;

function boundary(p: Parameter, n: bigint) {
  return p.type === "bool"
    ? String((n & 1n) === 1n)
    : `(BitVec.ofNat ${bitWidth(p.type)} ${BigInt.asUintN(bitWidth(p.type), n)})`;
}

export function boundaryRows(params: Parameter[], req: string[]) {
  const literals = new Set<bigint>();
  for (const clause of req)
    for (const token of clause.match(/\b(?:0x[\da-fA-F_]+|\d[\d_]*)\b/g) ??
      []) {
      literals.add(BigInt(token.replaceAll("_", "")));
    }
  const fixed = [0n, 1n, 3328n, 3329n, 3330n, -1n, -2n];
  for (const n of [...literals].slice(0, 6)) fixed.push(n - 1n, n, n + 1n);
  const rows = fixed.map((n) => params.map(() => n));
  for (let i = 0; i < params.length; i++) {
    for (const x of [1n, -1n])
      rows.push(params.map((_, j) => (i === j ? x : 0n)));
  }
  // Supply asymmetric witnesses for simple equality constraints.
  const targeted = params.map((p) => {
    const literal = req
      .map(
        (s) =>
          s.match(
            new RegExp(
              `^\\s*${p.name}\\s*==\\s*(0x[\\da-fA-F_]+|[\\d_]+|true|false)\\s*$`,
            ),
          )?.[1],
      )
      .find(Boolean);
    return !literal || literal === "false"
      ? 0n
      : literal === "true"
        ? 1n
        : BigInt(literal.replaceAll("_", ""));
  });
  rows.push(targeted);
  return rows;
}
const headers = "import Std.Tactic.BVDecide\n\n";
// These lemmas are proved in the generated module. Selecting a tactic never
// changes the function, hypotheses, or postconditions checked by Lean.
const rotateLemma = `theorem undoRotate {w : Nat} (x : BitVec w) (n : Nat) :
    (x.rotateLeft n).rotateRight n = x := by
  apply BitVec.eq_of_getLsbD_eq
  intro ⟨i, hi⟩
  have hn := Nat.mod_lt n (by omega : 0 < w)
  change ((x.rotateLeft n).rotateRight n).getLsbD i = x.getLsbD i
  rw [BitVec.getLsbD_eq_getElem hi, BitVec.getLsbD_eq_getElem hi]
  rw [BitVec.getElem_rotateRight]
  split <;> rw [BitVec.getElem_rotateLeft] <;> split <;> first | omega | (congr 1 <;> omega)

`;

// Reduce a masked one-step correction to arithmetic on natural numbers.
// The tactic must prove the no-wrap and quotient bounds for the actual input.
const reductionLemmas = `theorem canonical {x m r : Nat} (hp : 0 < m) (hr : r = x % m) :
    r < m ∧ r = x % m := ⟨hr ▸ Nat.mod_lt x hp, hr⟩

theorem subWrap {m x y : Nat} (h : x < m) (hy : y ≤ x) :
    (m - y + x) % m = x - y := by
  rw [show m - y + x = x - y + m by omega, Nat.add_mod_right, Nat.mod_eq_of_lt (by omega)]

theorem reduce {x q m : Nat} (h : q * m ≤ x) (h' : x - q * m < m) :
    x - q * m = x % m := by
  conv => rhs; rw [← Nat.sub_add_cancel h, Nat.add_mul_mod_self_right, Nat.mod_eq_of_lt h']

theorem finishReduction {x q m b c : Nat} (hc : c + m = b) (hq : q * m ≤ x)
    (hr : m ≤ x - q * m) (hr' : x - q * m < 2 * m) (hb : m < b) :
    (c + (x - q * m)) % b = x % m := by
  have hrange : x - (q + 1) * m < m := by rw [Nat.add_mul]; omega
  have heq : c + (x - q * m) = x - (q + 1) * m + b := by rw [Nat.add_mul]; omega
  rw [heq, Nat.add_mod_right, Nat.mod_eq_of_lt (by omega)]
  apply reduce _ hrange
  rw [Nat.add_mul]; omega

`;
const reductionStep = `
  |
    simp only [Bool.and_eq_true, decide_eq_true_eq, beq_iff_eq] at *
    split
    all_goals simp only [BitVec.zero_sub, BitVec.negOne_eq_allOnes, BitVec.and_allOnes,
      BitVec.sub_self, BitVec.and_zero, BitVec.sub_zero]
    all_goals simp only [BitVec.toNat_eq, BitVec.lt_def, BitVec.le_def,
      BitVec.toNat_ofNat, BitVec.toNat_mul, BitVec.toNat_sub, BitVec.toNat_setWidth,
      BitVec.toNat_ushiftRight, Nat.shiftRight_eq_div_pow, BitVec.toNat_umod] at *
    all_goals simp (config := { ground := true }) only at *
    all_goals try simp (disch := omega) only [Nat.mod_eq_of_lt] at *
    all_goals simp (disch := omega) only [subWrap] at *
    all_goals apply canonical (by decide)
    · apply finishReduction <;> omega
    · apply reduce <;> omega
    done`;

function proofSteps(rotate = false, reduction = false) {
  return `  first
  | rfl${rotate ? "\n  | (simp [undoRotate]; done)" : ""}${reduction ? reductionStep : ""}
  | bv_decide
  | (simp only [Bool.not_eq_true, Bool.decide_eq_true] at *; bv_decide)
  | omega
  | decide`;
}

export function lowerRustToLean(code: string) {
  return buildCheck(parseScalar(code));
}

type Model = ReturnType<typeof parseScalar>;

export function lowerComparison(before: string, after: string) {
  const base = parseScalar(before, "compare");
  const next = parseScalar(after, "compare");
  if (
    base.ret !== next.ret ||
    base.params.length !== next.params.length ||
    base.params.some(
      (p, i) =>
        p.type !== next.params[i]?.type || p.name !== next.params[i]?.name,
    )
  )
    throw new Error(
      "Match the input names, order, types and return type in both versions.",
    );
  if (
    base.requires.length !== next.requires.length ||
    base.requires.some((term, i) => term !== next.requires[i])
  )
    throw new Error(
      "Use matching @requires in both versions. A different input domain needs review.",
    );
  if (base.secretInputs.some((flag, i) => flag !== next.secretInputs[i]))
    throw new Error("Use the same @secret inputs in both versions.");
  return buildCheck(next, base);
}

function buildCheck(model: Model, base?: Model) {
  const { params, ret, body, requires, ensures, req } = model;
  if (params.length > 12)
    throw new Error("At most 12 parameters per verification.");
  const binders = params
    .map((p) => `(${p.id} : ${leanType(p.type)})`)
    .join(" ");
  const original = base
    ? `def originalFunction ${binders} : ${leanType(ret)} :=\n  ${base.body}\n\n`
    : "";
  const definition =
    original +
    `def verifiedFunction ${binders} : ${leanType(ret)} :=\n  ${body}`;
  const call = `verifiedFunction ${params.map((p) => p.id).join(" ")}`.trim();
  const hypotheses = requires.map((r, i) => `(h${i} : ${r} = true)`).join(" ");
  const originalCall = base
    ? call.replace("verifiedFunction", "originalFunction")
    : "";
  const post = base ? `(answer == (${originalCall}))` : ensures.join(" && ");
  const rotate =
    body.includes("BitVec.rotateLeft") && body.includes("BitVec.rotateRight");
  const reduction =
    post.includes(" % ") && body.includes(" &&& ") && body.includes(" >>> ");
  const helpers =
    (rotate ? rotateLemma : "") + (reduction ? reductionLemmas : "");
  const leanTheorem = `${headers}${helpers}${definition}

theorem verifiedSpec ${binders} ${hypotheses} :
    (let answer := ${call}; ${post}) = true := by
  unfold verifiedFunction${base ? " originalFunction" : ""}
${proofSteps(rotate, reduction)}

#print axioms verifiedSpec`;
  const leanVacuityTheorem = requires.length
    ? `${headers}theorem emptyDomain ${binders} ${hypotheses} : False := by
${proofSteps()}

#print axioms emptyDomain`
    : null;
  const rows = boundaryRows(params, req);
  // Check small values in ascending order for single-input changes, including
  // the first fee rounding difference. Other comparisons retain targeted rows.
  const scan =
    base && params.length === 1 && params[0]!.type !== "bool"
      ? Math.min(1024, 2 ** bitWidth(params[0]!.type))
      : 0;
  const totalVectors = scan + rows.length + 128;
  const arrays = params
    .map(
      (p, i) =>
        `  let fixed${i} : Array (${leanType(p.type)}) := #[${rows.map((r) => boundary(p, r[i]!)).join(", ")}]`,
    )
    .join("\n");
  const setup = params
    .map((p, i) => {
      const random =
        p.type === "bool"
          ? "((mix seed &&& 1#64) == 1#64)"
          : `BitVec.setWidth ${bitWidth(p.type)} (mix seed)`;
      const sample = `if i < ${rows.length} then fixed${i}[i]! else ${random}`;
      const value =
        scan && p.type !== "bool"
          ? `if j < ${scan} then BitVec.ofNat ${bitWidth(p.type)} j else ${sample}`
          : sample;
      return `    seed := seed + 0x9e3779b97f4a7c15#64
    let ${p.id} : ${leanType(p.type)} := ${value}`;
    })
    .join("\n");
  const fmt = params
    .map(
      (p) => `${p.name}={${p.id}${base && p.type !== "bool" ? ".toNat" : ""}}`,
    )
    .join(", ");
  const scalar = ret === "bool" ? "" : ".toNat";
  const display = base
    ? `before={(${originalCall})${scalar}}, after={answer${scalar}}`
    : "{answer}";
  const leanEval = `${definition}

def mix (x : BitVec 64) : BitVec 64 :=
  let z := (x ^^^ (x >>> 30)) * 0xbf58476d1ce4e5b9#64
  let w := (z ^^^ (z >>> 27)) * 0x94d049bb133111eb#64
  w ^^^ (w >>> 31)

def main : IO Unit := do
  let mut seed : BitVec 64 := 0x9e3779b97f4a7c15#64
  let mut witnesses : Nat := 0
${arrays}
  for ${scan ? "j" : "i"} in [:${totalVectors}] do${scan ? `\n    let i := j - ${scan}` : ""}
${setup}
    if ${requires.join(" && ") || "true"} then
      witnesses := witnesses + 1
      let answer := ${call}
      if !(${post}) then
        IO.println s!"COUNTEREXAMPLE ${fmt} -> result=${display}"
        IO.Process.exit 1
  IO.println s!"EVAL_OK {witnesses}"`;
  if (
    leanEval.length + leanTheorem.length + (leanVacuityTheorem?.length ?? 0) >
    65000
  )
    throw new Error("Generated model exceeds the execution budget.");
  return {
    ...model,
    beforeName: base?.fnName,
    leanTheorem,
    leanVacuityTheorem,
    leanEval,
    totalVectors,
  };
}

export function evaluation(run: CommandResult, check: Check) {
  const lines = (run.result ?? "").trim().split(/\r?\n/);
  if (!lines.some((x) => /^Lean \(version 4\.14\.0(?:,|\))/.test(x)))
    throw new Error("Missing or unexpected Lean toolchain version.");
  const last = lines.at(-1) ?? "";
  if (run.exitCode === 1 && /^COUNTEREXAMPLE .* -> result=.+/.test(last))
    return { kind: "false", detail: last } as const;
  const ok = last.match(/^EVAL_OK (\d+)$/);
  if (run.exitCode !== 0 || !ok)
    throw new Error(
      "Lean evaluation failed or no completion record was returned.\n" +
        lines.join("\n").slice(-1500),
    );
  const count = Number(ok[1]);
  if (
    count > check.totalVectors ||
    (!check.requires.length && count !== check.totalVectors)
  )
    throw new Error("Unexpected evaluation witness count.");
  return {
    kind: count === 0 ? "empty" : "pass",
    detail: `${count} of ${check.totalVectors} vectors satisfied the preconditions. No counterexamples found.`,
  } as const;
}

// Permit only the ordinary Lean foundations and the compiler bridge used by
// Lean 4.14 bv_decide. Always display the exact dependencies to the user.
export function auditProof(
  run: CommandResult,
  theorem: "verifiedSpec" | "emptyDomain",
) {
  const output = (run.result ?? "").trim();
  if (run.exitCode !== 0 || /declaration uses .sorry.|error:/i.test(output))
    return null;
  const verdict = output.split(/\r?\n/).at(-1);
  if (verdict === `'${theorem}' does not depend on any axioms`)
    return "No axiom dependencies.";
  const m = verdict?.match(/^'(\w+)' depends on axioms: \[([^\]]+)\]$/);
  if (!m || m[1] !== theorem) return null;
  const names = m[2]!.split(",").map((s) => s.trim());
  return names.every((x) =>
    ["propext", "Quot.sound", "Classical.choice", "Lean.ofReduceBool"].includes(
      x,
    ),
  )
    ? `Reported dependencies: ${names.join(", ")}.`
    : null;
}
