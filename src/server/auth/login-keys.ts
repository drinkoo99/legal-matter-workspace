import { sha256Hex } from "./crypto";

/** What a login attempt is throttled by. Only SHA-256 hashes of these keys are stored. */
export type LoginKeys = { email: string; ip: string | null };

export function loginKeyHashes(keys: LoginKeys): { email: string; ip: string | null } {
  return {
    email: sha256Hex(`email:${keys.email.trim().toLowerCase()}`),
    ip: keys.ip ? sha256Hex(`ip:${keys.ip}`) : null,
  };
}
