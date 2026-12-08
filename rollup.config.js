import typeScript from 'rollup-plugin-typescript2';
import { visualizer } from 'rollup-plugin-visualizer';
import terser from '@rollup/plugin-terser';

const plugins = () => [
	typeScript({tsconfig: "tsconfig.json"}),
	terser(),
	visualizer(),
];

export default [
{
	// Browser bundle, exports the Verto global
	input: 'src/index.ts',
	output: {
		file: 'dist/verto.js',
		format: 'iife',
		name: 'Verto',
	},
	plugins: plugins(),
},
{
	// CommonJS / AMD, used by require()
	input: 'src/index.ts',
	output: {
		file: 'dist/index.cjs',
		format: 'umd',
		name: 'Verto',
	},
	plugins: plugins(),
},
{
	// ES module, used by import
	input: 'src/index.ts',
	output: {
		file: 'dist/index.js',
		format: 'es',
	},
	plugins: plugins(),
},
];
