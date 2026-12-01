
const encoder = new TextEncoder();

// Cloudflare Workers PBKDF2 limit
const ITERATIONS = 100000;

function toHex(bytes) {
  return [...new Uint8Array(bytes)]
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
}

function fromHex(hex) {
  if (
    typeof hex !== "string" ||
    !/^[0-9a-f]+$/i.test(hex) ||
    hex.length % 2
  ) {
    return new Uint8Array();
  }

  return new Uint8Array(
    hex.match(/.{2}/g).map(x => parseInt(x, 16))
  );
}

export function randomSalt() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return toHex(bytes);
}

export async function hashSecret(secret, saltHex) {
  const salt = fromHex(saltHex);

  if (salt.length !== 16) {
    throw new Error("Invalid password salt.");
  }

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: ITERATIONS,
      hash: "SHA-256"
    },
    key,
    256
  );

  return toHex(bits);
}

export function safeEqual(a, b) {
  const x = fromHex(String(a || ""));
  const y = fromHex(String(b || ""));

  if (x.length !== y.length || !x.length) {
    return false;
  }

  let diff = 0;

  for (let i = 0; i < x.length; i++) {
    diff |= x[i] ^ y[i];
  }

  return diff === 0;
}

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });

export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
