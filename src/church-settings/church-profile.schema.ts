import type { SchemaObject } from '@nestjs/swagger';

const text = { type: 'string' } as const;
const maybe = { type: 'string', nullable: true } as const;

/** The church profile as the API returns it. */
export const churchProfileSchema: SchemaObject = {
  type: 'object',
  required: [
    'name',
    'formalName',
    'streetAddress',
    'town',
    'postcode',
    'mapUrl',
    'services',
    'address',
  ],
  properties: {
    name: text,
    formalName: text,
    venueName: maybe,
    streetAddress: text,
    town: text,
    postcode: text,
    email: maybe,
    phone: { ...maybe, description: 'From the church phone setting.' },
    mapUrl: text,
    foundedYear: { type: 'integer', nullable: true },
    address: { ...text, description: 'The whole address on one line.' },
    services: {
      type: 'array',
      items: {
        type: 'object',
        required: ['name', 'day', 'times', 'online'],
        properties: {
          name: text,
          day: text,
          times: { type: 'array', items: text },
          online: { type: 'boolean' },
          note: maybe,
        },
      },
    },
  },
};
