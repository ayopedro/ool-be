export interface ScopeInfo {
  label: string;
  description: string;
  category: string;
  /** Scopes this one grants as well. Holding it counts as holding them. */
  includes?: readonly string[];
  /** Gives access to private information; the UI should warn before granting it. */
  sensitive?: boolean;
}

/**
 * Every scope the API checks, with the wording the admin UI shows for it.
 * The seed creates one database row per entry. Add new scopes here first.
 */
export const SCOPE_CATALOG = {
  'access:read': {
    category: 'Access & permissions',
    label: 'View access settings',
    description:
      'See permission profiles, account types and which profile a user has.',
  },
  'access:manage': {
    category: 'Access & permissions',
    label: 'Manage access',
    description:
      'Create and edit permission profiles, look up accounts and make people admins. Admins can only grant permissions they already have.',
  },
  'access:delete': {
    category: 'Access & permissions',
    label: 'Delete permission profiles',
    description:
      'Permanently delete permission profiles that no one is using. This cannot be undone.',
  },
  'audit:read': {
    category: 'Access & permissions',
    label: 'View audit log',
    description: 'See the history of changes made across the system.',
  },
  'member:read': {
    category: 'Members',
    label: 'View member records',
    description: 'See the full member list and membership overview.',
  },
  'member:edit': {
    category: 'Members',
    label: 'Edit member records',
    description: "Edit members' details.",
  },
  'member:dates:edit': {
    category: 'Members',
    label: 'Correct profile dates',
    description:
      "See and correct members' dates of birth and wedding dates. Viewing the member directory also requires View member records.",
    sensitive: true,
  },
  'children:read': {
    category: 'Members',
    label: 'View children',
    description:
      'See the children parents have added to their profiles, with their dates of birth and upcoming birthdays.',
    sensitive: true,
  },
  'children:edit': {
    category: 'Members',
    label: 'Edit children',
    description:
      'Correct or remove the children parents have added. Seeing them also requires View children.',
    sensitive: true,
  },
  'member:suspend': {
    category: 'Members',
    label: 'Suspend members',
    description: 'Suspend member accounts and reinstate them.',
  },
  'member:manage': {
    category: 'Members',
    label: 'Manage members',
    description:
      'Everything in "View member records", "Edit member records" and "Suspend members".',
    includes: ['member:read', 'member:edit', 'member:suspend'],
  },
  'member:delete': {
    category: 'Members',
    label: 'Delete members',
    description:
      "Permanently delete a member's account and personal details. Their posts stay, shown as a deactivated account. This cannot be undone.",
  },
  'reports:manage': {
    category: 'Members',
    label: 'Review reports',
    description:
      'See what members have reported, remove reported posts and comments, and dismiss reports. Suspending the person also needs Suspend members.',
  },
  'departments:view': {
    category: 'Departments',
    label: 'View all departments',
    description:
      'See every department, including archived ones and ones they are not part of.',
  },
  'departments:create': {
    category: 'Departments',
    label: 'Create departments',
    description: 'Create departments and choose their leaders.',
  },
  'departments:edit': {
    category: 'Departments',
    label: 'Edit departments',
    description: "Change a department's details.",
  },
  'departments:archive': {
    category: 'Departments',
    label: 'Archive departments',
    description: 'Archive departments and restore archived ones.',
  },
  'departments:delete': {
    category: 'Departments',
    label: 'Delete departments',
    description:
      'Permanently delete a department with its posts, requests and rotas. This cannot be undone.',
  },
  'departments:manage-members': {
    category: 'Departments',
    label: 'Manage department members',
    description: 'Add people to departments and remove them.',
  },
  'groups:write': {
    category: 'Groups',
    label: 'Manage groups',
    description: 'Create, edit and archive groups.',
  },
  'groups:delete': {
    category: 'Groups',
    label: 'Delete groups',
    description:
      'Permanently delete a group with its posts, requests and rotas. This cannot be undone.',
  },
  'groups:members:read': {
    category: 'Groups',
    label: 'View group members',
    description: 'See the members of any group, not just their own.',
  },
  'groups:members:write': {
    category: 'Groups',
    label: 'Manage group members',
    description:
      'Add and remove group members and approve or decline requests to join.',
  },
  'fellowships:create': {
    category: 'Fellowships',
    label: 'Create fellowships',
    description: 'Set up new fellowships.',
  },
  'fellowships:manage': {
    category: 'Fellowships',
    label: 'Manage fellowships',
    description:
      'Edit fellowship details and leaders, manage join requests and delete posts on fellowship walls.',
  },
  'manuals:manage': {
    category: 'Fellowships',
    label: 'Manage manuals',
    description:
      'Add, edit and delete lessons in the fellowship and Sunday school manuals.',
  },
  'questions:pastor': {
    category: 'Pastoral care',
    label: 'Answer questions for the pastor',
    description:
      'Read and answer questions sent to the pastor in the question bank, and publish answers anonymously. Questions can be personal.',
    sensitive: true,
  },
  'quizzes:manage': {
    category: 'Fellowships',
    label: 'Run quizzes',
    description:
      'Create quizzes to share by link, open and close them, and see everyone’s results, including guests’ names and emails.',
  },
  'trivia:manage': {
    category: 'Fellowships',
    label: 'Manage Bible trivia',
    description:
      'Review, edit, add and retire the daily Bible trivia questions.',
  },
  'events:write': {
    category: 'Events & announcements',
    label: 'Manage events',
    description: 'Create and edit events and upload event images.',
  },
  'announcements:write': {
    category: 'Events & announcements',
    label: 'Manage announcements',
    description:
      'Draft, publish and delete announcements and upload their images.',
  },
  'content:publish': {
    category: 'Events & announcements',
    label: 'Publish events and announcements',
    description:
      'Publish announcements and events directly and approve or reject ones submitted by others. Without it, new items wait for approval.',
  },
  'feed:moderate': {
    category: 'Events & announcements',
    label: 'Moderate the feed',
    description: "Remove members' posts from the feed.",
  },
  'bulletins:write': {
    category: 'Events & announcements',
    label: 'Publish bulletins',
    description: 'Create bulletins and upload their PDFs.',
  },
  'devotionals:manage': {
    category: 'Events & announcements',
    label: 'Manage devotionals',
    description:
      'Import the Open Heavens devotionals for a year, and remove them from the website.',
  },
  'homepage:manage': {
    category: 'Events & announcements',
    label: 'Manage the homepage',
    description:
      'Change the photo at the top of the homepage and upload new ones.',
  },
  'settings:manage': {
    category: 'Events & announcements',
    label: 'Manage church settings',
    description:
      'Show a banner across the website and portal, and change the giving account details and the prayer line number.',
  },
  'livestream:manage': {
    category: 'Events & announcements',
    label: 'Manage livestream',
    description: 'Change the livestream settings.',
  },
  'newsletter:send': {
    category: 'Newsletter & email',
    label: 'Send newsletters',
    description:
      'Send newsletters, check their progress and retry or cancel them.',
  },
  'email-settings:manage': {
    category: 'Newsletter & email',
    label: 'Manage email settings',
    description:
      'Change the settings for sign-in and newsletter emails, and cancel newsletters being sent.',
  },
  'helpbank:moderate': {
    category: 'Pastoral care',
    label: 'Moderate the Help Bank',
    description:
      'Review Help Bank offers before they are listed, and read and update private requests for help.',
    sensitive: true,
  },
  'testimonies:moderate': {
    category: 'Pastoral care',
    label: 'Moderate testimonies',
    description: 'Review submitted testimonies and approve or reject them.',
  },
  'newcomers:manage': {
    category: 'Pastoral care',
    label: 'Follow up new members',
    description:
      'See new members and first-time visitors, add notes, mark their progress and invite them to create an account.',
    sensitive: true,
  },
  'counselling:read': {
    category: 'Pastoral care',
    label: 'View counselling requests',
    description:
      'Read counselling requests. These are private, so grant this only to pastoral staff.',
    sensitive: true,
  },
  'feedback:read': {
    category: 'Pastoral care',
    label: 'View feedback',
    description: 'Read the private feedback members have submitted.',
    sensitive: true,
  },
} as const satisfies Record<string, ScopeInfo>;

export type ScopeName = keyof typeof SCOPE_CATALOG;

export const SCOPE_NAMES = Object.keys(SCOPE_CATALOG) as ScopeName[];

export function isKnownScope(name: string): name is ScopeName {
  return Object.hasOwn(SCOPE_CATALOG, name);
}

/** Scopes whose holders also count as holding `name`. */
export function scopesGranting(name: string): string[] {
  return SCOPE_NAMES.filter((candidate) =>
    (SCOPE_CATALOG[candidate] as ScopeInfo).includes?.includes(name),
  );
}

/** Adds every scope the given ones include. */
export function expandScopes(names: string[]): string[] {
  const result = new Set(names);
  for (const name of names) {
    if (!isKnownScope(name)) continue;
    for (const included of (SCOPE_CATALOG[name] as ScopeInfo).includes ?? [])
      result.add(included);
  }
  return [...result];
}

export function describeScope<T extends { name: string }>(scope: T) {
  const info: ScopeInfo = isKnownScope(scope.name)
    ? SCOPE_CATALOG[scope.name]
    : { label: scope.name, description: '', category: 'Other' };
  return {
    ...scope,
    label: info.label,
    description: info.description,
    category: info.category,
    includes: [...(info.includes ?? [])],
    sensitive: info.sensitive ?? false,
  };
}
