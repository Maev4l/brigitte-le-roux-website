// Single source of truth for the Person JSON-LD entity. Validated at module
// load so a malformed identity.json fails the Astro build rather than
// emitting silently broken structured data.
import { z } from 'astro:content';
import { makeRules } from '../content/rules.mjs';
import identityData from '../../content/identity.json';

const { identitySchema } = makeRules(z);

export const identity = identitySchema.parse(identityData);
