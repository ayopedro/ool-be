import type { ValidationError } from 'class-validator';
import { createHash, createHmac } from 'node:crypto';

export class AppUtilities {
  static hashRefreshToken(token: string): string {
    return this.hashOpaqueToken(token);
  }

  static hashOpaqueToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  static hashVerificationCode(
    id: string,
    code: string,
    secret: string,
  ): string {
    return createHmac('sha256', secret).update(`${id}:${code}`).digest('hex');
  }

  static redactSecrets(value: unknown): unknown {
    const seen = new WeakSet<object>();
    const secretKey =
      /password|passphrase|secret|token|authorization|cookie|apikey|accesskey|privatekey|credential|otp|passcode|verificationcode/i;

    const redact = (item: unknown): unknown => {
      if (item === null || typeof item !== 'object') return item;
      if (seen.has(item)) return '[Circular]';

      seen.add(item);
      const result = Array.isArray(item)
        ? item.map(redact)
        : Object.fromEntries(
            Object.entries(item).map(([key, entry]) => [
              key,
              secretKey.test(key.replace(/[^a-z0-9]/gi, ''))
                ? '[REDACTED]'
                : redact(entry),
            ]),
          );
      seen.delete(item);
      return result;
    };

    return redact(value);
  }

  static formatValidationErrors(
    errors: ValidationError[],
  ): Record<string, string[]> {
    const formatted: Record<string, string[]> = Object.create(null);

    const visit = (error: ValidationError, parent = ''): void => {
      const path = [parent, error.property].filter(Boolean).join('.');
      if (error.constraints) {
        const key = path || '$';
        formatted[key] = [
          ...(formatted[key] ?? []),
          ...Object.values(error.constraints),
        ];
      }
      error.children?.forEach((child) => visit(child, path));
    };

    errors.forEach((error) => visit(error));
    return formatted;
  }
}
