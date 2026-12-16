import type { Command } from '../command.ts';
import { apply } from './apply.ts';
import { backups } from './backups.ts';
import { check } from './check.ts';
import { fix } from './fix.ts';
import { login } from './login.ts';
import { logout } from './logout.ts';
import { repos } from './repos.ts';
import { whoami } from './whoami.ts';

export const commands: Command[] = [login, logout, whoami, repos, check, fix, apply, backups];
