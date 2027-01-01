/** AES-256-GCM for KYC data. Without KYC_ENCRYPTION_KEY nothing sensitive is accepted. */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export function isKycEncryptionConfigured(env: NodeJS.ProcessEnv = process.env) {
  return (env.KYC_ENCRYPTION_KEY?.trim().length ?? 0) >= 32;
}
function key() {
  if (!isKycEncryptionConfigured()) throw new Error("KYC_ENCRYPTION_KEY is not set (at least 32 random characters).");
  return createHash("sha256").update(process.env.KYC_ENCRYPTION_KEY!.trim()).digest();
}
/** `context` binds the ciphertext to its record, so it cannot be moved to another one. */
export function encryptBytes(plain: Buffer, context: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}
export function decryptBytes(sealed: Buffer, context: string): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", key(), sealed.subarray(0, 12));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
}
export const encryptText = (value: string, context: string) => encryptBytes(Buffer.from(value, "utf8"), context).toString("base64");
export const decryptText = (value: string, context: string) => decryptBytes(Buffer.from(value, "base64"), context).toString("utf8");
