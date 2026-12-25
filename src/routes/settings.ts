import type { Hono } from 'hono';
import { z } from 'zod';
import { priceRowsSchema, readPricingSeed } from '../pricing.ts';
import { parseJsonBody } from '../http.ts';
import type { AppServices } from '../services.ts';

export const MONTHLY_BUDGET_SETTING = 'monthlyBudgetUsd';

const settingsSchema = z.object({ monthlyBudgetUsd: z.number().min(0).max(1e9).nullable() });

export function registerSettingsRoutes(app: Hono, services: AppServices): void {
  const { store } = services;

  app.get('/api/pricing', (c) => c.json({ models: store.getPricing() }));

  app.put('/api/pricing', async (c) => {
    const body = await parseJsonBody(c, z.object({ models: priceRowsSchema }));
    store.setPricing(body.models, 'replace');
    return c.json({ models: store.getPricing() });
  });

  app.post('/api/pricing/reset', (c) => {
    store.setPricing(readPricingSeed(services.pricingSeedPath).models, 'replace');
    return c.json({ models: store.getPricing() });
  });

  app.get('/api/settings', (c) => {
    const budget = store.getSetting(MONTHLY_BUDGET_SETTING);
    return c.json({ monthlyBudgetUsd: budget === null ? null : Number(budget) });
  });

  app.put('/api/settings', async (c) => {
    const body = await parseJsonBody(c, settingsSchema);
    store.setSetting(MONTHLY_BUDGET_SETTING, body.monthlyBudgetUsd === null ? null : String(body.monthlyBudgetUsd));
    return c.json(body);
  });
}
