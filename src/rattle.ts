export const compiler = "109dccc01e11351735b1d96b33fba8f4c6960118";
export const byteLimit = 16384;
export type Rule = "floor" | "ceil" | "build";
export type Build = {
  sourceHash: string;
  digest: string;
  hex: string;
  rule: Rule;
  tool: string;
};
export function bytesFromHex(hex: string) {
  if (
    !/^[0-9a-f]+$/.test(hex) ||
    hex.length % 2 !== 0 ||
    hex.length < 128 ||
    hex.length > byteLimit * 2
  )
    throw Error("Invalid artifact size or encoding.");
  const bytes = Uint8Array.from(hex.match(/../g)!, (x) => parseInt(x, 16));
  if (
    !hex.startsWith("7f454c46020101") ||
    hex.slice(32, 40) !== "0300f700" ||
    bytes[48] !== 3
  )
    throw Error("Expected a Solana sBPF v3 ELF.");
  return bytes;
}
export async function hash(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(digest), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
export async function checkedArtifact(
  build: Build,
  source: string,
  rule: Rule,
) {
  const bytes = bytesFromHex(build.hex);
  if (
    build.tool !== compiler ||
    build.rule !== rule ||
    (await hash(bytes)) !== build.digest ||
    (await hash(new TextEncoder().encode(source))) !== build.sourceHash
  )
    throw Error("Source, rule or artifact changed. Compile again.");
  return bytes;
}
