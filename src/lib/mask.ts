const SECRET = /pass(word|wd)?|secret|token|api_?key|authorization|credential/i;
const PERSONAL = /e?mail|phone|telephone|street|address|postcode|zip|first_?name|last_?name|customer_?name/i;
const EMAIL = /[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+/g;

/** Copies a value for the log with secrets, contact details and email addresses masked. */
export function mask(value: unknown, key = ''): unknown {
  if (value !== null && value !== undefined && (SECRET.test(key) || PERSONAL.test(key))) return '***';
  if (typeof value === 'string') return value.replace(EMAIL, '***');
  if (Array.isArray(value)) return value.map((item) => mask(item));
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, mask(item, name)]));
  }
  return value;
}
