'use strict';

/** @typedef {import('./models').HighlightItem} HighlightItem */
/** @typedef {import('./models').MatchOffset} MatchOffset */
/** @typedef {import('./models').MatchResult} MatchResult */

const DEFAULT_MAX_MATCHES = 5000;

/**
 * @param {string} text
 * @returns {string}
 */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * @param {string} pattern
 * @param {boolean} isRegex
 * @returns {{ valid: boolean, error?: string }}
 */
function validatePattern(pattern, isRegex) {
  if (pattern.length === 0) {
    return { valid: false, error: '文字列が空です。' };
  }
  if (!isRegex) {
    return { valid: true };
  }
  try {
    new RegExp(pattern, 'g');
    return { valid: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { valid: false, error: message };
  }
}

/**
 * @param {string} pattern
 * @param {{ caseSensitive: boolean, isRegex: boolean }} options
 * @returns {RegExp}
 */
function compilePattern(pattern, options) {
  const source = options.isRegex ? pattern : escapeRegExp(pattern);
  // `m` makes `^` and `$` match at every line, like VSCode's own search.
  const flags = options.caseSensitive ? 'gm' : 'gim';
  return new RegExp(source, flags);
}

/**
 * Finds all non-overlapping matches of a highlight item in the provided text.
 * Safely guards against invalid regular expressions, zero-length matches, and
 * excessive match counts.
 *
 * @param {string} text
 * @param {Pick<HighlightItem, 'pattern' | 'caseSensitive' | 'isRegex'>} item
 * @param {number} [maxMatches=DEFAULT_MAX_MATCHES]
 * @returns {MatchResult}
 */
function findMatches(text, item, maxMatches = DEFAULT_MAX_MATCHES) {
  if (!item.pattern || text.length === 0) {
    return { matches: [], truncated: false };
  }

  let regex;
  try {
    regex = compilePattern(item.pattern, {
      caseSensitive: item.caseSensitive,
      isRegex: item.isRegex,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { matches: [], error: message, truncated: false };
  }

  const limit = Math.max(1, maxMatches);
  /** @type {MatchOffset[]} */
  const matches = [];
  let truncated = false;

  let match;
  while ((match = regex.exec(text)) !== null) {
    const matchedText = match[0];
    if (matchedText.length === 0) {
      // Advance by one code unit to avoid infinite loops on zero-length matches (e.g. `^`, `a*`).
      if (regex.lastIndex >= text.length) {
        break;
      }
      regex.lastIndex += 1;
      continue;
    }

    if (matches.length >= limit) {
      truncated = true;
      break;
    }

    matches.push({
      start: match.index,
      end: match.index + matchedText.length,
    });
  }

  return { matches, truncated };
}

module.exports = {
  DEFAULT_MAX_MATCHES,
  escapeRegExp,
  validatePattern,
  compilePattern,
  findMatches,
};
