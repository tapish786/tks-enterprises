import 'dotenv/config';
import { getPrismaClient, disconnectPrisma } from '../database/prisma.js';
import { OwnerBootstrapService } from '../modules/auth/owner-bootstrap.service.js';
import { PrismaOwnerBootstrapRepository } from '../modules/auth/owner-bootstrap.repository.js';
import {
  OwnerAlreadyProvisionedError,
  OwnerEmailAlreadyExistsError,
  OwnerRoleMissingError,
} from '../modules/auth/owner-bootstrap.errors.js';

function parseArguments(argumentsList: string[]): { email: string; displayName: string } {
  const values = new Map<string, string>();
  for (let index = 0; index < argumentsList.length; index += 2) {
    const name = argumentsList[index];
    const value = argumentsList[index + 1];
    if (!name?.startsWith('--') || value === undefined || values.has(name)) {
      throw new Error('Usage: npm run auth:bootstrap-owner -- --email <address> --display-name <name>');
    }
    values.set(name, value);
  }

  const email = values.get('--email');
  const displayName = values.get('--display-name');
  if (!email || !displayName || values.size !== 2) {
    throw new Error('Usage: npm run auth:bootstrap-owner -- --email <address> --display-name <name>');
  }
  return { email, displayName };
}

async function readHiddenPassword(prompt: string): Promise<string> {
  const input = process.stdin;
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    throw new Error('OWNER bootstrap requires an interactive terminal; password input is not accepted through argv or environment variables.');
  }

  process.stderr.write(prompt);
  input.setEncoding('utf8');
  input.setRawMode(true);
  input.resume();

  return new Promise((resolve, reject) => {
    let value = '';
    const cleanup = () => {
      input.removeListener('data', onData);
      input.removeListener('error', onError);
      input.setRawMode(false);
      input.pause();
      process.stderr.write('\n');
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const onData = (chunk: string) => {
      for (const character of chunk) {
        if (character === '\u0003') {
          cleanup();
          reject(new Error('OWNER bootstrap cancelled.'));
          return;
        }
        if (character === '\r' || character === '\n') {
          cleanup();
          resolve(value);
          return;
        }
        if (character === '\u007f' || character === '\b') {
          value = Array.from(value).slice(0, -1).join('');
        } else if (character >= ' ') {
          value += character;
        }
      }
    };
    input.on('data', onData);
    input.once('error', onError);
  });
}

async function main(): Promise<void> {
  const account = parseArguments(process.argv.slice(2));
  const password = await readHiddenPassword('Initial OWNER password (16+ characters): ');
  const confirmation = await readHiddenPassword('Confirm OWNER password: ');
  if (password !== confirmation) throw new Error('The password confirmation did not match.');

  const service = new OwnerBootstrapService(new PrismaOwnerBootstrapRepository(getPrismaClient));
  await service.bootstrap({ ...account, password });
  console.log('Initial OWNER account provisioned.');
}

try {
  await main();
} catch (error) {
  const expectedBootstrapError = error instanceof OwnerAlreadyProvisionedError ||
    error instanceof OwnerEmailAlreadyExistsError || error instanceof OwnerRoleMissingError;
  console.error(expectedBootstrapError ? error.message : 'OWNER bootstrap failed.');
  process.exitCode = 1;
} finally {
  try {
    await disconnectPrisma();
  } catch {
    console.error('Database client shutdown failed.');
    process.exitCode = 1;
  }
}
