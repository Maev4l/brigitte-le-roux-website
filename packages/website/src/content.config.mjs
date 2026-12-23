import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

import frStrings from '../content/i18n/fr.json';
import enStrings from '../content/i18n/en.json';
import { makeRules } from './content/rules.mjs';

const { pageSchema, stringsSchema } = makeRules(z);

// Fail the build on malformed interface strings.
stringsSchema.parse(frStrings);
stringsSchema.parse(enStrings);

const pages = defineCollection({
  loader: glob({
    pattern: '**/*.md',
    base: './content/pages',
    // Generate IDs as "<path-without-extension>" (e.g. "home.fr",
    // "cv.fr", "livres/cigda.fr") so we can look them up by locale.
    // Without this, the loader would use the frontmatter `slug` field,
    // causing duplicate IDs for fr/en pairs.
    generateId: ({ entry }) => entry.replace(/\.md$/, '')
  }),
  schema: pageSchema
});

export const collections = { pages };
