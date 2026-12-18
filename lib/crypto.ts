import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * AES-256-GCM encryption for Instagram access tokens at rest.
 *
 * The key is derived from TOKEN_ENCRYPTION_KEY (>= 32 chars of randomness,
 * e.g. `openssl rand -base64 32`). Key derivation is lazy so the module can
 * be imported in environments where the env var is not yet set (tests, CI).
 *
 * Stored format: "v1.<iv b64url>.<authTag b64url>.<ciphertext b64url>"
 * Raw tokens are never logged, never returned to the client, never stored
 * anywhere except through encryptToken().
 */

let cachedKey: Buffer | null = null;

function key(): Buffer {
  if (!cachedKey) {
    const raw = process.env.TOKEN_ENCRYPTION_KEY;
    if (!raw || raw.length < 32) {
      throw new Error(
        "TOKEN_ENCRYPTION_KEY must be set to at least 32 characters of randomness (openssl rand -base64 32)"
      );
    }
    cachedKey = createHash("sha256").update(raw, "utf8").digest();
  }
  return cachedKey;
}

export function encryptToken(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [
    "v1",
    iv.toString("base64url"),
    authTag.toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

export function decryptToken(stored: string): string {
  const parts = stored.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Malformed encrypted token payload");
  }
  try {
    const [, ivB64, tagB64, dataB64] = parts;
    const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(ivB64, "base64url"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64url")),
      decipher.final(),
    ]);
    return plain.toString("utf8");
  } catch {
    // Do not leak crypto internals or any token material.
    throw new Error("Token decryption failed — was TOKEN_ENCRYPTION_KEY rotated or the DB row tampered with?");
  }
}

/** Safe-to-display token hint (last 4 chars only). Never expose more. */
export function maskToken(token: string): string {
  return token.length > 4 ? `\u2022\u2022\u2022\u2022${token.slice(-4)}` : "\u2022\u2022\u2022\u2022";
}
