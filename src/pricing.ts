import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { Store } from './store.ts';

// USD per million tokens.
const priceRowSchema = z.object({
  model: z.string().trim().min(1).max(100),
  input: z.number().min(0).max(1e6),
  output: z.number().min(0).max(1e6),
  cacheRead: z.number().min(0).max(1e6),
  cacheWrite: z.number().min(0).max(1e6),
});

export const priceRowsSchema = z.array(priceRowSchema).min(1).max(500);

export const pricingSeedSchema = z.object({
  source: z.string().optional(),
  retrievedAt: z.string().optional(),
  note: z.string().optional(),
  models: priceRowsSchema,
});

export type PricingSeed = z.infer<typeof pricingSeedSchema>;

export function readPricingSeed(filePath: string): PricingSeed {
  return pricingSeedSchema.parse(JSON.parse(readFileSync(filePath, 'utf8')));
}

/** Seed once so deleting a price in Settings survives a restart. */
export function seedPricing(store: Store, filePath: string): void {
  if (store.getSetting('pricingSeeded')) return;
  store.setPricing(readPricingSeed(filePath).models, 'seed');
  store.setSetting('pricingSeeded', '1');
}
