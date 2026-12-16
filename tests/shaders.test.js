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

  it('declares explicit highp precisions and std140 UBO blocks in every fragment shader', () => {
    const uboShaders = [
      ['MARKET_FRAG_SRC', MARKET_FRAG_SRC, 'ChartParams'],
      ['SPECTRO_FRAG_SRC', SPECTRO_FRAG_SRC, 'SpectroParams'],
      ['HELIX_FRAG_SRC', HELIX_FRAG_SRC, 'HelixParams'],
      ['SCOPE_FRAG_SRC', SCOPE_FRAG_SRC, 'ScopeParams'],
      ['NEBULA_FRAG_SRC', NEBULA_FRAG_SRC, 'NebulaParams'],
      ['HORIZON_FRAG_SRC', HORIZON_FRAG_SRC, 'HorizonParams'],
      ['COSMOS_BG_FRAG_SRC', COSMOS_BG_FRAG_SRC, 'CosmosParams'],
      ['COSMOS_STAR_VERT_SRC', COSMOS_STAR_VERT_SRC, 'CosmosParams']
    ];

    for (const [name, src, blockName] of uboShaders) {
      assert.ok(src.includes('precision highp float;'), `${name} missing highp float`);
      assert.ok(src.includes('precision highp int;'), `${name} missing highp int`);
      assert.ok(src.includes('precision highp sampler2D;'), `${name} missing highp sampler2D`);
      assert.ok(src.includes(`layout(std140) uniform ${blockName}`), `${name} missing std140 UBO ${blockName}`);
    }

    assert.ok(COSMOS_STAR_FRAG_SRC.includes('out vec4 outColor;'));
  });
});
