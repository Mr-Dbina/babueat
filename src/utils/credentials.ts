export const MIN_PASSWORD = 8;

export function emailProblem(email: string): string | null {
  if (!email.trim()) return 'Enter your email.';
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? null : 'Check the email. It should look like name@example.com.';
}

/** For a new password only. At login the server decides. */
export function newPasswordProblem(password: string): string | null {
  if (!password) return 'Enter a password.';
  return password.length >= MIN_PASSWORD ? null : `Use at least ${MIN_PASSWORD} characters.`;
}
