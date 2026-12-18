import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
	{
		ignores: ['node_modules/**', '.pnpm/**', 'es/**', 'lib/**', 'dist/**', 'composer/**', '__test__/tmp-*/**'],
	},
	js.configs.recommended,
	...tseslint.configs.recommended,
	{
		files: ['**/*.js', '**/*.mjs', '**/*.cjs', '**/*.ts'],
		languageOptions: {
			globals: globals.node,
		},
	},
	{
		files: ['__test__/**/*.ts'],
		languageOptions: {
			globals: globals.jest,
		},
	},
	{
		files: ['src/**/*.ts', '__test__/**/*.ts'],
		rules: {
			'@typescript-eslint/no-unused-vars': [
				'error',
				{ argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
			],
		},
	}
);
