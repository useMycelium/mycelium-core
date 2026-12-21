// Closed grammar for scalar verification. Only generated names and typed values
// reach Lean. Any unconsumed token or unmodelled statement is an error.
export type Width = 8 | 16 | 32 | 64 | "usize" | "bool";
type Kind = Width | "literal" | "table";
interface Value {
  type: Kind;
  term: string;
  secret: boolean;
}
type Binding = Value & { mutable: boolean };
type Scope = Map<string, Binding>;
export interface Parameter {
  name: string;
  id: string;
  type: Width;
}
export class PolicyRejection extends Error {}
const widths = new Map<string, Width>([
  ["u8", 8],
  ["u16", 16],
  ["u32", 32],
  ["u64", 64],
  ["usize", "usize"],
  ["bool", "bool"],
]);
const precedence = new Map([
  ["||", 1],
  ["&&", 2],
  ["==", 3],
  ["!=", 3],
  ["<", 3],
  [">", 3],
  ["<=", 3],
  [">=", 3],
  ["|", 4],
  ["^", 5],
  ["&", 6],
  ["<<", 7],
  [">>", 7],
  ["+", 8],
  ["-", 8],
  ["*", 9],
  ["/", 9],
  ["%", 9],
]);
const assignment = new Set([
  "=",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "^=",
  "|=",
  "&=",
  "<<=",
  ">>=",
]);
const reserved = new Set(
  "fn pub let mut return true false if else as while loop for in impl type struct const static move ref unsafe async await use match self Self super crate mod break continue enum trait where dyn extern result _".split(
    " ",
  ),
);
function invalid(reason: string): never {
  throw new Error("Unsupported Rust specification. " + reason);
}
function requirePublic(value: Value, use: string) {
  if (value.secret)
    throw new PolicyRejection("Secret data flows into " + use + ".");
}
// Keep Rust types distinct until emitting the 64-bit target model.
export function bitWidth(type: Exclude<Width, "bool">) {
  return type === "usize" ? 64 : type;
}
export function leanType(type: Width) {
  return type === "bool" ? "Bool" : "BitVec " + bitWidth(type);
}
function castLiteral(v: Value, type: Kind): Value {
  if (v.type === "literal" && (typeof type === "number" || type === "usize")) {
    if (BigInt(v.term) >= 1n << BigInt(bitWidth(type)))
      invalid("Integer literal exceeds its bit width.");
    return { ...v, type, term: `(BitVec.ofNat ${bitWidth(type)} ${v.term})` };
  }
  if (
    (v.type === "usize" && type === 64) ||
    (v.type === 64 && type === "usize")
  )
    invalid(
      "usize and u64 are distinct Rust types. Use an explicit cast in code and contracts.",
    );
  if (v.type !== type || type === "literal" || type === "table")
    invalid("Expected matching scalar types. Add an explicit unsigned type.");
  return v;
}
function typed(t: Kind): Width {
  if (t === "table" || t === "literal")
    invalid("A scalar type annotation is required.");
  return t;
}
function expr(type: Kind, term: string, ...args: Value[]): Value {
  if (term.length > 12000) invalid("Expression is too large.");
  return { type, term, secret: args.some((a) => a.secret) };
}
function binary(op: string, l: Value, r: Value, contract: boolean): Value {
  const shift = op === ">>" || op === "<<";
  const type = typed(l.type === "literal" && !shift ? r.type : l.type);
  const a = castLiteral(l, type);
  const b = castLiteral(r, shift ? (r.type === "literal" ? 32 : r.type) : type);
  const both = (k: Kind, s: string) => expr(k, `(${s})`, a, b);
  if (op === "==" || op === "!=")
    return both("bool", `${a.term} ${op} ${b.term}`);
  if (type === "bool") {
    if (["&&", "||"].includes(op) && !contract)
      requirePublic(a, "a short-circuit condition");
    if (op === "^") return both("bool", `${a.term} != ${b.term}`);
    if (["&&", "||", "&", "|"].includes(op))
      return both("bool", `${a.term} ${op[0]!.repeat(2)} ${b.term}`);
    invalid("Invalid Boolean operator " + op);
  }
  if (op === "&&" || op === "||" || b.type === "bool")
    invalid("Invalid operand type.");
  if (["<", "<=", ">", ">="].includes(op))
    return both("bool", `decide (${a.term} ${op} ${b.term})`);
  if (op === "/" || op === "%") {
    if (!contract) {
      requirePublic(a, "division or remainder");
      requirePublic(b, "division or remainder");
    }
    if (r.type !== "literal" || BigInt(r.term) === 0n)
      invalid("Division and remainder require a positive literal divisor.");
  }
  if (shift) {
    if (r.type !== "literal" || BigInt(r.term) >= BigInt(bitWidth(type)))
      invalid("Shift count must be a literal within the word width.");
    return both(type, `${a.term} ${op[0]!.repeat(3)} (${r.term} : Nat)`);
  }
  const symbol = ["&", "|", "^"].includes(op) ? op.repeat(3) : op;
  return both(type, `${a.term} ${symbol} ${b.term}`);
}
function method(v: Value, name: string, arg?: Value): Value {
  const w = typed(v.type);
  if (w === "bool") invalid("Integer receiver required.");
  const a = v.term;
  if (name === "wrapping_neg" && !arg)
    return expr(w, `((BitVec.ofNat ${bitWidth(w)} 0) - ${a})`, v);
  if (!arg) invalid("Missing method argument.");
  if (name === "rotate_left" || name === "rotate_right") {
    const n = castLiteral(arg, 32);
    return expr(
      w,
      `(BitVec.${name === "rotate_left" ? "rotateLeft" : "rotateRight"} ${a} (BitVec.toNat ${n.term}))`,
      v,
      n,
    );
  }
  if (
    name === "wrapping_add" ||
    name === "wrapping_sub" ||
    name === "wrapping_mul"
  )
    return binary(
      name === "wrapping_add" ? "+" : name === "wrapping_sub" ? "-" : "*",
      v,
      arg,
      false,
    );
  const b = castLiteral(arg, w);
  if (name === "saturating_add" || name === "saturating_sub") {
    const plus = name === "saturating_add";
    const test = plus ? "tmp < lhs" : "lhs < rhs";
    const limit = plus
      ? `(BitVec.allOnes ${bitWidth(w)})`
      : `(BitVec.ofNat ${bitWidth(w)} 0)`;
    return expr(
      w,
      `(let lhs := ${a}; let rhs := ${b.term}; let tmp := lhs ${plus ? "+" : "-"} rhs; if ${test} then ${limit} else tmp)`,
      v,
      b,
    );
  }
  invalid("Unknown method " + name);
}

function tokenize(text: string) {
  const token =
    /\s+|[A-Za-z_][A-Za-z_0-9]*|(?:0x[\da-fA-F_]+|[0-9][0-9_]*)(?:u8|u16|u32|u64|usize)?|<<=|>>=|->|::|[<>!=+\-*/%&|^]=|<<|>>|&&|\|\||[()[\]{},;:.!<>=+\-*/%&|^]/y;
  const tokens: string[] = [];
  for (let i = 0; i < text.length;) {
    token.lastIndex = i;
    const m = token.exec(text);
    if (!m) invalid("Unexpected character near " + text.slice(i, i + 16));
    i = token.lastIndex;
    if (m[0].trim()) tokens.push(m[0]);
  }
  return tokens;
}

class Parser {
  tokens: string[];
  pos = 0;
  nextId = 0;
  contract: boolean;
  constructor(text: string, contract = false) {
    this.tokens = tokenize(text);
    this.contract = contract;
  }
  peek() {
    return this.tokens[this.pos] ?? "";
  }
  take(token: string) {
    if (this.peek() !== token) return false;
    this.pos++;
    return true;
  }
  need(token: string) {
    if (!this.take(token))
      invalid(`Expected '${token}' near '${this.peek() || "end"}'.`);
  }
  done() {
    if (this.peek()) invalid("Unexpected token " + this.peek());
  }
  ident() {
    const name = this.tokens[this.pos++] ?? "";
    if (!/^[a-zA-Z_]\w*$/.test(name) || reserved.has(name))
      invalid("Invalid or reserved name " + name);
    return name;
  }
  type(): Width {
    const ty = widths.get(this.ident());
    if (!ty) invalid("Use u8, u16, u32, u64, usize or bool.");
    return ty;
  }

  atom(scope: Scope, hint?: Width): Value {
    const t = this.peek();
    if (this.take("(")) {
      const val = this.expression(scope);
      this.need(")");
      return val;
    }
    if (this.take("!")) {
      const v = this.expression(scope, 11),
        k = typed(v.type);
      return expr(
        k,
        k === "bool" ? `(Bool.not ${v.term})` : `(~~~${v.term})`,
        v,
      );
    }
    if (this.take("if")) {
      const cond = castLiteral(this.expression(scope), "bool");
      if (!this.contract) requirePublic(cond, "a branch condition");
      this.need("{");
      const yes = this.block(new Map(scope), false);
      this.need("else");
      this.need("{");
      const no = this.block(new Map(scope), false);
      const k =
        yes.type === "literal" && no.type === "literal" && hint
          ? hint
          : typed(yes.type === "literal" ? no.type : yes.type);
      return expr(
        k,
        `(if ${cond.term} then ${castLiteral(yes, k).term} else ${castLiteral(no, k).term})`,
        cond,
        yes,
        no,
      );
    }
    this.pos++;
    if (t === "true" || t === "false") return expr("bool", t);
    if (/^\d/.test(t)) {
      const suffix = t.match(/(u8|u16|u32|u64|usize)$/)?.[1];
      const digits = (suffix ? t.slice(0, -suffix.length) : t).replaceAll(
        "_",
        "",
      );
      if (digits.length > 22 || digits === "0x") invalid("Invalid integer.");
      const lit = expr("literal", BigInt(digits).toString());
      if (suffix) return castLiteral(lit, widths.get(suffix)!);
      return lit;
    }
    if (widths.has(t) && this.take("::")) {
      this.need("MAX");
      const width = widths.get(t)!;
      if (width === "bool") invalid("No bool::MAX.");
      return expr(width, `(BitVec.allOnes ${bitWidth(width)})`);
    }
    const v = scope.get(t);
    if (!v) invalid("Unknown binding " + (t || "at end of input"));
    return v;
  }
  expression(scope: Scope, min = 1, hint?: Width): Value {
    let val = this.atom(scope, hint),
      compared = false;
    for (;;) {
      if (this.take(".")) {
        const name = this.ident();
        this.need("(");
        const arg = this.peek() === ")" ? undefined : this.expression(scope);
        this.need(")");
        val = method(val, name, arg);
        continue;
      }
      if (this.take("[")) {
        const idx = this.expression(scope);
        this.need("]");
        if (val.type !== "table" || this.contract)
          invalid("Expected an array parameter.");
        requirePublic(idx, "a memory index");
        invalid("Arrays are supported only for index-policy diagnostics.");
      }
      if (min <= 10 && this.take("as")) {
        const k = this.type();
        if (k === "bool") invalid("Invalid cast to bool.");
        if (val.type === "literal") val = castLiteral(val, k);
        else if (val.type === "bool")
          val = expr(
            k,
            `(if ${val.term} then BitVec.ofNat ${bitWidth(k)} 1 else BitVec.ofNat ${bitWidth(k)} 0)`,
            val,
          );
        else if (val.type === "table") invalid("Cannot cast an array.");
        else val = expr(k, `(BitVec.setWidth ${bitWidth(k)} ${val.term})`, val);
        continue;
      }
      const op = this.peek(),
        prec = precedence.get(op);
      if (!prec || prec < min) break;
      if (prec === 3 && compared) invalid("Parenthesize comparisons.");
      if (prec === 3) compared = true;
      this.pos++;
      val = binary(op, val, this.expression(scope, prec + 1), this.contract);
    }
    return val;
  }

  block(scope: Scope, outer: boolean, expected?: Width): Value {
    const bindings: string[] = [];
    const finish = (v: Value) => {
      if (expected) v = castLiteral(v, expected);
      if (!bindings.length) return v;
      return expr(typed(v.type), `(${bindings.join("; ")}; ${v.term})`, v);
    };
    while (this.peek()) {
      const fresh = this.take("let");
      if (fresh || assignment.has(this.tokens[this.pos + 1] ?? "")) {
        if (this.contract) invalid("Bindings in contracts are unsupported.");
        const mutable = fresh && this.take("mut");
        const name = this.ident();
        const prev = scope.get(name);
        if (!fresh && (!outer || !prev?.mutable))
          invalid("Expected a mutable top-level local.");
        const annotation = fresh && this.take(":") ? this.type() : undefined;
        const op = this.tokens[this.pos++] ?? "";
        if (!assignment.has(op) || (fresh && op !== "="))
          invalid("Expected assignment.");
        let value = this.expression(scope, 1, annotation);
        this.need(";");
        if (op !== "=") value = binary(op.slice(0, -1), prev!, value, false);
        value = castLiteral(
          value,
          fresh ? (annotation ?? typed(value.type)) : prev!.type,
        );
        const id = "v" + this.nextId++;
        bindings.push(`let ${id} := ${value.term}`);
        scope.set(name, {
          ...value,
          term: id,
          mutable: fresh ? mutable : true,
        });
        continue;
      }
      // A tail guard can have an explicit else block or fall through to the remaining statements.
      if (
        outer &&
        this.peek() === "if" &&
        this.tokens[this.tokens.indexOf("{", this.pos) + 1] === "return"
      ) {
        this.need("if");
        const cond = castLiteral(this.expression(scope), "bool");
        requirePublic(cond, "a branch condition");
        this.need("{");
        this.need("return");
        const ret = castLiteral(this.expression(scope), expected!);
        this.need(";");
        this.need("}");
        const explicitElse = this.take("else");
        if (explicitElse) this.need("{");
        else this.take(";");
        const rest = this.block(
          explicitElse ? new Map(scope) : scope,
          true,
          expected,
        );
        if (explicitElse) this.need("}"); // block consumed the else brace, now close the function
        return finish(
          expr(
            expected!,
            `(if ${cond.term} then ${ret.term} else ${rest.term})`,
            cond,
            ret,
            rest,
          ),
        );
      }
      const returned = outer && this.take("return");
      const val = this.expression(scope, 1, expected);
      if (returned) this.take(";");
      this.need("}");
      return finish(val);
    }
    return invalid("Missing return expression or closing brace.");
  }
}

export function parseScalar(
  source: string,
  mode: "contract" | "compare" = "contract",
) {
  if (source.length > 4000 || source.split("\n").length > 80)
    invalid("Maximum 4,000 characters and 80 lines.");
  if (source.includes("/*"))
    invalid("Use line comments instead of block comments.");
  const req: string[] = [],
    ens: string[] = [],
    secrets = new Set<string>();
  const lines: string[] = [];
  let started = false;
  for (const line of source.split("\n")) {
    const doc = line.match(/^\s*\/\/\/\s*@(\w+)\s+(.+?)\s*$/);
    if (doc) {
      if (started) invalid("Move contracts above the function.");
      const arg = doc[2]!;
      if (doc[1] === "requires") req.push(arg);
      else if (doc[1] === "ensures") ens.push(arg);
      else if (doc[1] === "secret" && /^[A-Za-z_]\w*$/.test(arg))
        secrets.add(arg);
      else invalid("Unknown or malformed annotation.");
    } else {
      if (/\/\/\/\s*@/.test(line)) invalid("Malformed annotation.");
      const code = line.split("//")[0]!;
      if (code.trim()) started = true;
      lines.push(code);
    }
  }
  if (mode === "compare" && ens.length)
    invalid("Comparison checks output equality. Remove @ensures or use check.");
  if (mode === "contract" && !ens.length)
    invalid("Add at least one /// @ensures contract.");
  const p = new Parser(lines.join("\n"));
  p.take("pub");
  p.need("fn");
  const fnName = p.ident();
  p.need("(");
  const params: Parameter[] = [],
    scope: Scope = new Map();
  let hasTable = false;
  while (!p.take(")")) {
    const name = p.ident();
    if (scope.has(name)) invalid("Duplicate parameter.");
    if (/secret/i.test(name)) secrets.add(name);
    p.need(":");
    const id = "p" + params.length;
    if (p.take("[")) {
      p.need("u8");
      p.need(";");
      p.need("256");
      p.need("]");
      scope.set(name, {
        type: "table",
        term: "",
        secret: secrets.has(name),
        mutable: false,
      });
      hasTable = true;
    } else {
      const type = p.type();
      params.push({ id, name, type });
      scope.set(name, {
        type,
        term: id,
        secret: secrets.has(name),
        mutable: false,
      });
    }
    if (p.peek() !== ")") p.need(",");
  }
  for (const s of secrets)
    if (!scope.has(s)) invalid("Unknown secret parameter " + s);
  p.need("->");
  const ret = p.type();
  p.need("{");
  const body = p.block(new Map(scope), true, ret);
  p.done();
  if (hasTable)
    invalid("Array parameters are for secret-index diagnostics only.");
  const contract = (raw: string) => {
    const q = new Parser(raw, true);
    const val = castLiteral(q.expression(scope), "bool");
    q.done();
    return val.term;
  };
  const requires = req.map(contract);
  scope.set("result", {
    type: ret,
    term: "answer",
    secret: false,
    mutable: false,
  });
  const ensures = ens.map(contract);
  const secretInputs = params.map((p) => secrets.has(p.name));
  return {
    fnName,
    params,
    ret,
    body: body.term,
    requires,
    ensures,
    req,
    secrets: secrets.size,
    secretInputs,
  };
}
