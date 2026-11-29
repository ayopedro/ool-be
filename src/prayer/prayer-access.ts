export const DEFAULT_PRAYER_DEPARTMENT_SLUG = 'intercessors';

export type PrayerAccess = { canView: boolean; canManage: boolean };

/**
 * Prayer requests are personal, so the wall is limited to the intercessors department
 * (its members and leader) and super admins. The team sees contact details on named requests
 * so anyone can follow up; anonymous requests never show them.
 */
export function prayerAccess(input: {
  isSuperAdmin: boolean;
  isDepartmentMember: boolean;
  isDepartmentLeader: boolean;
}): PrayerAccess {
  const canManage = input.isSuperAdmin || input.isDepartmentLeader;
  return { canView: canManage || input.isDepartmentMember, canManage };
}

export function prayerDepartmentSlug(env: NodeJS.ProcessEnv = process.env) {
  return (
    env.PRAYER_WALL_DEPARTMENT_SLUG?.trim() || DEFAULT_PRAYER_DEPARTMENT_SLUG
  );
}
