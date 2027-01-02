import type { SchemaObject } from '@nestjs/swagger';
import { array, memberPage, object } from '../common/swagger-models';

const text: SchemaObject = { type: 'string' };
const integer: SchemaObject = { type: 'integer' };
const date: SchemaObject = { type: 'string', format: 'date' };
const id: SchemaObject = { type: 'string', format: 'uuid' };

export const childSchema = object({
  id,
  firstName: text,
  lastName: text,
  name: text,
  birthday: { type: 'string', example: '05-14', nullable: true },
  ageBand: {
    type: 'string',
    enum: ['UNDER_5', 'AGE_5_10', 'AGE_11_14', 'AGE_15_17'],
    nullable: true,
  },
  gender: { type: 'string', enum: ['MALE', 'FEMALE', 'UNSPECIFIED'] },
  canHaveAccount: { type: 'boolean' },
  account: {
    ...object({
      memberId: text,
      status: { type: 'string', enum: ['invited', 'joined'] },
    }),
    nullable: true,
  },
  linkRequested: { ...object({ name: text }), nullable: true },
  grownUp: { type: 'boolean' },
  birthdayShared: { type: 'boolean' },
  nextBirthday: {
    ...object({ month: integer, day: integer, date, daysAway: integer }),
    nullable: true,
  },
  guardians: array(object({ memberId: id, name: text })),
});

export const childList = array(childSchema);
export const familyPage = memberPage(
  object({
    id,
    name: text,
    parents: array(
      object({
        memberId: { ...id, nullable: true },
        name: text,
        photoUrl: { type: 'string', nullable: true },
        hasAccount: { type: 'boolean' },
      }),
    ),
    children: childList,
  }),
);
export const removedChild = object({ name: text });
export const invitedChild = object({
  name: text,
  email: text,
  status: { type: 'string', enum: ['invited', 'requested'] },
});
export const childLinkRequests = array(
  object({ childId: id, childName: text, parents: array(text) }),
);
export const parentList = array(
  object({
    memberId: text,
    firstName: text,
    lastName: text,
    name: text,
    photoUrl: { type: 'string', nullable: true },
  }),
);

/** A child's birthday a guardian chose to share with the church. Never their year or age. */
export const sharedChildBirthday = object({
  childId: id,
  firstName: text,
  lastName: text,
  name: text,
  month: integer,
  day: integer,
  date,
  daysAway: integer,
  parents: array(object({ memberId: id, name: text })),
  mine: { type: 'boolean' },
});
export const sharedChildBirthdays = array(sharedChildBirthday);
