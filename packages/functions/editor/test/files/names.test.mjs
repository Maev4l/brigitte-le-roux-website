import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanName, freeName, sameName } from '../../lib/files/names.mjs'

test('cleanName removes spaces, accents and punctuation', () => {
  assert.equal(cleanName('Été à Paris (v2).pdf'), 'Ete-a-Paris-v2.pdf')
})

test('cleanName falls back to a plain name when nothing is left', () => {
  assert.equal(cleanName('中文.pdf'), 'fichier.pdf')
  assert.equal(cleanName('.pdf'), 'fichier.pdf')
})

test('cleanName drops any directory', () => {
  assert.equal(cleanName('../a/b.pdf'), 'b.pdf')
  assert.equal(cleanName('C:\\docs\\b.pdf'), 'b.pdf')
})

test('cleanName keeps a name that is already clean', () => {
  assert.equal(cleanName('Homogeneity.R'), 'Homogeneity.R')
  assert.equal(cleanName('rfsp_2000.pdf'), 'rfsp_2000.pdf')
})

test('freeName numbers a taken name, ignoring capitals', () => {
  assert.equal(freeName('rfsp_2000.pdf', new Set(['RFSP_2000.pdf'])), 'rfsp_2000-2.pdf')
  assert.equal(freeName('rfsp_2000.pdf', new Set(['rfsp_2000.pdf', 'rfsp_2000-2.pdf'])), 'rfsp_2000-3.pdf')
})

test('freeName treats names that differ only by accents as the same', () => {
  assert.equal(freeName('Été.pdf', new Set(['Ete.pdf'])), 'Ete-2.pdf')
})

test('freeName keeps a free name and cleans it', () => {
  assert.equal(freeName('Mon fichier.pdf', new Set()), 'Mon-fichier.pdf')
})

test('two names are the same after cleaning, without regard to capitals', () => {
  assert.ok(sameName('Résumé final.PDF', 'resume-final.pdf'))
  assert.ok(sameName('MPs&Globalisation.xls', 'MPs-Globalisation.xls'))
  assert.ok(!sameName('paper.pdf', 'paper-2.pdf'))
})
