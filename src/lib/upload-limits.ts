const MEBIBYTE = 1024 * 1024;
const MAX_CONFIG_INTEGER = 2147483647;

type UploadEnvironment = Readonly<Record<string, string | undefined>>;

function positiveInteger(environment: UploadEnvironment, name: string, fallback: number) {
  const configured = environment[name];
  if (configured === undefined) return fallback;
  const value = configured.trim();
  if (!/^[1-9]\d*$/.test(value)) throw new Error(`${name} must be a positive integer`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > MAX_CONFIG_INTEGER) {
    throw new Error(`${name} exceeds the supported upload limit`);
  }
  return parsed;
}

export function getUploadLimits(environment: UploadEnvironment = process.env) {
  return {
    uploadsPerHour: positiveInteger(environment, "UPLOADS_PER_HOUR", 20),
    storageBytes: positiveInteger(environment, "UPLOAD_STORAGE_LIMIT_MB", 1024) * MEBIBYTE,
    recordCount: positiveInteger(environment, "UPLOAD_RECORD_LIMIT", 1000),
  };
}
