import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isPicture, looksRight, typeOf } from '../../lib/files/types.mjs'

const bytes = (text) => new TextEncoder().encode(text)

test('the accepted types are found by any capitalization', () => {
  for (const ext of ['pdf', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'xls', 'xlsx', 'csv', 'txt', 'r', 'sav', 'spad', 'zip']) {
    assert.ok(typeOf(`a.${ext}`), ext)
    assert.ok(typeOf(`a.${ext.toUpperCase()}`), ext.toUpperCase())
  }
  assert.equal(typeOf('a.pdf').contentType, 'application/pdf')
})

test('html, svg, exe and a name without extension are refused', () => {
  for (const name of ['a.html', 'a.htm', 'a.svg', 'a.exe', 'a', 'a.']) assert.equal(typeOf(name), null, name)
})

test('a pdf that starts like html is refused', () => {
  assert.equal(looksRight('a.pdf', bytes('%PDF-1.7 ...')), true)
  assert.equal(looksRight('a.pdf', bytes('<!DOCTYPE html><html>')), false)
  assert.equal(looksRight('a.pdf', bytes('  \n<HTML>')), false)
})

test('any type that starts like svg or html is refused', () => {
  assert.equal(looksRight('a.png', bytes('<svg xmlns="http://www.w3.org/2000/svg">')), false)
  assert.equal(looksRight('a.txt', bytes('<?xml version="1.0"?><svg></svg>')), false)
  assert.equal(looksRight('a.csv', bytes('<script>alert(1)</script>')), false)
  assert.equal(looksRight('a.zip', bytes('\ufeff<html>')), false)
})

test('every way an html document can start is refused', () => {
  for (const text of ['<!-- x --><html><script>', '<table>', '<h1>x', '<b>x', '<br>', '<font>', '<base href=x>', '<x-custom>']) {
    assert.equal(looksRight('a.txt', bytes(text)), false, text)
  }
  const utf16le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('<html>', 'utf16le')])
  const utf16be = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('<html>', 'utf16le').swap16()])
  assert.equal(looksRight('a.txt', new Uint8Array(utf16le)), false)
  assert.equal(looksRight('a.txt', new Uint8Array(utf16be)), false)
})

test('content of odd length starting with a UTF-16 byte order mark gets a verdict', () => {
  assert.equal(looksRight('a.txt', new Uint8Array([0xfe, 0xff, 0x00, 0x41, 0x00])), true)
  assert.equal(looksRight('a.txt', new Uint8Array([0xff, 0xfe, 0x41, 0x00, 0x00])), true)
})

test('ordinary content is accepted', () => {
  assert.equal(looksRight('a.csv', bytes('a,b\n1,2\n')), true)
  assert.equal(looksRight('a.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47])), true)
  assert.equal(looksRight('a.txt', bytes('1 < 2')), true)
})

test('a name of an unknown type never looks right', () => {
  assert.equal(looksRight('a.exe', bytes('MZ')), false)
})

test('pictures are JPEG, PNG, GIF and WebP by any capitalization', () => {
  for (const name of ['a.jpg', 'a.JPEG', 'a.png', 'a.Gif', 'a.webp']) assert.equal(isPicture(name), true, name)
  for (const name of ['a.pdf', 'a.svg', 'png', 'a.zip']) assert.equal(isPicture(name), false, name)
})
