import type { Hono } from 'hono';
import { z } from 'zod';
import { installCommands } from '../install.ts';
import { generateToken } from '../auth.ts';
import { HttpError, parseId, parseJsonBody } from '../http.ts';
import type { AppServices } from '../services.ts';

const nameSchema = z.string().trim().min(1).max(80);

function requireMember(services: AppServices, rawId: string) {
  const member = services.store.getMember(parseId(rawId));
  if (!member) throw new HttpError(404, 'Member not found.');
  return member;
}

export function registerMemberRoutes(app: Hono, services: AppServices): void {
  const { store } = services;
  const commands = (token: string) => services.publicUrl ? installCommands(services.publicUrl, token) : undefined;

  app.get('/api/members', (c) => c.json({ members: store.listMembers() }));

  app.post('/api/members', async (c) => {
    const body = await parseJsonBody(c, z.object({ name: nameSchema }));
    if (store.findMemberByName(body.name)) throw new HttpError(409, 'Member name already in use.');
    const token = generateToken();
    const member = store.createMember(body.name, token);
    // The token is returned here and nowhere else: the database only keeps its hash.
    return c.json({ member, token, commands: commands(token) }, 201);
  });

  app.patch('/api/members/:id', async (c) => {
    const current = requireMember(services, c.req.param('id'));
    const body = await parseJsonBody(c, z.object({ name: nameSchema }));
    const other = store.findMemberByName(body.name);
    if (other && current.id !== other.id) throw new HttpError(409, 'Member name already in use.');
    return c.json({ member: store.renameMember(current.id, body.name) });
  });

  app.post('/api/members/:id/rotate', (c) => {
    const before = requireMember(services, c.req.param('id'));
    const token = generateToken();
    const member = store.rotateMemberToken(before.id, token);
    return c.json({ member, token, commands: commands(token) });
  });

  app.post('/api/members/:id/revoke', (c) => {
    const before = requireMember(services, c.req.param('id'));
    return c.json({ member: store.revokeMember(before.id) });
  });
}
