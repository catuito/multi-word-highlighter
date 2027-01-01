'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { escapeRegExp, findMatches, validatePattern } = require('../matcher');

describe('matcher', () => {
  it('finds case-insensitive literal matches by default', () => {
    const result = findMatches('Todo: fix todo and TODO now', {
      pattern: 'todo',
      caseSensitive: false,
      isRegex: false,
    });

    assert.equal(result.error, undefined);
    assert.equal(result.truncated, false);
    assert.deepEqual(result.matches, [
      { start: 0, end: 4 },
      { start: 10, end: 14 },
      { start: 19, end: 23 },
    ]);
  });

  it('respects case sensitivity for literal matches', () => {
    const result = findMatches('Todo: fix todo and TODO now', {
      pattern: 'TODO',
      caseSensitive: true,
      isRegex: false,
    });

    assert.deepEqual(result.matches, [{ start: 19, end: 23 }]);
  });

  it('escapes regex metacharacters when isRegex is false', () => {
    const result = findMatches('price is $10.00 (USD) or $10000', {
      pattern: '$10.00',
      caseSensitive: true,
      isRegex: false,
    });

    assert.equal(escapeRegExp('$10.00'), '\\$10\\.00');
    assert.deepEqual(result.matches, [{ start: 9, end: 15 }]);
  });

  it('supports regular expression matching', () => {
    const result = findMatches('ERR-101 warn ERR-202 info err-303', {
      pattern: 'ERR-\\d+',
      caseSensitive: true,
      isRegex: true,
    });

    assert.equal(result.error, undefined);
    assert.deepEqual(result.matches, [
      { start: 0, end: 7 },
      { start: 13, end: 20 },
    ]);
  });

  it('supports case-insensitive regular expressions', () => {
    const result = findMatches('ERR-101 err-202', {
      pattern: 'ERR-\\d+',
      caseSensitive: false,
      isRegex: true,
    });

    assert.deepEqual(result.matches, [
      { start: 0, end: 7 },
      { start: 8, end: 15 },
    ]);
  });

  it('matches ^ and $ at every line', () => {
    const find = (pattern) =>
      findMatches('ERROR a\r\nINFO b\nERROR b\n', { pattern, caseSensitive: true, isRegex: true })
        .matches;

    assert.deepEqual(find('^ERROR'), [
      { start: 0, end: 5 },
      { start: 16, end: 21 },
    ]);
    assert.deepEqual(find('b$'), [
      { start: 14, end: 15 },
      { start: 22, end: 23 },
    ]);
  });

  it('returns an error gracefully on invalid regex patterns', () => {
    const validation = validatePattern('[unclosed', true);
    assert.equal(validation.valid, false);
    assert.ok(validation.error);

    const result = findMatches('some text', {
      pattern: '[unclosed',
      caseSensitive: false,
      isRegex: true,
    });
    assert.equal(result.matches.length, 0);
    assert.ok(result.error);
  });

  it('does not hang on zero-length regex matches', () => {
    const result = findMatches('abc', {
      pattern: 'a*',
      caseSensitive: false,
      isRegex: true,
    });

    assert.equal(result.error, undefined);
    assert.deepEqual(result.matches, [{ start: 0, end: 1 }]);
  });

  it('truncates cleanly when exceeding maxMatches', () => {
    const result = findMatches(
      'a a a a a',
      {
        pattern: 'a',
        caseSensitive: true,
        isRegex: false,
      },
      3
    );

    assert.equal(result.matches.length, 3);
    assert.equal(result.truncated, true);
  });

  it('supports Japanese / multibyte text accurately', () => {
    const text = '警告: ここは警告メッセージです';
    const result = findMatches(text, {
      pattern: '警告',
      caseSensitive: false,
      isRegex: false,
    });

    assert.deepEqual(result.matches, [
      { start: 0, end: 2 },
      { start: 7, end: 9 },
    ]);
  });
});
