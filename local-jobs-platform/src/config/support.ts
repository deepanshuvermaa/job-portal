const env = import.meta.env;

/**
 * How a person reaches LocalJobs support. Both are optional per deployment (VITE_SUPPORT_PHONE,
 * VITE_SUPPORT_EMAIL); with neither set, screens show their help text without a contact line.
 */
export const SUPPORT = {
  phone: (env.VITE_SUPPORT_PHONE as string | undefined)?.trim() || null,
  email: (env.VITE_SUPPORT_EMAIL as string | undefined)?.trim() || null,
};
