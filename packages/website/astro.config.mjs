import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://brigitte-le-roux.com',
  i18n: {
    defaultLocale: 'fr',
    locales: ['fr', 'en'],
    routing: { prefixDefaultLocale: false }
  },
  integrations: [
    sitemap({
      i18n: {
        defaultLocale: 'fr',
        locales: { fr: 'fr-FR', en: 'en-US' }
      }
    })
  ],
  server: { port: 4321 },
  // The default drops the line break between inline elements, which glues words
  // together (e.g. a book title and its authors). `true` keeps it as one space.
  compressHTML: true,
  build: { format: 'directory' }
});
