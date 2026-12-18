import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import version from '../src/index';

const repoRoot = resolve(__dirname, '..');

describe('version()', () => {
	it('默认导出是一个函数，返回内置 Composer 版本', () => {
		expect(typeof version).toBe('function');
		expect(version()).toBe('2.11.3');
	});

	it('返回稳定的语义化版本字符串', () => {
		expect(version()).toMatch(/^\d+\.\d+\.\d+$/);
	});

	it('与 README 中声明的内置 Composer 版本一致', () => {
		const readme = readFileSync(resolve(repoRoot, 'README.md'), 'utf8');
		expect(readme).toContain(`内置 Composer ${version()}`);
	});

	it('npm 包内附带 composer.phar', () => {
		expect(existsSync(resolve(repoRoot, 'composer', 'composer.phar'))).toBe(true);
	});
});
