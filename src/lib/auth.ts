import crypto from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

const COOKIE = "ca_session";

function token(): string {
  const pw = process.env.APP_PASSWORD;
  if (!pw) throw new Error("APP_PASSWORD орнатылмаған (.env файлын қараңыз).");
  return crypto.createHmac("sha256", pw).update("content-agent-session").digest("hex");
}

export async function isAuthed(): Promise<boolean> {
  const value = (await cookies()).get(COOKIE)?.value;
  if (!value) return false;
  const expected = Buffer.from(token());
  const got = Buffer.from(value);
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

export async function requireAuth() {
  if (!(await isAuthed())) redirect("/login");
}

export async function signIn(password: string): Promise<boolean> {
  const pw = process.env.APP_PASSWORD ?? "";
  const a = Buffer.from(password);
  const b = Buffer.from(pw);
  if (!pw || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  (await cookies()).set(COOKIE, token(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return true;
}

export async function signOut() {
  (await cookies()).delete(COOKIE);
}
