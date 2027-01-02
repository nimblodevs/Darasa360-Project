const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'accesstoken',
  'refreshtoken',
  'token',
  'authorization',
  'twofactorsecret',
  'secret',
  'apikey',
  'bankaccountnumber',
  'bankaccountencrypted',
  'accountnumber',
  'krapin',
  'nssfnumber',
  'shanumber',
  'shifnumber',
  'helbaccountnumber',
  'mpesaphone',
  'mpesaphoneencrypted',
  'nationalidnumber',
]);

export function redactSensitive<T>(input: T): T {
  if (!input || typeof input !== 'object') return input;
  if (Array.isArray(input)) return input.map((v) => redactSensitive(v)) as unknown as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    out[k] = SENSITIVE_KEYS.has(k.toLowerCase()) ? '[REDACTED]' : redactSensitive(v);
  }
  return out as T;
}
