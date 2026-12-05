import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

process.env.BCRYPT_TEST_ROUNDS ??= '4'

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
