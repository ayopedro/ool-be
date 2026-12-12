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
  dateOfBirth: date,
  age: integer,
  canHaveAccount: { type: 'boolean' },
  nextBirthday: object({
    month: integer,
    day: integer,
    date,
    daysAway: integer,
    turning: integer,
  }),
  guardians: array(object({ memberId: id, name: text })),
});

export const childList = array(childSchema);
export const childPage = memberPage(childSchema);
export const removedChild = object({ name: text });
export const invitedChild = object({ name: text, email: text });
