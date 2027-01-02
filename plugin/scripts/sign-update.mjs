#!/usr/bin/env node
// Signs the fork's plugin update manifest with the offline release key.
//
// Usage:
//   node plugin/scripts/sign-update.mjs --linux <opencode-infinite-plugin-x.y.z-linux-x64.tar.gz> \
//     [--windows <opencode-infinite-plugin-x.y.z-windows-x64.zip>] [--version x.y.z] [--key key.pem]
//
// The private key is read from --key <pem>, OPENCODE_INFINITE_RELEASE_KEY (path), or
// ~/.config/opencode-infinite/plugin-release-key.pem. It must never be committed to this repo.
// Writes plugin-update.json and plugin-update.json.sig at the repository root (or --out).
//
// The manifest lists the published platform archives (Linux only in this fork); updaters pick
// their own platform entry and offer no update when their platform is absent.

import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");
const pluginRoot = resolve(here, "..");

function parseArgs(argv) {
    const out = {};
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (!arg.startsWith("--")) continue;
        const key = arg.slice(2);
        const value = argv[i + 1];
        if (!value || value.startsWith("--")) throw new Error(`missing value for --${key}`);
        out[key] = value;
        i++;
    }
    return out;
}

const args = parseArgs(process.argv.slice(2));
const windowsPath = args.windows || args.zip;
const linuxPath = args.linux;
if (!linuxPath) {
    console.error("usage: node plugin/scripts/sign-update.mjs --linux <linux-x64.tar.gz> [--windows <windows-x64.zip>] [--version x.y.z] [--key key.pem] [--out plugin-update.json]");
    process.exit(2);
}

const pkg = JSON.parse(readFileSync(join(pluginRoot, "package.json"), "utf8"));
const version = String(args.version || pkg.version || "").trim();
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`invalid version: ${version}`);
const filesToCheck = [
    join(pluginRoot, "gui", "update.js"),
    join(pluginRoot, "src", "update.ts"),
];
const tomlVersion = /^version = "(\d+\.\d+\.\d+)"$/m.exec(readFileSync(join(pluginRoot, "gui", "plugin.toml"), "utf8"))?.[1];
if (tomlVersion !== version) {
    throw new Error(`version mismatch: plugin/gui/plugin.toml has ${tomlVersion || "no version"}, package.json has ${version}`);
}
let embeddedModulus = "";
for (const file of filesToCheck) {
    const source = readFileSync(file, "utf8");
    const updaterVersion = /^(?:export\s+)?const VERSION = "(\d+\.\d+\.\d+)";?$/m.exec(source)?.[1];
    if (updaterVersion !== version) {
        throw new Error(`version mismatch: ${file} has ${updaterVersion || "no VERSION"}, package.json has ${version}`);
    }
    const modulusBlock = /(?:export )?const PUBLIC_MODULUS_HEX =\s*([\s\S]*?);/.exec(source);
    const modulus = modulusBlock
        ? [...modulusBlock[1].matchAll(/"([0-9a-f]+)"/g)].map((m) => m[1]).join("")
        : "";
    if (!embeddedModulus) embeddedModulus = modulus;
    else if (modulus !== embeddedModulus) throw new Error(`PUBLIC_MODULUS_HEX mismatch between gui/update.js and src/update.ts`);
}
const names = {
    "windows-x64": `opencode-infinite-plugin-${version}-windows-x64.zip`,
    "linux-x64": `opencode-infinite-plugin-${version}-linux-x64.tar.gz`,
};
const archives = {};
for (const [platform, filePath, wantName] of [
    ...(windowsPath ? [["windows-x64", resolve(windowsPath), names["windows-x64"]]] : []),
    ["linux-x64", resolve(linuxPath), names["linux-x64"]],
]) {
    if (!existsSync(filePath)) throw new Error(`archive not found: ${filePath}`);
    if (basename(filePath) !== wantName) throw new Error(`archive must be named ${wantName}, got ${basename(filePath)}`);
    const bytes = readFileSync(filePath);
    archives[platform] = {
        archive: wantName,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        size: bytes.length,
    };
}

const manifest = {
    schema: 1,
    version,
    archives,
};
const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, "utf8");

const keyPath = resolve(
    args.key ||
        process.env.OPENCODE_INFINITE_RELEASE_KEY ||
        join(homedir(), ".config", "opencode-infinite", "plugin-release-key.pem"),
);
if (!existsSync(keyPath)) throw new Error(`release key not found: ${keyPath} (pass --key or OPENCODE_INFINITE_RELEASE_KEY)`);
const privateKey = createPrivateKey(readFileSync(keyPath, "utf8"));
if (privateKey.asymmetricKeyType !== "rsa" || (privateKey.asymmetricKeyDetails?.modulusLength || 0) < 3072) {
    throw new Error("release key must be an RSA key of at least 3072 bits");
}
const publicJwk = createPublicKey(privateKey).export({ format: "jwk" });
const keyModulus = Buffer.from(publicJwk.n, "base64url").toString("hex");
if (!embeddedModulus || keyModulus !== embeddedModulus) {
    throw new Error("release key does not match PUBLIC_MODULUS_HEX in plugin/gui/update.js and plugin/src/update.ts");
}
if (publicJwk.e !== "AQAB") throw new Error("release key must use public exponent 65537");
const signature = sign("sha256", manifestBytes, privateKey).toString("base64") + "\n";

const outPath = resolve(args.out || join(repoRoot, "plugin-update.json"));
const sigPath = `${outPath}.sig`;
writeFileSync(outPath, manifestBytes);
writeFileSync(sigPath, signature, "utf8");
console.log(`signed OpenCode Infinite plugin v${version}`);
for (const [platform, entry] of Object.entries(archives)) {
    console.log(`  ${platform}: ${entry.archive} (${entry.size} bytes, sha256 ${entry.sha256})`);
}
console.log(`  wrote:  ${outPath}`);
console.log(`  wrote:  ${sigPath}`);
