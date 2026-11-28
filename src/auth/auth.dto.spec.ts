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

  it.each([
    'alllowercase123!',
    'ALLUPPERCASE123!',
    'NoDigitsHere!',
    'NoSymbols123',
    'Été123456789!',
    'ValidPass123🙂',
    'Aa1!',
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

  it.each(['ValidPassword123!', 'NoSymbols123 '])(
    'accepts a compliant new password',
    (password) => {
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
    },
  );
});
