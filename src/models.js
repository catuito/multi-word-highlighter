'use strict';

/**
 * @typedef {Object} HighlightItem
 * @property {string} id
 * @property {string} pattern
 * @property {string} color
 * @property {boolean} enabled
 * @property {boolean} caseSensitive
 * @property {boolean} isRegex
 */

/**
 * @typedef {Object} MatchOffset
 * @property {number} start
 * @property {number} end
 */

/**
 * @typedef {Object} MatchResult
 * @property {MatchOffset[]} matches
 * @property {string} [error]
 * @property {boolean} truncated
 */

/**
 * @typedef {Object} NamedColor
 * @property {string} label
 * @property {string} hex
 */

module.exports = {};
