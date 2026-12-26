export const ADMIN_STEP_UP_DURATION_MINUTES = [10, 20] as const;
export const LOCAL_ENGINEERING_MINUTES = 480;
export const LOCAL_ADMIN_DURATIONS = [...ADMIN_STEP_UP_DURATION_MINUTES, LOCAL_ENGINEERING_MINUTES] as const;

export const ADMIN_STEP_UP_RATE_LIMIT = {
  routeKey: "admin-step-up-unlock",
  windowSeconds: 15 * 60,
  attemptLimit: 5,
} as const;

// Local same-origin super admins are paced per actor. Never relax the remote policy.
export const LOCAL_STEP_UP_PACING = {
  routeKey: "local-admin-step-up-paced",
  windowSeconds: 2,
  attemptLimit: 1,
} as const;

export type AdminStepUpDurationMinutes = typeof LOCAL_ADMIN_DURATIONS[number];

export function normalizeAdminStepUpDurationMinutes(value: unknown, allowLocalEngineering = false): AdminStepUpDurationMinutes {
  if (allowLocalEngineering && value === LOCAL_ENGINEERING_MINUTES) return LOCAL_ENGINEERING_MINUTES;
  const parsed = Number(value);
  return ADMIN_STEP_UP_DURATION_MINUTES.find((minutes) => minutes === parsed) ?? 10;
}
