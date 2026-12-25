import { generateToken } from './auth.ts';
import { loadConfig, loadDotEnv } from './config.ts';
import { migrate, openDatabase } from './db.ts';
import { installCommands } from './install.ts';
import { seedPricing } from './pricing.ts';
import { Store } from './store.ts';
import type { Member } from './types.ts';

const USAGE = `Manage members of the Claude Usage Dashboard directly in its database.

Usage:
  node src/cli.ts member add <name>        Create a member and print their install token and commands
  node src/cli.ts member list              List members
  node src/cli.ts member rotate <id|name>  Issue a new install token (also re-enables a revoked member)
  node src/cli.ts member revoke <id|name>  Block a member's install token
  node src/cli.ts member rename <id|name> <new name>

Server settings come from the environment or a .env file: DATABASE_PATH and PUBLIC_URL.`;

function fail(message: string): never {
  console.error(`Error: ${message}\n`);
  console.error(USAGE);
  process.exit(1);
}

function resolveMember(store: Store, key: string | undefined): Member {
  if (!key) fail('A member id or name is required.');
  const member = /^\d+$/.test(key) ? store.getMember(Number(key)) : store.findMemberByName(key);
  if (!member) fail(`No member found for "${key}".`);
  return member;
}

function printInstallCommands(member: Member, token: string, serverUrl: string): void {
  const commands = installCommands(serverUrl, token);
  console.log(`\nInstall token for "${member.name}" (shown once; the server stores only its hash):`);
  console.log(`  ${token}\n`);
  console.log('Windows, in PowerShell:');
  console.log(`  ${commands.windows}\n`);
  console.log('macOS or Linux, in a terminal:');
  console.log(`  ${commands.unix}`);
}

function main(): void {
  loadDotEnv();
  const args = process.argv.slice(2);
  if (args[0] === 'member') args.shift();
  const [action, ...rest] = args;

  if (action === undefined || action === 'help' || action === '--help' || action === '-h') {
    console.log(USAGE);
    process.exit(action === undefined ? 1 : 0);
  }

  const config = loadConfig();
  const db = openDatabase(config.databasePath);
  migrate(db);
  const store = new Store(db);
  seedPricing(store, config.pricingSeedPath);

  switch (action) {
    case 'add': {
      const name = rest.join(' ').trim();
      if (!name) fail('A name is required, for example: node src/cli.ts member add "Arash"');
      if (name.length > 80 || store.findMemberByName(name)) fail('Choose a unique name up to 80 characters.');
      const token = generateToken();
      const member = store.createMember(name, token);
      console.log(`Created member "${member.name}" (id ${member.id}).`);
      printInstallCommands(member, token, config.publicUrl);
      break;
    }
    case 'list': {
      const members = store.listMembers();
      if (members.length === 0) {
        console.log('No members yet. Add one with: node src/cli.ts member add <name>');
        break;
      }
      const pad = (text: string, width: number) => text.padEnd(width);
      console.log(pad('ID', 5) + pad('NAME', 24) + pad('STATUS', 10) + 'LAST SYNC (UTC)');
      for (const member of members) {
        console.log(pad(String(member.id), 5) + pad(member.name.slice(0, 22), 24) + pad(member.revokedAt ? 'revoked' : 'active', 10) + (member.lastSyncAt ?? 'never'));
      }
      break;
    }
    case 'rotate': {
      const token = generateToken();
      const member = store.rotateMemberToken(resolveMember(store, rest[0]).id, token);
      if (!member) fail('Member could not be updated.');
      console.log(`Issued a new token for "${member.name}". The old token stops working immediately.`);
      printInstallCommands(member, token, config.publicUrl);
      break;
    }
    case 'revoke': {
      const member = store.revokeMember(resolveMember(store, rest[0]).id);
      console.log(`Revoked the install token of "${member?.name ?? 'member'}". Their history is kept.`);
      break;
    }
    case 'rename': {
      const name = rest.slice(1).join(' ').trim();
      if (!name) fail('A new name is required.');
      const current = resolveMember(store, rest[0]);
      const other = store.findMemberByName(name);
      if (name.length > 80 || (other && current.id !== other.id)) fail('Choose a unique name up to 80 characters.');
      const member = store.renameMember(current.id, name);
      console.log(`Renamed member ${member?.id} to "${member?.name}".`);
      break;
    }
    default:
      fail(`Unknown command "${action}".`);
  }
  db.close();
}

main();
