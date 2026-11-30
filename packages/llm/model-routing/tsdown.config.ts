import { defineConfig } from 'tsdown'

/** Build the runtime entry from the tsc-emitted output. */
export default defineConfig([
  {
    entry: ['lib/types/index.js'],
    outDir: 'lib',
    format: ['esm'] as const,
    platform: 'node' as const,
    target: 'es2024' as const,
    fixedExtension: false,
    dts: false,
    clean: false,
  },
])
