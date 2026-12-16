import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { FULLSCREEN_VERT_SRC } from '../src/shaders/common.glsl.js';
import { MARKET_FRAG_SRC } from '../src/shaders/market.frag.js';
import { SPECTRO_FRAG_SRC } from '../src/shaders/spectro.frag.js';
import { HELIX_FRAG_SRC } from '../src/shaders/helix.frag.js';
import { SCOPE_FRAG_SRC } from '../src/shaders/scope.frag.js';
import { NEBULA_FRAG_SRC } from '../src/shaders/nebula.frag.js';
import { HORIZON_FRAG_SRC } from '../src/shaders/horizon.frag.js';
import {
  COSMOS_BG_FRAG_SRC,
  COSMOS_STAR_VERT_SRC,
  COSMOS_STAR_FRAG_SRC
} from '../src/shaders/cosmos.glsl.js';

describe('GLSL ES 3.00 Shaders & std140 UBO Invariants', () => {
  const shaders = [
    ['FULLSCREEN_VERT_SRC', FULLSCREEN_VERT_SRC],
    ['MARKET_FRAG_SRC', MARKET_FRAG_SRC],
    ['SPECTRO_FRAG_SRC', SPECTRO_FRAG_SRC],
    ['HELIX_FRAG_SRC', HELIX_FRAG_SRC],
    ['SCOPE_FRAG_SRC', SCOPE_FRAG_SRC],
    ['NEBULA_FRAG_SRC', NEBULA_FRAG_SRC],
    ['HORIZON_FRAG_SRC', HORIZON_FRAG_SRC],
    ['COSMOS_BG_FRAG_SRC', COSMOS_BG_FRAG_SRC],
    ['COSMOS_STAR_VERT_SRC', COSMOS_STAR_VERT_SRC],
    ['COSMOS_STAR_FRAG_SRC', COSMOS_STAR_FRAG_SRC]
  ];

  it('starts every shader strictly with #version 300 es at byte 0', () => {
    for (const [name, src] of shaders) {
      assert.ok(src.startsWith('#version 300 es\n'), `${name} must start with #version 300 es`);
      assert.ok(src.includes('void main()'), `${name} must declare main()`);
    }
  });

  it('declares explicit highp precisions and aligned std140 UBO blocks in every shader', () => {
    const uboShaders = [
      ['MARKET_FRAG_SRC', MARKET_FRAG_SRC, 'ChartParams', 6],
      ['SPECTRO_FRAG_SRC', SPECTRO_FRAG_SRC, 'SpectroParams', 4],
      ['HELIX_FRAG_SRC', HELIX_FRAG_SRC, 'HelixParams', 4],
      ['SCOPE_FRAG_SRC', SCOPE_FRAG_SRC, 'ScopeParams', 5],
      ['NEBULA_FRAG_SRC', NEBULA_FRAG_SRC, 'NebulaParams', 4],
      ['HORIZON_FRAG_SRC', HORIZON_FRAG_SRC, 'HorizonParams', 4],
      ['COSMOS_BG_FRAG_SRC', COSMOS_BG_FRAG_SRC, 'CosmosParams', 4],
      ['COSMOS_STAR_VERT_SRC', COSMOS_STAR_VERT_SRC, 'CosmosParams', 4]
    ];

    for (const [name, src, blockName, expectedVec4Count] of uboShaders) {
      assert.ok(src.includes('precision highp float;'), `${name} missing highp float`);
      assert.ok(src.includes('precision highp int;'), `${name} missing highp int`);
      assert.ok(src.includes('precision highp sampler2D;'), `${name} missing highp sampler2D`);

      const match = src.match(new RegExp(`layout\\(std140\\)\\s+uniform\\s+${blockName}\\s*\\{([\\s\\S]*?)\\};`));
      assert.ok(match, `${name} missing std140 UBO ${blockName}`);
      const fields = match[1]
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('//'));
      assert.equal(fields.length, expectedVec4Count, `${name} ${blockName} vec4/ivec4 count mismatch`);
      for (const field of fields) {
        assert.ok(/^(vec4|ivec4)\s+/.test(field), `${name} non-16-byte-aligned field: ${field}`);
      }
    }

    assert.ok(COSMOS_STAR_FRAG_SRC.includes('out vec4 outColor;'));
  });
});
