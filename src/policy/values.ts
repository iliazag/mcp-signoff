import type { Args } from './decide.js';

const own = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null && Object.hasOwn(value, key) ? (value as Args)[key] : undefined;

/** Follows a dotted path such as `price` or `items.0.price`. */
export const readPath = (value: unknown, path: string): unknown => path.split('.').reduce(own, value);

/** Turns `args.sku` into the agent's value; anything else in the config is used as written. */
export const resolveReference = (value: unknown, args: Args): unknown =>
  typeof value === 'string' && value.startsWith('args.') ? readPath(args, value.slice(5)) : value;

/** `args.price` gives `price`; a fixed value gives undefined. */
export const argumentName = (value: unknown): string | undefined =>
  typeof value === 'string' && value.startsWith('args.') ? value.split('.')[1] : undefined;

/** Accepts numbers and plain decimal text. Everything else is undefined, so the call gets blocked. */
export function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  return typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : undefined;
}
