/**
 * Browser-side password derivation. The password never leaves the device:
 * PBKDF2 stretches it into a 32-byte key, and only that key is sent to the
 * Worker (which peppers and hashes it again before storing).
 */

export const PASSWORD_ITERATIONS = 210_000;

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(bin);
}

export async function deriveClientKey(
  email: string,
  password: string,
  iterations = PASSWORD_ITERATIONS
): Promise<string> {
  const enc = new TextEncoder();
  const salt = await crypto.subtle.digest(
    "SHA-256",
    enc.encode(`terrastium-auth-v1:${email.trim().toLowerCase()}`)
  );
  const material = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: new Uint8Array(salt),
      iterations,
    },
    material,
    256
  );
  return bytesToBase64(new Uint8Array(bits));
}
