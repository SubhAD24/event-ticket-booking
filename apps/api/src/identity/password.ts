import { argon2, randomBytes, timingSafeEqual } from "node:crypto";

const prefix = "$argon2id$v=19$m=19456,t=2,p=1$";
const encode = (bytes: Buffer) => bytes.toString("base64").replace(/=+$/, "");

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2("argon2id", {
      message: password, nonce: salt, memory: 19456, passes: 2, parallelism: 1, tagLength: 32,
    }, (error, key) => error ? reject(error) : resolve(key));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return prefix + encode(salt) + "$" + encode(await derive(password, salt));
}

// Missing accounts still perform the same password derivation as registered accounts.
const dummyHash = prefix + encode(Buffer.alloc(16)) + "$" + encode(Buffer.alloc(32));

export async function verifyPassword(password: string, stored: string = dummyHash): Promise<boolean> {
  if (!stored.startsWith(prefix)) return false;
  const parts = stored.slice(prefix.length).split("$");
  if (parts.length !== 2) return false;
  const salt = Buffer.from(parts[0], "base64");
  const expected = Buffer.from(parts[1], "base64");
  if (salt.length !== 16 || expected.length !== 32) return false;
  return timingSafeEqual(expected, await derive(password, salt));
}
