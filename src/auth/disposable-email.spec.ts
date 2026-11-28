import { describe, expect, it } from 'vitest';
import { isDisposableEmail } from './disposable-email';

describe('disposable email domains', () => {
  it.each([
    ['person@mailinator.com', true],
    [' person@Sub.MAILINATOR.com ', true],
    ['person@mailinator.com.', true],
    ['person@mailinator.com.example.com', false],
    ['person@examplemailinator.com', false],
    ['person@gmail.com', false],
    ['mailinator.com', false],
  ])('checks %s', (email, expected) => {
    expect(isDisposableEmail(email)).toBe(expected);
  });
});
