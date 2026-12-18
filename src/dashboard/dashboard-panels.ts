import {
  hasScope,
  type AuthenticatedUser,
} from '../auth/authenticated-request';

/**
 * Who sees each panel of the admin overview: an admin holding any one of its permissions.
 * Every admin has the overview; they see only the panels their permissions cover, and the API
 * leaves out the data for the rest.
 */
export const PANEL_SCOPES = {
  /** Member numbers, who's active, membership and who we are. */
  members: ['member:read', 'member:manage'],
  /** Posts, recognitions and testimonies shared each week. */
  activity: ['feed:moderate', 'testimonies:moderate'],
  /** Upcoming events. */
  events: ['events:write', 'content:publish'],
  /** Members' birthdays and anniversaries this week. */
  celebrations: ['member:read', 'member:manage'],
  /** Recently published announcements. */
  announcements: ['announcements:write', 'content:publish'],
  /** How the church is playing Bible trivia. */
  trivia: ['trivia:manage'],
  /** What admins and members have been doing. */
  audit: ['audit:read'],
} as const satisfies Record<string, readonly string[]>;

export type OverviewPanel = keyof typeof PANEL_SCOPES;

export function canSeePanel(user: AuthenticatedUser, panel: OverviewPanel) {
  return PANEL_SCOPES[panel].some((scope) => hasScope(user, scope));
}

/** Every panel this admin can see, in a fixed order. */
export function visiblePanels(user: AuthenticatedUser): OverviewPanel[] {
  return (Object.keys(PANEL_SCOPES) as OverviewPanel[]).filter((panel) =>
    canSeePanel(user, panel),
  );
}
