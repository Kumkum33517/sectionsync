/**
 * POST /api/reset-password
 * Sends a password-reset email via the Supabase admin API.
 * Only works for emails that exist in students or admins tables.
 */
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { adminSupabase } from "./_supabase-admin";
import { handleCors, getIp, checkRateLimit } from "./_utils";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (handleCors(req, res)) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed." });

  const { email } = req.body ?? {};
  if (!email || typeof email !== "string") {
    return res.status(400).json({ error: "Email is required." });
  }
  const em = email.trim().toLowerCase();

  // Rate limit — 3 reset attempts per email per hour
  const ip = getIp(req);
  const rl = await checkRateLimit({
    action: "reset_password", email: em, ip,
    perEmailLimit: 3, perIpLimit: 10, windowMinutes: 60,
  });
  if (rl.limited) return res.status(429).json({ error: "Too many reset attempts. Try again later." });

  // Only send if the email belongs to a known student or admin
  const [{ data: student }, { data: admin }] = await Promise.all([
    adminSupabase.from("students").select("id").eq("email", em).maybeSingle(),
    adminSupabase.from("admins").select("id").eq("email", em).maybeSingle(),
  ]);

  if (!student && !admin) {
    // Don't reveal whether the email exists — return success either way
    return res.status(200).json({ ok: true });
  }

  // resetPasswordForEmail sends the email directly via Supabase's email service
  // @ts-ignore — TS5 type compat
  const { error } = await adminSupabase.auth.resetPasswordForEmail(em, {
    redirectTo: `${process.env.VITE_SITE_URL ?? "https://sectionsync.vercel.app"}/`,
  });

  if (error) {
    console.error("[reset-password] resetPasswordForEmail error:", error.message);
    // Still return 200 — don't leak whether email exists
    return res.status(200).json({ ok: true });
  }

  return res.status(200).json({ ok: true });
}
