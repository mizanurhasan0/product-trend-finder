/** System roles seeded by the database seed script. */
export const SYSTEM_ROLES = ["admin", "analyst", "user"] as const;
export type SystemRole = (typeof SYSTEM_ROLES)[number];

/** Permission keys follow `resource:action`. Roles map to permissions in the database. */
export const PERMISSIONS = [
  "users:read",
  "users:manage",
  "roles:manage",
  "sources:read",
  "sources:manage",
  "jobs:read",
  "jobs:manage",
  "scoring:manage",
  "ai:manage",
  "audit:read",
  "system:read",
  "catalog:manage",
  "countries:manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  locale: string;
  roles: string[];
  permissions: string[];
}
