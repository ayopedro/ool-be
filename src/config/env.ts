export function env(name: string, defaultValue: string): string;
export function env(name: string, defaultValue?: string): string | undefined;
export function env(name: string, defaultValue?: string): string | undefined {
  return process.env[name] ?? defaultValue;
}

env.require = (name: string, defaultValue?: string): string => {
  const value = env(name, defaultValue);
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
};
