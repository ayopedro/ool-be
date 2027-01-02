import type { SchemaObject } from '@nestjs/swagger';
import {
  AgeBand,
  MemberGender,
  NotificationTargetKind,
  NotificationType,
} from '../generated/prisma/enums';

const text: SchemaObject = { type: 'string' };
const id: SchemaObject = { type: 'string', format: 'uuid' };
const integer: SchemaObject = { type: 'integer' };
const boolean: SchemaObject = { type: 'boolean' };
const dateTime: SchemaObject = { type: 'string', format: 'date-time' };
const nullableText: SchemaObject = { type: 'string', nullable: true };
const nullableId: SchemaObject = {
  type: 'string',
  format: 'uuid',
  nullable: true,
};
const nullableDateTime: SchemaObject = {
  type: 'string',
  format: 'date-time',
  nullable: true,
};

export function object(
  properties: Record<string, SchemaObject>,
  optional: string[] = [],
): SchemaObject {
  return {
    type: 'object',
    required: Object.keys(properties).filter((key) => !optional.includes(key)),
    properties,
  };
}
export function array(items: SchemaObject): SchemaObject {
  return { type: 'array', items };
}
export function page(items: SchemaObject): SchemaObject {
  return object({ items: array(items), nextCursor: nullableText });
}

export const simpleMember = object({ id, firstName: text, lastName: text });
const testimonyStatus: SchemaObject = {
  type: 'string',
  enum: ['PENDING', 'APPROVED', 'REJECTED'],
};
export const submittedTestimony = object({
  id,
  content: text,
  anonymous: boolean,
  status: testimonyStatus,
  createdAt: dateTime,
});
export const moderationTestimony = object({
  ...submittedTestimony.properties,
  author: simpleMember,
});
export const publicTestimony = object({
  id,
  content: text,
  authorName: nullableText,
  createdAt: dateTime,
});
/** How many of each reaction, and the viewer's own (if any). */
function reactionFields() {
  return {
    reactionCounts: object({
      LIKE: integer,
      LOVE: integer,
      PRAY: integer,
      CELEBRATE: integer,
      LAUGH: integer,
    }),
    myReaction: {
      type: 'string',
      enum: ['LIKE', 'LOVE', 'PRAY', 'CELEBRATE', 'LAUGH'],
      nullable: true,
    },
  } satisfies Record<string, SchemaObject>;
}
export const testimonyWallItem = object({
  id,
  content: text,
  authorName: nullableText,
  anonymous: boolean,
  status: { type: 'string', enum: ['PENDING', 'APPROVED', 'REJECTED'] },
  isOwner: boolean,
  createdAt: dateTime,
  ...reactionFields(),
});
export const scope = object({ id, name: text });
export const permissionScope = object({
  id,
  name: { type: 'string', description: 'Identifier the API checks.' },
  label: { type: 'string', description: 'Display name for the UI.' },
  description: {
    type: 'string',
    description: 'Plain-language summary of what the permission allows.',
  },
  category: { type: 'string', description: 'Heading to group it under.' },
});
export const profile = object({
  id,
  name: text,
  description: nullableText,
  scopes: array(permissionScope),
});
export const userAccess = object({
  id,
  role: text,
  roles: array(text),
  isSuperAdmin: { type: 'boolean' },
  permissionProfiles: array(scope),
});
export const accountLookup = object({
  id,
  email: text,
  firstName: nullableText,
  lastName: nullableText,
  role: { type: 'string', enum: ['member', 'worker', 'admin'] },
  roles: array({ type: 'string', enum: ['member', 'worker', 'admin'] }),
  permissionProfiles: array(text),
});
export const idResult = object({ id });

export const group = object({
  id,
  slug: nullableText,
  name: text,
  tagline: text,
  description: text,
  leader: text,
  activities: text,
  image: nullableText,
  audience: nullableText,
  hue: nullableText,
  access: text,
  isPrivate: { type: 'boolean' },
  archivedAt: nullableDateTime,
});
export const groupRequest = object({ createdAt: dateTime, group });
export const groupMember = object({ member: simpleMember });
export const groupMemberRequest = object({
  createdAt: dateTime,
  member: simpleMember,
});

export const manualYear = object({
  startYear: integer,
  endYear: integer,
  label: text,
});
export const manualLesson = object({
  id,
  title: text,
  content: text,
  startYear: integer,
  position: integer,
  createdAt: dateTime,
  updatedAt: dateTime,
});

const departmentFields = {
  id,
  slug: text,
  name: text,
  tagline: text,
  description: text,
  leaderName: text,
  leaderMemberId: nullableId,
  leaderUserId: nullableId,
  activities: array(text),
  image: nullableText,
  hue: nullableText,
  isPublic: boolean,
  archived: boolean,
  leader: text,
};
export const department = object(departmentFields);
export const departmentEligibleLeader = object({ id, name: text });
export const publicDepartment = object({
  id,
  slug: text,
  name: text,
  tagline: text,
  description: text,
  leaderName: text,
  activities: array(text),
  image: nullableText,
  hue: nullableText,
});
export const departmentDetail = object({
  ...departmentFields,
  members: array(simpleMember),
});
export const departmentMembership = object({ departmentId: id, memberId: id });

export const event = object({
  id,
  title: text,
  description: nullableText,
  date: text,
  times: text,
  startsAt: nullableDateTime,
  startTimezone: nullableText,
  location: nullableText,
  imageUrl: nullableText,
  imageAlt: nullableText,
  calendarUrl: nullableText,
  registrationUrl: nullableText,
  status: {
    type: 'string',
    enum: ['DRAFT', 'PENDING_APPROVAL', 'PUBLISHED'],
  },
  createdAt: dateTime,
});
export const announcement = object({
  id,
  title: text,
  body: text,
  date: nullableText,
  time: {
    ...nullableText,
    description: 'Local wall time in 24-hour HH:mm format, without a timezone.',
    example: '09:30',
  },
  location: nullableText,
  imageUrl: nullableText,
  imageAlt: nullableText,
  status: {
    type: 'string',
    enum: ['DRAFT', 'PENDING_APPROVAL', 'PUBLISHED'],
  },
  eventId: nullableId,
  createdAt: dateTime,
  publishedAt: {
    ...nullableDateTime,
    description:
      'Publication time; null for drafts and historical announcements with unknown publication time.',
  },
});
export const createdEvent = object({
  event,
  announcement: { ...announcement, nullable: true },
});

const memberFields = {
  id,
  firstName: text,
  lastName: text,
  name: text,
  /** Null when the member chose not to share it with other members. */
  email: nullableText,
  phone: nullableText,
  occupation: {
    ...nullableText,
    description:
      'Null unless the member shows it, except to admins and themselves.',
  },
  gender: {
    type: 'string',
    enum: Object.values(MemberGender),
  } satisfies SchemaObject,
  ageBand: {
    type: 'string',
    enum: [...Object.values(AgeBand), null],
    nullable: true,
  } satisfies SchemaObject,
};
export const member = object(memberFields);
export const adminMember = object({
  ...memberFields,
  status: { type: 'string', enum: ['ACTIVE', 'INACTIVE', 'SUSPENDED'] },
  lastLogin: nullableDateTime,
});
export const ownMember = object({
  ...memberFields,
  title: nullableText,
  addressByTitle: boolean,
  bio: nullableText,
  occupationVisible: boolean,
  birthday: {
    type: 'string',
    nullable: true,
    example: '03-14',
    description: 'Day and month (MM-DD); no year is kept.',
  } satisfies SchemaObject,
  weddingDate: { type: 'string', format: 'date', nullable: true },
  celebrationsVisible: boolean,
  emailVisible: boolean,
  phoneVisible: boolean,
});
export const celebration = object(
  {
    memberId: id,
    firstName: text,
    lastName: text,
    name: text,
    type: { type: 'string', enum: ['BIRTHDAY', 'WEDDING_ANNIVERSARY'] },
    month: integer,
    day: integer,
    date: { type: 'string', format: 'date' },
    daysAway: integer,
    partner: {
      ...object({ memberId: id, firstName: text, lastName: text }),
      description:
        'For a couple’s anniversary, the other spouse; name then holds both names.',
    },
  },
  ['partner'],
);
export function memberPage(item: SchemaObject): SchemaObject {
  return object({
    data: array(item),
    total: integer,
    page: integer,
    pageSize: integer,
    totalPages: integer,
  });
}
const count = object({ _all: integer });
export const memberOverview = object({
  total: integer,
  active: integer,
  inactive: integer,
  suspended: integer,
  gender: array(
    object({
      gender: { type: 'string', enum: Object.values(MemberGender) },
      _count: count,
    }),
  ),
  ageBands: array(
    object({
      ageBand: { type: 'string', enum: Object.values(AgeBand) },
      _count: count,
    }),
  ),
});

export const notification = object({
  id,
  type: { type: 'string', enum: Object.values(NotificationType) },
  title: text,
  body: text,
  createdAt: dateTime,
  readAt: nullableDateTime,
  target: object(
    {
      kind: { type: 'string', enum: Object.values(NotificationTargetKind) },
      id,
      fellowshipId: id,
    },
    ['fellowshipId'],
  ),
});
export const notificationPreferences = object({
  notificationsOn: { type: 'boolean' },
  mutedTypes: array({ type: 'string', enum: Object.values(NotificationType) }),
  mutedFellowshipIds: array(id),
});
export const auditEvent = object({
  id,
  action: text,
  userId: id,
  actor: text,
  targetId: { type: 'string', nullable: true },
  targetLabel: { type: 'string', nullable: true },
  createdAt: dateTime,
});
export const campaignStatus = object({
  id,
  documentId: text,
  revision: text,
  status: {
    type: 'string',
    enum: ['processing', 'completed_with_unknown', 'completed', 'cancelled'],
  },
  counts: object({
    pending: integer,
    sending: integer,
    accepted: integer,
    unknown: integer,
    skipped: integer,
  }),
});

export const fellowshipRequest = object({
  createdAt: dateTime,
  fellowship: object({ id, slug: text, name: text, area: text }),
});
export const fellowshipMemberRequest = object({
  createdAt: dateTime,
  member: object({ id, userId: id, firstName: text, lastName: text }),
});
export const fellowshipMember = object({
  id,
  firstName: text,
  lastName: text,
  joinedAt: { ...dateTime, nullable: true },
  isLeader: { type: 'boolean' },
  permissions: {
    type: 'array',
    items: { type: 'string', enum: ['ROTA', 'REQUESTS', 'WALL'] },
    description: 'What the leader has handed them',
  },
});
export const fellowshipLocation = object({
  venueName: nullableText,
  address: nullableText,
});
const author = object({ id, memberId: id, displayName: text });
const fellowshipPostFields = {
  id,
  parentId: nullableId,
  content: text,
  createdAt: dateTime,
  author,
};
export const fellowshipPost = object(fellowshipPostFields);
export const fellowshipPostWithReplies = object({
  ...fellowshipPostFields,
  // Top-level posts take reactions, through the feed's reaction endpoints (type FELLOWSHIP_POST).
  ...reactionFields(),
  replies: array(fellowshipPost),
  repliesNextCursor: nullableText,
});
export const fellowshipMembership = object({
  status: { type: 'string', enum: ['LEADER', 'MEMBER', 'PENDING'] },
});
export const approvedFellowshipMembership = object({
  status: { type: 'string', enum: ['MEMBER'] },
});

export const adminDashboard = object({
  panels: {
    ...array({
      type: 'string',
      enum: [
        'members',
        'activity',
        'events',
        'celebrations',
        'announcements',
        'trivia',
        'audit',
      ],
    }),
    description:
      'The panels this admin can see. Data for the others is null. See dashboard-panels.ts for the permission behind each.',
  },
  members: {
    ...object({
      ...memberOverview.properties,
      lastSeen: object({
        week: integer,
        month: integer,
        quarter: integer,
        older: integer,
        never: integer,
      }),
    }),
    nullable: true,
    description: 'Null without member:read or member:manage.',
  },
  activity: {
    ...array(
      object({
        weekStart: { type: 'string', format: 'date' },
        posts: integer,
        recognitions: integer,
        testimonies: integer,
      }),
    ),
    nullable: true,
    description: 'Null without feed:moderate or testimonies:moderate.',
  },
  attention: array(
    object({ key: text, label: text, count: integer, href: text }),
  ),
  upcomingEvents: {
    ...array(
      object({
        id,
        title: text,
        date: { type: 'string', format: 'date' },
        startsAt: nullableDateTime,
        location: nullableText,
        team: {
          ...nullableText,
          description:
            'The department or group the event is for; null for church events.',
        },
      }),
    ),
    nullable: true,
    description: 'Null without events:write or content:publish.',
  },
  celebrations: {
    ...array(celebration),
    nullable: true,
    description: 'Null without member:read or member:manage.',
  },
  recentActivity: {
    ...array(
      object({
        id,
        action: text,
        actor: text,
        target: nullableText,
        createdAt: dateTime,
      }),
    ),
    nullable: true,
    description: 'Null without audit:read.',
  },
  announcements: {
    ...array(object({ id, title: text, publishedAt: nullableDateTime })),
    nullable: true,
    description: 'Null without announcements:write or content:publish.',
  },
  engagement: {
    ...object({
      members: integer,
      activeToday: integer,
      activeWeek: integer,
      activeMonth: integer,
      daily: array(
        object({
          date: { type: 'string', format: 'date' },
          active: integer,
          signIns: integer,
        }),
      ),
      joined: array(
        object({
          weekStart: { type: 'string', format: 'date' },
          count: integer,
        }),
      ),
      joinedThisMonth: integer,
      joinedLastMonth: integer,
    }),
    nullable: true,
    description:
      'Members using Oasis Connect (UK days). Null without member:read. `joined` counts members by their first day in the app.',
  },
  trivia: {
    ...object({
      question: {
        ...object({ text: text, reference: nullableText }),
        nullable: true,
      },
      answeredToday: integer,
      correctToday: integer,
      playersThisWeek: integer,
      playersLastWeek: integer,
      daily: array(
        object({
          date: { type: 'string', format: 'date' },
          answered: integer,
          correct: integer,
        }),
      ),
      questionsLeft: integer,
      activeQuestions: integer,
    }),
    nullable: true,
    description:
      'Bible trivia over the last 14 UK days. Null without trivia:manage. `question` is null until someone opens today’s trivia.',
  },
});
