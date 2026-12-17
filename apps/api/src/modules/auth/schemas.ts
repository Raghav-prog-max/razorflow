import { z } from "zod";

const email = z.string().trim().toLowerCase().email("Enter a valid email address.").max(254);

/** Length beats composition rules; the common-password list catches the rest. */
export const password = z
  .string()
  .min(10, "Use at least 10 characters.")
  .max(128, "Use at most 128 characters.")
  .refine((p) => !COMMON.has(p.toLowerCase()), "This password is too common.")
  .refine((p) => new Set(p).size >= 5, "Use more varied characters.");

const COMMON = new Set([
  "password123", "1234567890", "qwertyuiop", "password@123", "iloveyou12", "welcome@123", "admin@1234",
  "razorflow1", "india@1234", "letmein123",
]);

export const loginSchema = z.object({ email, password: z.string().min(1).max(128) });
export const signupSchema = z.object({
  name: z.string().trim().min(2).max(80),
  company: z.string().trim().min(2).max(120),
  email,
  password,
});
export const demoSchema = z.object({
  role: z.enum(["OWNER", "ADMIN", "DEVELOPER", "FINANCE", "SUPPORT", "VIEWER"]).default("OWNER"),
});
export const forgotSchema = z.object({ email });
export const resetSchema = z.object({ token: z.string().min(20).max(200), password });
