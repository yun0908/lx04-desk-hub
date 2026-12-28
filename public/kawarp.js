/*
 * Kawarp WebGL Fluid Background Engine for LX04 Desk Hub
 * Ported from better-lyrics/kawarp (MIT License): https://github.com/better-lyrics/kawarp
 * Uses 128x128 FBO Kawase Blur + 2-octave Simplex Domain Warping + Crossfade + Dithering
 * Tuned for Xiaomi LX04 (MT8167 / PowerVR GE8300) with 24fps cap & low-res canvas scaling
 */
(function (global) {
  'use strict';

  var BLUR_SIZE = 128;

  var VERTEX_SHADER = [
    'attribute vec2 a_position;',
    'attribute vec2 a_texCoord;',
    'varying vec2 v_texCoord;',
    'void main() {',
    '  gl_Position = vec4(a_position, 0.0, 1.0);',
    '  v_texCoord = a_texCoord;',
    '}'
  ].join('\n');

  var KAWASE_BLUR_SHADER = [
    'precision highp float;',
    'uniform sampler2D u_texture;',
    'uniform vec2 u_resolution;',
    'uniform float u_offset;',
    'varying vec2 v_texCoord;',
    'void main() {',
    '  highp vec2 texelSize = 1.0 / u_resolution;',
    '  highp vec4 color = vec4(0.0);',
    '  color += texture2D(u_texture, v_texCoord + vec2(-u_offset, -u_offset) * texelSize);',
    '  color += texture2D(u_texture, v_texCoord + vec2(u_offset, -u_offset) * texelSize);',
    '  color += texture2D(u_texture, v_texCoord + vec2(-u_offset, u_offset) * texelSize);',
    '  color += texture2D(u_texture, v_texCoord + vec2(u_offset, u_offset) * texelSize);',
    '  gl_FragColor = color * 0.25;',
    '}'
  ].join('\n');

  var BLEND_SHADER = [
    'precision highp float;',
    'uniform sampler2D u_texture1;',
    'uniform sampler2D u_texture2;',
    'uniform float u_blend;',
    'varying vec2 v_texCoord;',
    'void main() {',
    '  vec4 c1 = texture2D(u_texture1, v_texCoord);',
    '  vec4 c2 = texture2D(u_texture2, v_texCoord);',
    '  gl_FragColor = mix(c1, c2, u_blend);',
    '}'
  ].join('\n');

  var TINT_SHADER = [
    'precision highp float;',
    'uniform sampler2D u_texture;',
    'uniform vec3 u_tintColor;',
    'uniform float u_tintIntensity;',
    'varying vec2 v_texCoord;',
    'void main() {',
    '  vec4 color = texture2D(u_texture, v_texCoord);',
    '  float luma = dot(color.rgb, vec3(0.299, 0.587, 0.114));',
    '  float darkMask = 1.0 - smoothstep(0.0, 0.5, luma);',
    '  color.rgb = mix(color.rgb, u_tintColor, darkMask * u_tintIntensity);',
    '  gl_FragColor = color;',
    '}'
  ].join('\n');

  var DOMAIN_WARP_SHADER = [
    'precision highp float;',
    'uniform sampler2D u_texture;',
    'uniform float u_time;',
    'uniform float u_intensity;',
    'varying vec2 v_texCoord;',
    'vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }',
    'vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }',
    'vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }',
    'float snoise(vec2 v) {',
    '  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);',
    '  vec2 i  = floor(v + dot(v, C.yy));',
    '  vec2 x0 = v - i + dot(i, C.xx);',
    '  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);',
    '  vec4 x12 = x0.xyxy + C.xxzz;',
    '  x12.xy -= i1;',
    '  i = mod289(i);',
    '  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));',
    '  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);',
    '  m = m * m; m = m * m;',
    '  vec3 x = 2.0 * fract(p * C.www) - 1.0;',
    '  vec3 h = abs(x) - 0.5;',
    '  vec3 ox = floor(x + 0.5);',
    '  vec3 a0 = x - ox;',
    '  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);',
    '  vec3 g;',
    '  g.x = a0.x * x0.x + h.x * x0.y;',
    '  g.yz = a0.yz * x12.xz + h.yz * x12.yw;',
    '  return 130.0 * dot(m, g);',
    '}',
    'void main() {',
    '  vec2 uv = v_texCoord;',
    '  float t = u_time * 0.05;',
    '  vec2 center = uv - 0.5;',
    '  float centerWeight = 1.0 - smoothstep(0.0, 0.72, length(center));',
    '  float n1 = snoise(uv * 0.35 + vec2(t, t * 0.7));',
    '  float n2 = snoise(uv * 0.35 + vec2(-t * 0.8, t * 0.5) + vec2(50.0, 50.0));',
    '  float n3 = snoise(uv * 0.9 + vec2(t * 1.2, -t) + vec2(100.0, 0.0));',
    '  float n4 = snoise(uv * 0.9 + vec2(-t, t * 1.1) + vec2(0.0, 100.0));',
    '  vec2 warp = vec2(n1 * 0.65 + n3 * 0.35, n2 * 0.65 + n4 * 0.35) * centerWeight;',
    '  vec2 warpedUV = clamp(uv + warp * u_intensity, 0.0, 1.0);',
    '  gl_FragColor = texture2D(u_texture, warpedUV);',
    '}'
  ].join('\n');

  var OUTPUT_SHADER = [
    'precision highp float;',
    'uniform sampler2D u_texture;',
    'uniform float u_saturation;',
    'uniform float u_dithering;',
    'uniform float u_time;',
    'uniform float u_scale;',
    'uniform vec2 u_resolution;',
    'varying vec2 v_texCoord;',
    'highp float hash(highp vec3 p) {',
    '  p = fract(p * 0.1031);',
    '  p += dot(p, p.zyx + 31.32);',
    '  return fract((p.x + p.y) * p.z);',
    '}',
    'void main() {',
    '  vec2 uv = clamp((v_texCoord - 0.5) / u_scale + 0.5, 0.0, 1.0);',
    '  vec4 color = texture2D(u_texture, uv);',
    '  vec2 center = v_texCoord - 0.5;',
    '  float vignette = 1.0 - dot(center, center) * 0.42;',
    '  color.rgb *= vignette;',
    '  float gray = dot(color.rgb, vec3(0.299, 0.587, 0.114));',
    '  color.rgb = mix(vec3(gray), color.rgb, u_saturation);',
    '  highp vec2 pixelPos = floor(v_texCoord * u_resolution);',
    '  highp float noise = hash(vec3(pixelPos, floor(u_time * 30.0)));',
    '  color.rgb += (noise - 0.5) * u_dithering;',
    '  gl_FragColor = vec4(clamp(color.rgb, 0.0, 1.0), 1.0);',
    '}'
  ].join('\n');

  function compileShader(gl, type, source) {
    var shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      var err = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error('Kawarp shader compile error: ' + err);
    }
    return shader;
  }

  function createProgram(gl, vsSource, fsSource) {
    var vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
    var fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
    var prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      var err = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error('Kawarp program link error: ' + err);
    }
    return prog;
  }

  function createTexture(gl, width, height) {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (width && height) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    return tex;
  }

  function createFBO(gl, width, height) {
    var texture = createTexture(gl, width, height);
    var fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo: fbo, texture: texture, width: width, height: height };
  }

  function extractAccentRgb(source) {
    try {
      var c = document.createElement('canvas');
      c.width = 24;
      c.height = 24;
      var ctx = c.getContext('2d');
      ctx.drawImage(source, 0, 0, 24, 24);
      var data = ctx.getImageData(0, 0, 24, 24).data;
      var bestScore = -1;
      var best = [110, 178, 255];
      for (var i = 0; i < data.length; i += 4) {
        var r = data[i];
        var g = data[i + 1];
        var b = data[i + 2];
        var max = Math.max(r, g, b);
        var min = Math.min(r, g, b);
        var sat = max === 0 ? 0 : (max - min) / max;
        var luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        if (luma < 0.22 || luma > 0.88) continue;
        var score = sat * 2.2 + (1 - Math.abs(luma - 0.56));
        if (score > bestScore) {
          bestScore = score;
          best = [r, g, b];
        }
      }
      // Lift slightly so glow is luminous on dark background
      var lift = function (v) { return Math.min(255, Math.round(v * 0.82 + 52)); };
      return [lift(best[0]), lift(best[1]), lift(best[2])];
    } catch (e) {
      return [120, 185, 255];
    }
  }

  function Kawarp(canvas, options) {
    options = options || {};
    this.canvas = canvas;
    this.warpIntensity = options.warpIntensity != null ? options.warpIntensity : 0.92;
    this.blurPasses = options.blurPasses != null ? options.blurPasses : 8;
    this.animationSpeed = options.animationSpeed != null ? options.animationSpeed : 1.05;
    this.transitionDuration = options.transitionDuration != null ? options.transitionDuration : 1100;
    this.saturation = options.saturation != null ? options.saturation : 1.55;
    this.tintColor = options.tintColor || [0.06, 0.08, 0.15];
    this.tintIntensity = options.tintIntensity != null ? options.tintIntensity : 0.28;
    this.dithering = options.dithering != null ? options.dithering : 0.01;
    this.scale = options.scale != null ? options.scale : 1.06;
    this.frameIntervalMs = options.fpsCap ? Math.round(1000 / options.fpsCap) : 42; // ~24fps

    var gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance'
    });
    if (!gl) throw new Error('WebGL not supported');
    this.gl = gl;

    this.blurProgram = createProgram(gl, VERTEX_SHADER, KAWASE_BLUR_SHADER);
    this.blendProgram = createProgram(gl, VERTEX_SHADER, BLEND_SHADER);
    this.tintProgram = createProgram(gl, VERTEX_SHADER, TINT_SHADER);
    this.warpProgram = createProgram(gl, VERTEX_SHADER, DOMAIN_WARP_SHADER);
    this.outputProgram = createProgram(gl, VERTEX_SHADER, OUTPUT_SHADER);

    this.posLoc = gl.getAttribLocation(this.blurProgram, 'a_position');
    this.texLoc = gl.getAttribLocation(this.blurProgram, 'a_texCoord');

    this.uniforms = {
      blur: {
        resolution: gl.getUniformLocation(this.blurProgram, 'u_resolution'),
        texture: gl.getUniformLocation(this.blurProgram, 'u_texture'),
        offset: gl.getUniformLocation(this.blurProgram, 'u_offset')
      },
      blend: {
        texture1: gl.getUniformLocation(this.blendProgram, 'u_texture1'),
        texture2: gl.getUniformLocation(this.blendProgram, 'u_texture2'),
        blend: gl.getUniformLocation(this.blendProgram, 'u_blend')
      },
      tint: {
        texture: gl.getUniformLocation(this.tintProgram, 'u_texture'),
        tintColor: gl.getUniformLocation(this.tintProgram, 'u_tintColor'),
        tintIntensity: gl.getUniformLocation(this.tintProgram, 'u_tintIntensity')
      },
      warp: {
        texture: gl.getUniformLocation(this.warpProgram, 'u_texture'),
        time: gl.getUniformLocation(this.warpProgram, 'u_time'),
        intensity: gl.getUniformLocation(this.warpProgram, 'u_intensity')
      },
      output: {
        texture: gl.getUniformLocation(this.outputProgram, 'u_texture'),
        saturation: gl.getUniformLocation(this.outputProgram, 'u_saturation'),
        dithering: gl.getUniformLocation(this.outputProgram, 'u_dithering'),
        time: gl.getUniformLocation(this.outputProgram, 'u_time'),
        scale: gl.getUniformLocation(this.outputProgram, 'u_scale'),
        resolution: gl.getUniformLocation(this.outputProgram, 'u_resolution')
      }
    };

    this.positionBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.positionBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    this.texCoordBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.texCoordBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);

    this.sourceTexture = createTexture(gl);
    this.blurFBO1 = createFBO(gl, BLUR_SIZE, BLUR_SIZE);
    this.blurFBO2 = createFBO(gl, BLUR_SIZE, BLUR_SIZE);
    this.currentAlbumFBO = createFBO(gl, BLUR_SIZE, BLUR_SIZE);
    this.nextAlbumFBO = createFBO(gl, BLUR_SIZE, BLUR_SIZE);
    this.warpFBO = createFBO(gl, canvas.width || 256, canvas.height || 154);

    this.hasImage = false;
    this.isPlaying = false;
    this.isTransitioning = false;
    this.transitionStartTime = 0;
    this.accumulatedTime = 12.0;
    this.lastFrameTime = 0;
    this.lastDrawTime = 0;
    this.rafId = null;
    this.loadSeq = 0;
  }

  Kawarp.prototype.bindQuad = function (program) {
    var gl = this.gl;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.positionBuffer);
    gl.enableVertexAttribArray(this.posLoc);
    gl.vertexAttribPointer(this.posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.texCoordBuffer);
    gl.enableVertexAttribArray(this.texLoc);
    gl.vertexAttribPointer(this.texLoc, 2, gl.FLOAT, false, 0, 0);
  };

  Kawarp.prototype.renderBlurInto = function (targetFBO) {
    var gl = this.gl;
    gl.viewport(0, 0, BLUR_SIZE, BLUR_SIZE);

    // 1. Tint pass from sourceTexture -> blurFBO1
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurFBO1.fbo);
    this.bindQuad(this.tintProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
    gl.uniform1i(this.uniforms.tint.texture, 0);
    gl.uniform3fv(this.uniforms.tint.tintColor, this.tintColor);
    gl.uniform1f(this.uniforms.tint.tintIntensity, this.tintIntensity);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 2. Kawase blur ping-pong
    var readFBO = this.blurFBO1;
    var writeFBO = this.blurFBO2;
    this.bindQuad(this.blurProgram);
    gl.uniform2f(this.uniforms.blur.resolution, BLUR_SIZE, BLUR_SIZE);
    gl.uniform1i(this.uniforms.blur.texture, 0);

    var passes = Math.max(1, this.blurPasses);
    for (var i = 0; i < passes; i++) {
      var dest = i === passes - 1 ? targetFBO : writeFBO;
      gl.bindFramebuffer(gl.FRAMEBUFFER, dest.fbo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, readFBO.texture);
      gl.uniform1f(this.uniforms.blur.offset, i + 0.5);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      var tmp = readFBO;
      readFBO = writeFBO;
      writeFBO = tmp;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };

  Kawarp.prototype.uploadSource = function (sourceEl) {
    var gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceEl);

    if (!this.hasImage || !this.isPlaying) {
      this.renderBlurInto(this.currentAlbumFBO);
      this.hasImage = true;
      this.isTransitioning = false;
      this.renderFrame();
    } else {
      if (this.isTransitioning) {
        // Snap current transition cleanly into currentAlbumFBO before starting next
        this.bakeCurrentBlend();
      }
      this.renderBlurInto(this.nextAlbumFBO);
      this.isTransitioning = true;
      this.transitionStartTime = performance.now();
    }
  };

  Kawarp.prototype.bakeCurrentBlend = function () {
    var gl = this.gl;
    var t = Math.min(1, (performance.now() - this.transitionStartTime) / this.transitionDuration);
    gl.viewport(0, 0, BLUR_SIZE, BLUR_SIZE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurFBO1.fbo);
    this.bindQuad(this.blendProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.currentAlbumFBO.texture);
    gl.uniform1i(this.uniforms.blend.texture1, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.nextAlbumFBO.texture);
    gl.uniform1i(this.uniforms.blend.texture2, 1);
    gl.uniform1f(this.uniforms.blend.blend, t);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    var swap = this.currentAlbumFBO;
    this.currentAlbumFBO = this.blurFBO1;
    this.blurFBO1 = swap;
    this.isTransitioning = false;
  };

  Kawarp.prototype.loadGradient = function (colors, angleDeg) {
    var c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    var ctx = c.getContext('2d');
    var rad = ((angleDeg != null ? angleDeg : 135) * Math.PI) / 180;
    var x1 = 64 - Math.cos(rad) * 64;
    var y1 = 64 - Math.sin(rad) * 64;
    var x2 = 64 + Math.cos(rad) * 64;
    var y2 = 64 + Math.sin(rad) * 64;
    var grad = ctx.createLinearGradient(x1, y1, x2, y2);
    var list = colors && colors.length >= 2 ? colors : ['#0c1736', '#213a78', '#151c40', '#382369'];
    for (var i = 0; i < list.length; i++) {
      grad.addColorStop(i / (list.length - 1), list[i]);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    this.uploadSource(c);
  };

  Kawarp.prototype.loadImage = function (url, onDone) {
    var self = this;
    var seq = ++this.loadSeq;
    var img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = function () {
      if (seq !== self.loadSeq) return;
      try {
        self.uploadSource(img);
        var accent = extractAccentRgb(img);
        if (onDone) onDone(null, accent);
      } catch (err) {
        if (onDone) onDone(err, null);
      }
    };
    img.onerror = function () {
      if (seq !== self.loadSeq) return;
      if (onDone) onDone(new Error('Image load failed'), null);
    };
    img.src = url;
  };

  Kawarp.prototype.renderFrame = function () {
    if (!this.hasImage) return;
    var gl = this.gl;
    var w = this.canvas.width;
    var h = this.canvas.height;
    var albumTex = this.currentAlbumFBO.texture;

    if (this.isTransitioning) {
      var elapsed = performance.now() - this.transitionStartTime;
      var progress = Math.min(1, elapsed / this.transitionDuration);
      var eased = progress * progress * (3 - 2 * progress);

      gl.viewport(0, 0, BLUR_SIZE, BLUR_SIZE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurFBO1.fbo);
      this.bindQuad(this.blendProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.currentAlbumFBO.texture);
      gl.uniform1i(this.uniforms.blend.texture1, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.nextAlbumFBO.texture);
      gl.uniform1i(this.uniforms.blend.texture2, 1);
      gl.uniform1f(this.uniforms.blend.blend, eased);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      albumTex = this.blurFBO1.texture;

      if (progress >= 1) {
        var tmp = this.currentAlbumFBO;
        this.currentAlbumFBO = this.nextAlbumFBO;
        this.nextAlbumFBO = tmp;
        this.isTransitioning = false;
        albumTex = this.currentAlbumFBO.texture;
      }
    }

    // Domain warp pass into warpFBO
    gl.viewport(0, 0, this.warpFBO.width, this.warpFBO.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.warpFBO.fbo);
    this.bindQuad(this.warpProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, albumTex);
    gl.uniform1i(this.uniforms.warp.texture, 0);
    gl.uniform1f(this.uniforms.warp.time, this.accumulatedTime);
    gl.uniform1f(this.uniforms.warp.intensity, this.warpIntensity);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Final output pass to canvas
    gl.viewport(0, 0, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.bindQuad(this.outputProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.warpFBO.texture);
    gl.uniform1i(this.uniforms.output.texture, 0);
    gl.uniform1f(this.uniforms.output.saturation, this.saturation);
    gl.uniform1f(this.uniforms.output.dithering, this.dithering);
    gl.uniform1f(this.uniforms.output.time, this.accumulatedTime);
    gl.uniform1f(this.uniforms.output.scale, this.scale);
    gl.uniform2f(this.uniforms.output.resolution, w, h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  Kawarp.prototype.start = function () {
    if (this.isPlaying) return;
    this.isPlaying = true;
    this.lastFrameTime = performance.now();
    this.lastDrawTime = 0;
    var self = this;
    function tick(now) {
      if (!self.isPlaying) return;
      self.rafId = requestAnimationFrame(tick);
      if (now - self.lastDrawTime < self.frameIntervalMs) return;
      var dt = Math.min(0.1, (now - self.lastFrameTime) / 1000);
      self.lastFrameTime = now;
      self.lastDrawTime = now;
      self.accumulatedTime += dt * self.animationSpeed;
      self.renderFrame();
    }
    this.rafId = requestAnimationFrame(tick);
  };

  Kawarp.prototype.stop = function () {
    this.isPlaying = false;
    if (this.rafId != null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  };

  global.Kawarp = Kawarp;
})(window);
