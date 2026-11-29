/**
 * Antigravity runs on your Google account, the one `agy` in Terminal signs in to. In this fork it's
 * one of "Your agents", run as any agent once you've picked it (plans and Sentinels too); Google's
 * own words on its forum ask that an app not drive a personal account on its own: that's yours to
 * weigh. It never reads Antigravity's internal APIs (its quota): Google said that can get an account
 * flagged.
 */

/** Variables that pick how agy signs in: never inherited, so a key in your shell doesn't change which account a run uses. */
export const AGY_SIGN_IN_VARS = [
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'GOOGLE_APPLICATION_CREDENTIALS',
  'GOOGLE_CLOUD_PROJECT',
  'GOOGLE_CLOUD_LOCATION',
  'GOOGLE_CLOUD_QUOTA_PROJECT',
  'GOOGLE_GENAI_USE_VERTEXAI',
  'GCLOUD_PROJECT',
  'CLOUDSDK_CORE_PROJECT',
  'GEMINI_HOME',
] as const;

const SIGN_IN_VARS = new Set<string>(AGY_SIGN_IN_VARS);

/** A run's variables: none of yours that pick an account, so it's always your Google account. */
export function agySignInEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  // Windows' variable names ignore case.
  for (const [name, value] of Object.entries(env)) if (!SIGN_IN_VARS.has(name.toUpperCase())) out[name] = value;
  return out;
}
