import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { ChangePasswordDto, CompletePasswordDto, SignupDto } from './auth.dto';

describe('signup and password validation', () => {
  it('accepts names of 30 characters and rejects longer names', () => {
    const signup = Object.assign(new SignupDto(), {
      email: 'person@example.test',
      firstName: 'a'.repeat(30),
      lastName: 'b'.repeat(30),
    });
    expect(validateSync(signup)).toHaveLength(0);
    signup.firstName += 'a';
    signup.lastName += 'b';
    expect(
      validateSync(signup)
        .map((error) => error.property)
        .sort(),
    ).toEqual(['firstName', 'lastName']);
  });

  it('takes an optional true or false for agreeing to the terms', () => {
    const signup = Object.assign(new SignupDto(), {
      email: 'person@example.test',
      firstName: 'Ada',
      lastName: 'Lovelace',
    });
    expect(validateSync(signup)).toHaveLength(0);
    expect(validateSync(Object.assign(signup, { acceptTerms: true }))).toEqual(
      [],
    );
    expect(
      validateSync(Object.assign(signup, { acceptTerms: 'yes' })).map(
        (error) => error.property,
      ),
    ).toEqual(['acceptTerms']);
  });

  it.each([
    'short1a',
    'no digits here',
    '12345678',
    '!!!!????',
    '        ',
    '🙂🙂🙂🙂🙂🙂🙂1',
    'password1',
    'Password123!',
    'QWERTY123',
    'abcd1234',
    'abcdefg1',
  ])(
    'rejects invalid new password %s for signup, reset and change',
    (password) => {
      const complete = Object.assign(new CompletePasswordDto(), {
        token: 'token',
        password,
      });
      const change = Object.assign(new ChangePasswordDto(), {
        currentPassword: 'existing',
        newPassword: password,
      });
      expect(
        validateSync(complete).some((error) => error.property === 'password'),
      ).toBe(true);
      expect(
        validateSync(change).some((error) => error.property === 'newPassword'),
      ).toBe(true);
    },
  );

  it.each([
    'tr4ilmix',
    'alllowercase123',
    'passphrase with spaces 4',
    'Été123456789',
    'ValidPass123🙂',
    'pässwörd1',
    '密码密码密码密码1',
    'line\nbreak 1',
    '🙂🙂🙂🙂🙂🙂a1',
    'ValidPassword123!',
  ])('accepts a compliant new password', (password) => {
    expect(
      validateSync(
        Object.assign(new CompletePasswordDto(), {
          token: 'token',
          password,
        }),
      ),
    ).toHaveLength(0);
    expect(
      validateSync(
        Object.assign(new ChangePasswordDto(), {
          currentPassword: 'existing',
          newPassword: password,
        }),
      ),
    ).toHaveLength(0);
  });
});
