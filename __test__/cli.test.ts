import { spawnSync, type SpawnSyncOptions } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';

const repoRoot = resolve(__dirname, '..');
const binSource = join(repoRoot, 'bin', 'php-composer.js');

// 用一个假 PHP 记录收到的参数/stdin，并按环境变量模拟退出码。
// Windows 下通过 .cmd 包装调用 node，POSIX 下直接生成带 shebang 的可执行文件。
const FAKE_PHP_SOURCE = `#!/usr/bin/env node
import { appendFileSync, readFileSync } from 'node:fs';

const out = process.env.FAKE_PHP_OUT;
if (out) {
  let stdin = '';
  if (process.env.FAKE_PHP_READ_STDIN === '1') {
    try {
      stdin = readFileSync(0, 'utf8');
    } catch {
      stdin = '';
    }
  }
  appendFileSync(out, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), stdin }) + '\\n');
}
process.stdout.write('fake-php stdout\\n');
process.stderr.write('fake-php stderr\\n');
process.exit(Number(process.env.FAKE_PHP_EXIT ?? '0'));
`;

type PhpCall = { argv: string[]; cwd: string; stdin: string };

function installFakePhp(dir: string, base: string): string {
	const script = join(dir, `${base}.mjs`);
	writeFileSync(script, FAKE_PHP_SOURCE);
	if (process.platform === 'win32') {
		const cmd = join(dir, `${base}.cmd`);
		writeFileSync(cmd, `@echo off\r\nnode "%~dp0${base}.mjs" %*\r\n`);
		return cmd;
	}
	const executable = join(dir, base);
	copyFileSync(script, executable);
	chmodSync(executable, 0o755);
	return executable;
}

let sandbox: string;
let binPath: string;
let pharPath: string;
let fakePhpPath: string;
let outFile: string;

beforeEach(() => {
	sandbox = mkdtempSync(join(__dirname, 'tmp-cli-'));
	mkdirSync(join(sandbox, 'bin'));
	mkdirSync(join(sandbox, 'composer'));
	binPath = join(sandbox, 'bin', 'php-composer.js');
	pharPath = join(sandbox, 'composer', 'composer.phar');
	copyFileSync(binSource, binPath);
	writeFileSync(pharPath, '');
	fakePhpPath = installFakePhp(join(sandbox, 'bin'), 'fake-php');
	outFile = join(sandbox, 'php-calls.jsonl');
});

afterEach(() => {
	rmSync(sandbox, { recursive: true, force: true });
});

function runCli(
	args: string[],
	extraEnv: Record<string, string> = {},
	phpBinary: string | null = fakePhpPath,
	input?: string
) {
	const { PHP_BINARY: _ignored, ...envWithoutPhp } = process.env;
	const env: NodeJS.ProcessEnv = { ...envWithoutPhp, ...extraEnv };
	if (phpBinary === null) {
		delete env.PHP_BINARY;
	} else {
		env.PHP_BINARY = phpBinary;
	}
	const options: SpawnSyncOptions = { cwd: sandbox, env, encoding: 'utf8' };
	if (input !== undefined) {
		options.input = input;
	}
	return spawnSync(process.execPath, [binPath, ...args], options);
}

function readCalls(): PhpCall[] {
	return readFileSync(outFile, 'utf8')
		.trim()
		.split('\n')
		.filter(Boolean)
		.map((line) => JSON.parse(line) as PhpCall);
}

describe('php-composer CLI', () => {
	it('把命令行参数原样透传给 PHP 与内置 composer.phar', () => {
		const result = runCli(['--version', '--no-interaction'], { FAKE_PHP_OUT: outFile });

		expect(result.error).toBeUndefined();
		expect(result.status).toBe(0);
		expect(result.stdout).toContain('fake-php stdout');
		expect(result.stderr).toContain('fake-php stderr');
		expect(readCalls()).toEqual([
			expect.objectContaining({
				argv: [pharPath, '--version', '--no-interaction'],
				cwd: sandbox,
			}),
		]);
	});

	it('把 PHP 的退出码作为自己的退出码', () => {
		const result = runCli([], { FAKE_PHP_EXIT: '7' });
		expect(result.status).toBe(7);
	});

	it('把 stdin 原样透传给 PHP', () => {
		const result = runCli([], { FAKE_PHP_OUT: outFile, FAKE_PHP_READ_STDIN: '1' }, fakePhpPath, 'hello stdin\n');

		expect(result.status).toBe(0);
		expect(readCalls()[0].stdin).toContain('hello stdin');
	});

	it('composer.phar 缺失时报错并以 1 退出', () => {
		rmSync(pharPath);
		const result = runCli([]);

		expect(result.status).toBe(1);
		expect(result.stderr).toContain('[php-composer] composer.phar 不存在');
		expect(result.stderr).toContain(pharPath);
	});

	// Windows 下 shell:true 启动不存在的命令不会产生 ENOENT 事件，行为由 cmd.exe 决定。
	const posixIt = process.platform === 'win32' ? it.skip : it;
	posixIt('找不到 PHP 时给出提示并以 127 退出', () => {
		const result = runCli([], {}, join(sandbox, 'no-such-php'));

		expect(result.status).toBe(127);
		expect(result.stderr).toContain('[php-composer] 找不到 PHP');
	});

	it('未设置 PHP_BINARY 时使用 PATH 中的 php', () => {
		const pathBin = join(sandbox, 'path-bin');
		mkdirSync(pathBin);
		installFakePhp(pathBin, 'php');

		const { PHP_BINARY: _ignored, ...envWithoutPhp } = process.env;
		const pathKey = Object.keys(envWithoutPhp).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
		const env: NodeJS.ProcessEnv = {
			...envWithoutPhp,
			[pathKey]: `${pathBin}${delimiter}${envWithoutPhp[pathKey] ?? ''}`,
			FAKE_PHP_OUT: outFile,
		};
		const result = spawnSync(process.execPath, [binPath], { cwd: sandbox, env, encoding: 'utf8' });

		expect(result.status).toBe(0);
		expect(readCalls()[0].argv).toEqual([pharPath]);
	});
});
