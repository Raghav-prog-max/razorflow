import type { RoleKey } from "../generated/prisma/enums.ts";

/** The demo merchant every "Explore demo" visitor signs in to. All of it is synthetic. */
export const DEMO_MERCHANT_ID = "mer_KESARBAZAAR";

export const DEMO_USERS: { email: string; name: string; role: RoleKey }[] = [
  { email: "owner@kesarbazaar.example", name: "Meera Kulkarni", role: "OWNER" },
  { email: "admin@kesarbazaar.example", name: "Arjun Nair", role: "ADMIN" },
  { email: "dev@kesarbazaar.example", name: "Ishaan Rao", role: "DEVELOPER" },
  { email: "finance@kesarbazaar.example", name: "Priya Menon", role: "FINANCE" },
  { email: "support@kesarbazaar.example", name: "Farhan Qureshi", role: "SUPPORT" },
  { email: "viewer@kesarbazaar.example", name: "Kavya Iyer", role: "VIEWER" },
];
