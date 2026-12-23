/**
 * Structured Auth Error Classification & Credential Validation (`authErrors.ts`).
 *
 * Mirrors GALXAI's `frontend/src/lib/auth-errors.ts` security UX discipline:
 * - Classifies invalid credentials, duplicate usernames, rate-limit lockouts,
 *   capacity shedding, account suspension/restriction, session expiry, and offline states
 *   without leaking account existence or internal threshold numbers.
 * - Matches `HEAV3NS-SERVER` (`src/domain/types.rs` `validate_username` & `fabric.rs`)
 *   credential rules client-side for immediate mobile feedback.
 */

export type AuthSecurityErrorKind =
  | "invalid_credentials"
  | "duplicate_account"
  | "rate_limited"
  | "service_overloaded"
  | "account_suspended"
  | "account_restricted"
  | "session_expired"
  | "validation_error"
  | "offline"
  | "unknown";

export interface ClassifiedAuthError {
  kind: AuthSecurityErrorKind;
  title: string;
  message: string;
  actionHint?: string;
  retryAfterSecs?: number;
  requestId?: string;
  canRetry: boolean;
  suggestSwitchToLogin?: boolean;
}

export interface AuthErrorInput {
  status?: number;
  code?: string;
  classification?: string;
  message?: string;
  retryAfterSecs?: number;
  requestId?: string;
  offline?: boolean;
}

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: "Too short" | "Weak" | "Fair" | "Good" | "Strong";
}

const USERNAME_RE = /^[A-Za-z0-9_.-]+$/;

export function formatRetryCountdown(seconds: number): string {
  const total = Math.max(1, Math.ceil(seconds));
  if (total < 60) return `${total}s`;
  if (total < 3600) {
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  }
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

export function validateUsernameClient(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length < 3 || trimmed.length > 32) {
    return "Username must be between 3 and 32 characters.";
  }
  if (!USERNAME_RE.test(trimmed)) {
    return "Use only letters, numbers, '_', '-', or '.'.";
  }
  return null;
}

export function validatePasswordClient(
  password: string,
  confirmPassword?: string
): string | null {
  if (password.length < 4 || password.length > 128) {
    return "Password must be between 4 and 128 characters.";
  }
  if (confirmPassword !== undefined && password !== confirmPassword) {
    return "Passwords do not match.";
  }
  return null;
}

export function evaluatePasswordStrength(password: string): PasswordStrength {
  if (password.length < 4) {
    return { score: 0, label: "Too short" };
  }
  let points = 1;
  if (password.length >= 8) points += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) points += 1;
  if (/\d/.test(password) || /[^A-Za-z0-9]/.test(password)) points += 1;
  if (password.length >= 12 && /\d/.test(password) && /[^A-Za-z0-9]/.test(password)) {
    points = 4;
  }
  const score = Math.min(4, Math.max(1, points)) as 1 | 2 | 3 | 4;
  const labels: Record<1 | 2 | 3 | 4, PasswordStrength["label"]> = {
    1: "Weak",
    2: "Fair",
    3: "Good",
    4: "Strong",
  };
  return { score, label: labels[score] };
}

export function classifyAuthError(
  err: AuthErrorInput | string | unknown,
  context: "login" | "signup" | "session" = "login"
): ClassifiedAuthError {
  const obj: AuthErrorInput =
    typeof err === "object" && err !== null
      ? (err as AuthErrorInput)
      : { message: typeof err === "string" ? err : String(err ?? "") };

  const status = typeof obj.status === "number" ? obj.status : undefined;
  const code = (obj.code ?? "").trim().toLowerCase();
  const classification = (obj.classification ?? "").trim().toLowerCase();
  const rawMessage = (obj.message ?? "").trim();
  const lower = rawMessage.toLowerCase();
  const retryAfterSecs =
    typeof obj.retryAfterSecs === "number" && obj.retryAfterSecs > 0
      ? Math.min(86_400, Math.ceil(obj.retryAfterSecs))
      : undefined;
  const requestId = obj.requestId?.trim() || undefined;

  if (obj.offline || lower.includes("unreachable") || lower.includes("failed to fetch")) {
    return {
      kind: "offline",
      title: "Server Offline",
      message: "Could not reach the HEAV3NS online service right now.",
      actionHint: "Check your connection to retry, or continue offline with local save data.",
      requestId,
      canRetry: true,
    };
  }

  if (
    code === "account_suspended" ||
    lower.includes("account_suspended") ||
    lower.includes("banned")
  ) {
    return {
      kind: "account_suspended",
      title: "Account Suspended",
      message: "This account is currently suspended and cannot sign in.",
      actionHint: "Contact Astralyn support with your username or reference ID.",
      requestId,
      canRetry: false,
    };
  }

  if (
    code === "account_restricted" ||
    lower.includes("account_restricted") ||
    lower.includes("frozen") ||
    lower.includes("temporarily unavailable")
  ) {
    return {
      kind: "account_restricted",
      title: "Account Temporarily Restricted",
      message: "This account is temporarily restricted for security review.",
      actionHint: "Try again later or contact support if you believe this is a mistake.",
      retryAfterSecs: retryAfterSecs ?? 300,
      requestId,
      canRetry: true,
    };
  }

  if (
    status === 409 ||
    code === "conflict" ||
    lower.includes("already exists") ||
    lower.includes("already registered") ||
    lower.includes("already taken")
  ) {
    return {
      kind: "duplicate_account",
      title: "Username Already Registered",
      message: "An account with this username already exists.",
      actionHint: "Sign in with your existing password or pick a different username.",
      requestId,
      canRetry: false,
      suggestSwitchToLogin: true,
    };
  }

  if (
    status === 429 ||
    code === "rate_limited" ||
    classification === "abuse" ||
    lower.includes("too many") ||
    lower.includes("rate limit")
  ) {
    const secs = retryAfterSecs ?? 60;
    return {
      kind: "rate_limited",
      title: "Too Many Attempts",
      message: `Please wait ${formatRetryCountdown(secs)} before trying again.`,
      actionHint: "Your account is protected from rapid login attempts.",
      retryAfterSecs: secs,
      requestId,
      canRetry: true,
    };
  }

  if (
    status === 503 ||
    code === "service_unavailable" ||
    classification === "capacity" ||
    classification === "containment" ||
    lower.includes("kill-switch") ||
    lower.includes("unavailable")
  ) {
    const secs = retryAfterSecs ?? 10;
    const isContainment = classification === "containment" || lower.includes("kill-switch");
    return {
      kind: "service_overloaded",
      title: isContainment ? "Registration Temporarily Paused" : "Realm Temporarily Busy",
      message: isContainment
        ? "New account creation is temporarily paused during maintenance."
        : `The server is handling heavy traffic. Retry in ${formatRetryCountdown(secs)}.`,
      retryAfterSecs: isContainment ? undefined : secs,
      requestId,
      canRetry: !isContainment,
    };
  }

  if (status === 400 || code === "validation_error" || classification === "validation") {
    return {
      kind: "validation_error",
      title: "Check Your Details",
      message:
        rawMessage.replace(/^validation error:\s*/i, "") ||
        "Please check your username and password format.",
      requestId,
      canRetry: true,
    };
  }

  if (
    context === "session" ||
    lower.includes("session expired") ||
    lower.includes("session_terminated") ||
    lower.includes("revoked") ||
    lower.includes("account_contained")
  ) {
    return {
      kind: "session_expired",
      title: "Session Expired",
      message: "Your previous session ended. Sign in again to reconnect your cloud save.",
      actionHint: "Enter your credentials below to establish a fresh session.",
      requestId,
      canRetry: true,
    };
  }

  if (
    status === 401 ||
    code === "unauthorized" ||
    lower.includes("invalid username or password") ||
    lower.includes("invalid credentials")
  ) {
    return {
      kind: "invalid_credentials",
      title: "Incorrect Credentials",
      message: "The username or password did not match. Double-check and try again.",
      requestId,
      canRetry: true,
    };
  }

  return {
    kind: "unknown",
    title: context === "signup" ? "Could Not Create Account" : "Sign In Failed",
    message: rawMessage || "Something went wrong while contacting the server.",
    requestId,
    canRetry: true,
  };
}
