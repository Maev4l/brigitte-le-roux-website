import { defineConfig, searchForWorkspaceRoot } from 'vite'
import react from '@vitejs/plugin-react'
import { siteIcons } from './site-icons.js'

export default defineConfig({
  plugins: [react(), siteIcons()],
  server: {
    port: 4322,
    strictPort: true,
    // The page loads the public site's fonts, and what both sites do the same way for files.
    // Both live outside this package.
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), '../website/public/fonts', '../website/src/lib/data-files.mjs'] },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.js'],
  },
})
