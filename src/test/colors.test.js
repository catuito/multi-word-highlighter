'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const {
  createColorSwatchSvgDataUri,
  DEFAULT_COLOR_PALETTE,
  hexToRgba,
  isValidHexColor,
  pickNextColor,
} = require('../colors');

describe('colors', () => {
  it('validates 6-digit hex colors', () => {
    assert.equal(isValidHexColor('#FFD54F'), true);
    assert.equal(isValidHexColor('#abcdef'), true);
    assert.equal(isValidHexColor('#fff'), false);
    assert.equal(isValidHexColor('FFD54F'), false);
    assert.equal(isValidHexColor('red'), false);
  });

  it('converts hex to rgba with clamped alpha', () => {
    assert.equal(hexToRgba('#FF8000', 0.5), 'rgba(255, 128, 0, 0.5)');
    assert.equal(hexToRgba('#000000', 2), 'rgba(0, 0, 0, 1)');
    assert.equal(hexToRgba('#000000', 0), 'rgba(0, 0, 0, 0.05)');
  });

  it('assigns distinct least-used colors from the palette', () => {
    const palette = ['#111111', '#222222', '#333333'];
    assert.equal(pickNextColor([], palette), '#111111');
    assert.equal(pickNextColor(['#111111'], palette), '#222222');
    assert.equal(pickNextColor(['#111111', '#222222'], palette), '#333333');
    // Wraps around once all colors are used equally
    assert.equal(pickNextColor(['#111111', '#222222', '#333333'], palette), '#111111');
    // Picks the color with fewest occurrences if one was removed
    assert.equal(pickNextColor(['#111111', '#333333'], palette), '#222222');
  });

  it('falls back to default palette when custom palette is empty', () => {
    assert.equal(pickNextColor([], []), DEFAULT_COLOR_PALETTE[0]);
  });

  it('generates SVG data URIs for enabled and disabled states', () => {
    const enabledUri = createColorSwatchSvgDataUri('#4FC3F7', true);
    const disabledUri = createColorSwatchSvgDataUri('#4FC3F7', false);

    assert.ok(enabledUri.startsWith('data:image/svg+xml;utf8,'));
    assert.ok(decodeURIComponent(enabledUri).includes('fill="#4FC3F7"'));
    assert.ok(decodeURIComponent(disabledUri).includes('fill="none"'));
  });
});
