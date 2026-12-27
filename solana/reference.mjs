// These versioned inputs are only for tests, benchmarks and the tutorial.
// The live comparison continues to read raw ELF blobs from the two Git trees.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const hashes = Object.freeze({
  "amount-1.json": "d83864c445735d343ba126aa38fabb7ee98db97f7edc2329ec443aa7e97a2ee4",
  "behavior-policy.json": "d93969e1e33154e03a548213d2e9b00abe7e6e27ac74fb704aa03097318b25c8",
  "ceil-rs.so.b64": "e1dfc8cd5245192f27cf55acf94c9af4ebb089ff5f183dad1a129d571f49fc28",
  "counter.root": "f36b42f6cb28d08045d4e83546563ca0ba822f9b9cb624c632c6ca707a1822a0",
  "counter.so.b64": "cf3a1b8b565a4713a08ad27ae630da18a31006502e846806549a105ee3be0393",
  "equivalent.so.b64": "0eeec812eff60d4441a94e3185bad5e7148a3694025932a68ce98e97172b7616",
  "fees.json": "2ed5b3492dca00d970881dd185908c54ddf09e3dfd0c83e2fb0348e44b742a31",
  "floor-root.so.b64": "509a547fab48952bfdda13ea9c1296661d48e8ba96de74be5ca3deb4533bcf08",
  "floor-rs.so.b64": "98d97e5d947d35f460e4b955718bb78c85e96f23406abf73d703e16dc4f7cc69",
  "floor-rt.so.b64": "6f86b81cc32c99e99e369801218d2529e38279c26cfc7b0fe9a0b36c32820a18",
  "increment.so.b64": "686bae0a496148f386af2c1a6fb82e807bda8e8750e18fc42b665987041c12b6",
  "threshold.root": "e99712d99a8562a996a00931257cffce9461e2a2641b28b6cd07e1e1b9143825",
  "threshold.so.b64": "5f9f3265186bee7955781522a76b08270401078001b69a767e796f0004f57157",
  "version.so.b64": "1129c8a01b90a4d4ead6f1fd2d2fc043070398160f1f7487a4cb8802682dd3d1"
});

export function reference(file) {
  assert.ok(Object.hasOwn(hashes, file), "Unknown reference: " + file);
  const raw = readFileSync(new URL("./testdata/v1/" + file, import.meta.url));
  const bytes = Buffer.from(raw.toString("utf8").replaceAll("\r\n", "\n"));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), hashes[file],
    "Reference changed: " + file);
  return bytes;
}

export function referenceProgram(name) {
  return Buffer.from(reference(name + ".so.b64").toString("ascii"), "base64");
}
