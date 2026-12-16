export function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error('Failed to allocate WebGL shader object.');
  }
  gl.shaderSource(shader, source.trimStart());
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || 'Unknown GLSL compile error';
    gl.deleteShader(shader);
    throw new Error(`GLSL compilation error: ${log}`);
  }
  return shader;
}

export function createProgram(gl, vertexSrc, fragmentSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSrc);
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('Failed to create WebGL program.');
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || 'Unknown program link error';
    gl.deleteProgram(program);
    throw new Error(`WebGL program link error: ${log}`);
  }
  return program;
}

export function createStd140Ubo(gl, program, blockName, bindingIndex, byteLength) {
  if (byteLength % 16 !== 0) {
    throw new RangeError(`std140 UBO byteLength (${byteLength}) must be a multiple of 16.`);
  }
  const blockIndex = gl.getUniformBlockIndex(program, blockName);
  if (blockIndex === gl.INVALID_INDEX) {
    throw new Error(`Uniform block "${blockName}" not found in shader program.`);
  }
  gl.uniformBlockBinding(program, blockIndex, bindingIndex);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
  gl.bufferData(gl.UNIFORM_BUFFER, byteLength, gl.DYNAMIC_DRAW);
  gl.bindBufferBase(gl.UNIFORM_BUFFER, bindingIndex, buffer);
  return buffer;
}

export function createImmutableTexture2D(gl, {
  internalFormat,
  width,
  height,
  minFilter = gl.NEAREST,
  magFilter = gl.NEAREST,
  wrapS = gl.CLAMP_TO_EDGE,
  wrapT = gl.CLAMP_TO_EDGE,
  format = null,
  type = null,
  initialData = null
}) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, magFilter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT);
  gl.texStorage2D(gl.TEXTURE_2D, 1, internalFormat, width, height);
  if (initialData && format !== null && type !== null) {
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, format, type, initialData);
  }
  return tex;
}
