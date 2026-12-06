/**
 * Falcon-512 key files: read, check, write and fingerprint.
 *
 * A public key is the 897-byte wire format, header byte 0x09. A secret key is
 * the 1,281-byte `@noble/post-quantum` encoding. Files may be raw bytes or a
 * hex string.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

import {
  FALCON512,
  FALCON_SECRET_KEY_LEN,
  falcon512Keygen,
  falcon512PublicKey,
  type Falcon512Keypair,
} from "./vector.js";

export const FALCON_PUBLIC_KEY_LEN = FALCON512.identityLen; // 897
export const FALCON_PUBLIC_KEY_HEADER = 0x09; // 0x00 + logn (9)

export type FalconFileKind = "public" | "secret" | "unknown";

/** Tell a public key from a secret key by length and header byte. */
export function classifyFalconKey(bytes: Uint8Array): FalconFileKind {
  if (bytes.length === FALCON_PUBLIC_KEY_LEN && bytes[0] === FALCON_PUBLIC_KEY_HEADER) return "public";
  if (bytes.length === FALCON_SECRET_KEY_LEN) return "secret";
  return "unknown";
}

/** Read a key file as raw bytes, or as hex text if it looks like hex. */
export function readKeyFile(path: string): Uint8Array {
  const raw = readFileSync(path);
  const text = raw.toString("utf8").trim();
  if (/^(0x)?[0-9a-fA-F]+$/.test(text) && text.length % 2 === 0) {
    return Uint8Array.from(Buffer.from(text.replace(/^0x/, ""), "hex"));
  }
  return Uint8Array.from(raw);
}

/** Read a Falcon-512 public key. Refuses a secret key so it is never used where a public one belongs. */
export function readPublicKey(path: string): Uint8Array {
  const bytes = readKeyFile(path);
  const kind = classifyFalconKey(bytes);
  if (kind === "secret") {
    throw new Error(
      `${path} is a Falcon PRIVATE key. Never share or upload it. Use the .pub file instead.`
    );
  }
  if (kind !== "public") {
    throw new Error(
      `${path} is not a Falcon-512 public key (expected ${FALCON_PUBLIC_KEY_LEN} bytes starting with 0x09, ` +
        `got ${bytes.length} bytes starting with 0x${(bytes[0] ?? 0).toString(16).padStart(2, "0")})`
    );
  }
  return bytes;
}

/** Read a Falcon-512 secret key file and derive its public key. */
export function readKeypair(path: string): Falcon512Keypair {
  const secretKey = readKeyFile(path);
  if (classifyFalconKey(secretKey) !== "secret") {
    throw new Error(`${path} is not a Falcon-512 secret key (expected ${FALCON_SECRET_KEY_LEN} bytes)`);
  }
  return { secretKey, publicKey: falcon512PublicKey(secretKey) };
}

/** SHA-256 of the public key: the vault's PDA seed, and a short fingerprint people can compare. */
export function fingerprint(publicKey: Uint8Array): string {
  return createHash("sha256").update(publicKey).digest("hex");
}

/**
 * Generate a keypair and write `<name>.key` (secret, mode 0600) and
 * `<name>.pub` (public) into `dir`. Refuses to overwrite.
 */
export function writeNewKeypair(dir: string, name = "falcon"): { secretPath: string; publicPath: string; keypair: Falcon512Keypair } {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const secretPath = join(dir, `${name}.key`);
  const publicPath = join(dir, `${name}.pub`);
  for (const p of [secretPath, publicPath]) {
    if (existsSync(p)) throw new Error(`${p} already exists; refusing to overwrite a key`);
  }
  const keypair = falcon512Keygen();
  writeFileSync(secretPath, keypair.secretKey, { mode: 0o600, flag: "wx" });
  writeFileSync(publicPath, keypair.publicKey, { mode: 0o644, flag: "wx" });
  return { secretPath, publicPath, keypair };
}
