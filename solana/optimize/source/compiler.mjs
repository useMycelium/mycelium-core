import { execFileSync } from "node:child_process";
import { realpathSync, readFileSync, readdirSync, lstatSync, existsSync } from "node:fs";
import { basename, dirname, join, delimiter, relative, sep } from "node:path";
import { createHash } from "node:crypto";
import { check, readProgram, digest } from "../../fixtures.mjs";

const target = "sbpfv3-solana-solana";
export const profiles = [
  ["rust", {}],
  ["speed", { OPT_LEVEL: "3", CODEGEN_UNITS: "1", LTO: "fat" }],
  ["balanced", { OPT_LEVEL: "2", CODEGEN_UNITS: "1" }],
  ["level1", { OPT_LEVEL: "1", CODEGEN_UNITS: "1" }],
  ["size", { OPT_LEVEL: "s", CODEGEN_UNITS: "1" }],
  ["compact", { OPT_LEVEL: "z", CODEGEN_UNITS: "1" }],
];
function exec(command, args, cwd, env) {
  return execFileSync(command, args, {
    cwd,
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    timeout: 900_000,
    maxBuffer: 32 * 1024 * 1024,
  }).trim();
}
// Run a command and turn a failure into a short, actionable message. Cargo
// prints its own diagnostics to stderr, which stays visible above this line.
function run(command, args, cwd, env, hint) {
  try {
    return exec(command, args, cwd, env);
  } catch (e) {
    const status = e.status ?? e.code ?? "error";
    throw new Error(hint + " (exit " + status + ").");
  }
}
function inside(dir, path) {
  const rel = relative(dir, path);
  return rel !== "" && rel !== ".." && !rel.startsWith(".." + sep) && !rel.startsWith(sep);
}

// Fingerprint package manifests, lockfile and Rust sources of local workspace
// members. External dependencies remain pinned by the workspace Cargo.lock.
function snapshot(metadata) {
  const workspace = metadata.workspace_root;
  const paths = new Set([join(workspace, "Cargo.lock"), join(workspace, "Cargo.toml")]);
  function visit(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (["target", ".git", "node_modules"].includes(entry.name)) continue;
      const file = join(dir, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (entry.name.endsWith(".rs") || entry.name === "Cargo.toml" || entry.name === "config.toml")
        paths.add(file);
    }
  }
  for (const pkg of metadata.packages) {
    visit(dirname(pkg.manifest_path));
    for (const item of pkg.targets) paths.add(item.src_path);
  }
  const hash = createHash("sha256");
  for (const path of [...paths].sort()) {
    check(lstatSync(path).isFile(), "Expected a regular source file: " + path);
    hash.update(JSON.stringify([relative(workspace, path), digest(readFileSync(path))]));
  }
  return hash.digest("hex");
}

export function compiler(input, temp, platform, remapCargoHome = false) {
  check(platform, "Set MYCELIUM_PLATFORM_TOOLS to the Anza platform-tools v1.57 directory.");
  check(existsSync(platform), "MYCELIUM_PLATFORM_TOOLS does not exist: " + platform);
  const root = realpathSync(platform),
    rust = join(root, "rust", "bin"),
    llvm = join(root, "llvm", "bin");
  for (const tool of ["rust/bin/cargo", "rust/bin/rustc", "llvm/bin/llvm-objcopy"])
    check(existsSync(join(root, tool)), "Incomplete platform-tools: missing " + tool);
  check(existsSync(input), "Cargo.toml not found: " + input);
  const manifest = realpathSync(input),
    cwd = dirname(manifest);
  check(basename(manifest) === "Cargo.toml", "Choose the program crate's Cargo.toml.");
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (
      /^(CARGO_PROFILE_RELEASE_|CARGO_TARGET_SBPF|CARGO_BUILD_|CARGO_ENCODED_RUSTFLAGS|RUSTFLAGS|RUSTC_WRAPPER|RUSTC_WORKSPACE_WRAPPER|RUSTUP_TOOLCHAIN|CARGO_TARGET_DIR|CARGO_INCREMENTAL)/.test(
        key,
      )
    )
      delete env[key];
  }
  Object.assign(env, {
    PATH: [rust, llvm, env.PATH].join(delimiter),
    RUSTC: join(rust, "rustc"),
    RUSTDOC: join(rust, "rustdoc"),
    CC: join(llvm, "clang"),
    AR: join(llvm, "llvm-ar"),
    OBJCOPY: join(llvm, "llvm-objcopy"),
    CARGO_TARGET_SBPFV3_SOLANA_SOLANA_RUSTFLAGS: "-C link-arg=-z -C link-arg=defs",
    CARGO_NET_OFFLINE: "true",
    CARGO_INCREMENTAL: "0",
  });
  // The optional mapping makes dependency panic locations independent of the build host.
  if (remapCargoHome) {
    const home = realpathSync(env.CARGO_HOME);
    env.CARGO_ENCODED_RUSTFLAGS = ["-C", "link-arg=-z", "-C", "link-arg=defs", "--remap-path-prefix=" + home + "=/mycelium/cargo"].join("\x1f");
    delete env.CARGO_TARGET_SBPFV3_SOLANA_SOLANA_RUSTFLAGS;
  }
  const cargo = join(rust, "cargo");
  const rustc = run(env.RUSTC, ["-Vv"], cwd, env, "Could not run the pinned rustc");
  check(
    rustc.includes("ae660768afd467d131776918a1627e18920b230c"),
    "Expected Anza platform-tools v1.57 rustc",
  );
  const cargoVersion = run(cargo, ["-V"], cwd, env, "Could not run the pinned cargo");
  check(
    run(env.RUSTC, ["--print", "target-list"], cwd, env, "Could not list rustc targets")
      .split(/\r?\n/)
      .includes(target),
    "Missing sBPF v3 target",
  );
  const info = JSON.parse(
    run(
      cargo,
      ["metadata", "--format-version", "1", "--frozen", "--no-deps", "--manifest-path", manifest],
      cwd,
      env,
      "Cargo metadata failed. Check the manifest and that dependencies are cached",
    ),
  );
  const pkg = info.packages.find((p) => realpathSync(p.manifest_path) === manifest);
  check(pkg, "Select a member crate, not the virtual workspace manifest.");
  const libs = pkg.targets.filter((t) => t.crate_types.includes("cdylib"));
  check(libs.length === 1, "Expected a single cdylib program target");
  const name = libs[0].name;
  check(
    existsSync(join(info.workspace_root, "Cargo.lock")),
    "Supply a workspace Cargo.lock before the frozen build.",
  );
  const fingerprint = snapshot(info);
  const unchanged = () =>
    check(snapshot(info) === fingerprint, "Workspace sources or lock changed during compilation.");
  const provenance = {
    rustc,
    cargo: cargoVersion,
    target,
    package: pkg.name,
    lib: name,
    workspaceSha256: fingerprint,
    lockSha256: digest(readFileSync(join(info.workspace_root, "Cargo.lock"))),
  };
  function build(label, options) {
    unchanged();
    const dir = join(temp, label);
    const settings = { ...env };
    for (const [key, value] of Object.entries(options)) settings["CARGO_PROFILE_RELEASE_" + key] = value;
    const args = [
      "build",
      "--frozen",
      "--lib",
      "--release",
      "--target",
      target,
      "--manifest-path",
      manifest,
      "--package",
      pkg.name,
      "--target-dir",
      dir,
      "--message-format=json-render-diagnostics",
    ];
    const events = run(
      cargo,
      args,
      cwd,
      settings,
      "Cargo build failed for profile " + label + ". Check the crate and cached dependencies",
    )
      .split(/\r?\n/)
      .map((s) => JSON.parse(s));
    const files = events
      .filter(
        (e) =>
          e.reason === "compiler-artifact" &&
          e.package_id === pkg.id &&
          e.target.name === name &&
          e.target.crate_types.includes("cdylib"),
      )
      .flatMap((e) => e.filenames.filter((x) => x.endsWith(".so")));
    check(
      files.length === 1 && inside(realpathSync(dir), realpathSync(files[0])),
      "Expected one fresh sBPF artifact for " + name,
    );
    const stripped = join(temp, label + ".so");
    exec(env.OBJCOPY, ["--strip-all", files[0], stripped], cwd, settings);
    const bytes = readProgram(stripped);
    check(bytes.readUInt32LE(48) === 3, "Expected an sBPF v3 ELF");
    unchanged();
    return bytes;
  }
  return { build, provenance, unchanged };
}
