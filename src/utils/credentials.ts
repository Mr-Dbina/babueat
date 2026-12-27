export const MIN_PASSWORD = 8;

export function emailProblem(email: string): string | null {
  if (!email.trim()) return 'Enter your email.';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? null : 'Check the email. It should look like name@example.com.';
}

export const CODE_LENGTH = 6;

/** Keeps the digits of a typed or pasted reset code. */
export const cleanCode = (text: string) => text.replace(/\D/g, '').slice(0, CODE_LENGTH);

export const codeProblem = (code: string): string | null => (code.length === CODE_LENGTH ? null : `Enter the ${CODE_LENGTH}-digit code from the email.`);

/** For a new password only. At login the server decides. */
export function newPasswordProblem(password: string): string | null {
  if (!password) return 'Enter a password.';
  return password.length >= MIN_PASSWORD ? null : `Use at least ${MIN_PASSWORD} characters.`;
}
