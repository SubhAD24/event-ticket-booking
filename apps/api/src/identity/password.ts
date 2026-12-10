import { argon2, randomBytes } from "node:crypto";

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const digest = await new Promise<Buffer>((resolve, reject) => {
    argon2("argon2id", {
      message: password, nonce: salt, memory: 19456, passes: 2, parallelism: 1, tagLength: 32,
    }, (error, key) => error ? reject(error) : resolve(key));
  });
  const encode = (bytes: Buffer) => bytes.toString("base64").replace(/=+$/, "");
  return ["", "argon2id", "v=19", "m=19456,t=2,p=1", encode(salt), encode(digest)].join("$");
}
