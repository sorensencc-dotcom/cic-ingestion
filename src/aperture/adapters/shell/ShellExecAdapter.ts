/**
 * Phase 27: Aperture — Shell Exec Adapter
 * Execute shell commands (restricted)
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import { BaseAdapter } from '../BaseAdapter';
import { SandboxHandle, ExecutionOptions } from '../../types';
import { JSONSchema7 } from 'json-schema';
import { ValidationUtils } from '../ValidationUtils';

const execAsync = promisify(exec);

const SAFE_ENV_WHITELIST = ['PATH', 'NODE_ENV', 'LOG_LEVEL', 'TZ', 'ComSpec', 'SystemRoot', 'PATHEXT'];

function buildScopedFallbackEnv(tmpdir: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of SAFE_ENV_WHITELIST) {
    if (process.env[key] !== undefined) {
      env[key] = process.env[key] as string;
    }
  }
  env.TMPDIR = tmpdir;
  env.TEMP = tmpdir;
  env.TMP = tmpdir;
  return env;
}

export class ShellExecAdapter extends BaseAdapter {
  constructor() {
    const inputSchema: JSONSchema7 = {
      type: 'object',
      properties: {
        command: { type: 'string' },
        args: { type: 'array', items: { type: 'string' } },
        timeout: { type: 'number' }
      },
      required: ['command']
    };

    const outputSchema: JSONSchema7 = {
      type: 'object',
      properties: {
        stdout: { type: 'string' },
        stderr: { type: 'string' },
        exitCode: { type: 'number' }
      }
    };

    super('shell.exec', 'Shell Execute', '1.0.0', inputSchema, outputSchema);
  }

  /**
   * Execute shell command in sandbox
   */
  async execute(
    input: any,
    sandbox: SandboxHandle,
    options?: ExecutionOptions
  ): Promise<any> {
    const { command, args = [], timeout = 30000 } = input;

    if (!command || typeof command !== 'string') {
      throw new Error('Invalid input: command must be a string');
    }

    // Validate command against dangerous operations
    const cmdValidation = ValidationUtils.validateCommand(command);
    if (!cmdValidation.valid) {
      throw new Error(cmdValidation.error);
    }

    // Build command with args
    const fullCommand = args.length > 0
      ? `${command} ${args.map((a: string) => `"${a}"`).join(' ')}`
      : command;

    try {
      const scopedEnv = sandbox.env
        ? { ...sandbox.env }
        : buildScopedFallbackEnv(sandbox.tmpdir);

      const { stdout, stderr } = await execAsync(fullCommand, {
        timeout,
        cwd: sandbox.tmpdir,
        env: scopedEnv,
        windowsHide: true
      });

      return {
        stdout,
        stderr,
        exitCode: 0
      };
    } catch (err: any) {
      return {
        stdout: err.stdout || '',
        stderr: err.stderr || err.message,
        exitCode: err.code || 1
      };
    }
  }
}

export function createShellExecAdapter(): ShellExecAdapter {
  return new ShellExecAdapter();
}
