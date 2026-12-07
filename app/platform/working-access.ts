/**
 * Browser-side client for working-mode access accounts. The server owns the
 * account store, the password hashes and the session signatures; this module
 * only transports credentials and holds the short-lived session token in the
 * browser tab for the current session.
 */

export type WorkingAccount = {
  id: string;
  name: string;
  email: string;
  role: string;
  trials: string[];
  sites: string[];
  status: string;
  mustChangePassword: boolean;
};

export type WorkingAuthResult = {
  ok: true;
  mustChangePassword: boolean;
  sessionToken: string;
  account: WorkingAccount;
};

type ApiResponse = WorkingAuthResult & { error?: string };

async function post(body: Record<string, unknown>): Promise<ApiResponse> {
  const response = await fetch("/api/access-accounts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const result = await response.json() as ApiResponse;
  if (!response.ok || !result?.ok) throw new Error(result?.error || "The access service is unavailable.");
  return result;
}

export function issueApproverToken(role: string, password: string): Promise<{ ok: true; approverToken: string }> {
  return post({ action: "approver-token", approverRole: role, approverPassword: password }) as unknown as Promise<{ ok: true; approverToken: string }>;
}

export function requestWorkingAccess(input: {
  name: string;
  email: string;
  role: string;
  note: string;
}): Promise<{ ok: true; requestId: string; emailSent: boolean }> {
  return post({ action: "request", ...input }) as unknown as Promise<{ ok: true; requestId: string; emailSent: boolean }>;
}

export function loginWorkingAccess(email: string, password: string): Promise<WorkingAuthResult> {
  return post({ action: "login", email, password });
}

export function claimWorkingInvite(token: string): Promise<WorkingAuthResult> {
  return post({ action: "claim", token });
}

export function changeWorkingPassword(input: {
  sessionToken: string;
  newPassword: string;
  currentPassword?: string;
}): Promise<WorkingAuthResult> {
  return post({ action: "change-password", ...input });
}

export function fetchWorkingProfile(sessionToken: string): Promise<WorkingAuthResult> {
  return post({ action: "profile", sessionToken });
}

export function passwordPolicyError(password: string, confirmation?: string): string {
  if (password.length < 8) return "Use at least 8 characters.";
  if (!/[a-z]/.test(password)) return "Include at least one lowercase letter.";
  if (!/[A-Z]/.test(password)) return "Include at least one uppercase letter.";
  if (!/[0-9]/.test(password)) return "Include at least one number.";
  if (!/[^A-Za-z0-9]/.test(password)) return "Include at least one special character.";
  if (confirmation !== undefined && password !== confirmation) return "The two passwords do not match.";
  return "";
}
