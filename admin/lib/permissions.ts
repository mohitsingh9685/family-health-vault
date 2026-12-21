export const permissions = {
  overview: "View dashboard and activity",
  families: "View and manage families",
  users: "View and manage family users",
  plans: "Manage subscription plans",
  billing: "View billing and manage renewals",
} as const;

export type Permission = keyof typeof permissions;
export type AdminPermission = Permission | "admins";

export type AdminAccess = {
  superAdmin: boolean;
  permissions: readonly string[];
};

export function canAccess(admin: AdminAccess, permission: AdminPermission) {
  return admin.superAdmin || (permission !== "admins" && admin.permissions.includes(permission));
}
