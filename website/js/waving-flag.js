'use strict';

// Makes the flag on the flag kiosk page (kiosks/flag.kiosk) wave: draws the
// #flag image with WebGL on a canvas over #flagdiv, rippling away from the
// pole side on the left.  The motion repeats every LOOP_SECONDS without a seam.
// If the browser can't do it, the still image stays.

(function() {
  var LOOP_SECONDS = 24;
  var FRAME_MS = 1000 / 30;
  var MAX_CANVAS_WIDTH = 1600;  // Plenty for a TV, and keeps a Raspberry Pi comfortable

  var VERTEX_SHADER =
      'attribute vec2 corner;' +
      'varying vec2 at;' +
      'void main() { at = corner * 0.5 + 0.5; gl_Position = vec4(corner, 0.0, 1.0); }';

  // For each point on the canvas, finds the point of the flag that shows there.
  var FRAGMENT_SHADER = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    'precision highp float;',
    '#else',
    'precision mediump float;',
    '#endif',
    'varying vec2 at;',
    'uniform sampler2D flag;',
    'uniform vec2 origin;',   // the flag's lower left corner, in the canvas
    'uniform vec2 size;',     // its width and height
    'uniform vec2 pixel;',    // the size of a pixel, as a fraction of the flag
    'uniform float turn;',    // 0 to 2 pi over the loop
    // How far the cloth is toward the viewer.  turn is only ever multiplied by
    // whole numbers, so the loop closes.
    'float cloth(vec2 p) {',
    '  float loose = smoothstep(0.0, 0.5, p.x) * 0.75 + p.x * 0.25;',
    '  return loose * (0.55 * sin(9.0 * p.x - 2.2 * p.y - 16.0 * turn)',
    '                + 0.28 * sin(15.5 * p.x + 3.1 * p.y - 25.0 * turn + 1.3)',
    '                + 0.17 * sin(5.0 * p.x + 5.5 * p.y - 9.0 * turn + 4.0));',
    '}',
    'void main() {',
    '  vec2 p = (at - origin) / size;',
    '  float z = cloth(p);',
    '  vec2 q = p;',
    '  q.y -= 0.045 * z + 0.018 * p.x * sin(3.0 * turn);',
    '  q.x -= 0.012 * cloth(p + vec2(0.17, 0.0)) * p.x;',
    '  vec2 edge = smoothstep(vec2(0.0), pixel * 1.5, q)',
    '            * smoothstep(vec2(0.0), pixel * 1.5, 1.0 - q);',
    '  float alpha = edge.x * edge.y;',
    '  if (alpha <= 0.0) { gl_FragColor = vec4(0.0); return; }',
    '  vec2 slope = vec2(cloth(q + vec2(0.004, 0.0)) - cloth(q - vec2(0.004, 0.0)),',
    '                    cloth(q + vec2(0.0, 0.004)) - cloth(q - vec2(0.0, 0.004))) / 0.008;',
    '  vec3 normal = normalize(vec3(-0.085 * slope.x, -0.085 * slope.y, 1.0));',
    '  float light = dot(normal, normalize(vec3(-0.5, 0.45, 0.9)));',
    '  float shine = pow(max(dot(normal, normalize(vec3(-0.35, 0.3, 1.0))), 0.0), 30.0);',
    '  vec3 color = texture2D(flag, vec2(q.x, 1.0 - q.y)).rgb;',
    '  color = color * (0.30 + 0.85 * light) + 0.05 * shine;',
    '  gl_FragColor = vec4(min(color, 1.0) * alpha, alpha);',
    '}'].join('\n');

  function build_program(gl) {
    var program = gl.createProgram();
    [[gl.VERTEX_SHADER, VERTEX_SHADER], [gl.FRAGMENT_SHADER, FRAGMENT_SHADER]]
      .forEach(function(source) {
        var shader = gl.createShader(source[0]);
        gl.shaderSource(shader, source[1]);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          console.log(gl.getShaderInfoLog(shader));
        }
        gl.attachShader(program, shader);
      });
    gl.linkProgram(program);
    return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
  }

  // The flag as a texture.  Power-of-two dimensions, as WebGL needs for the
  // smaller copies (mipmaps) that keep the stripes and stars smooth.
  function load_texture(gl, image) {
    var still = document.createElement('canvas');
    still.width = 2048;
    still.height = 1024;
    still.getContext('2d').drawImage(image, 0, 0, still.width, still.height);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, still);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  function wave(image) {
    var canvas = document.createElement('canvas');
    canvas.id = 'flag-canvas';
    var gl = canvas.getContext('webgl', {alpha: true, antialias: false});
    var program = gl && build_program(gl);
    if (!program) {
      return;
    }
    var aspect = image.naturalWidth / image.naturalHeight;
    load_texture(gl, image);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var corner = gl.getAttribLocation(program, 'corner');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    var uniform = function(name) { return gl.getUniformLocation(program, name); };
    var turn = uniform('turn');

    function resize() {
      var width = canvas.clientWidth, height = canvas.clientHeight;
      var scale = Math.min(window.devicePixelRatio || 1, MAX_CANVAS_WIDTH / width);
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      gl.viewport(0, 0, canvas.width, canvas.height);
      // As large as fits, with room around it for the ripples
      var w = Math.min(0.9 * canvas.width, 0.84 * canvas.height * aspect);
      var h = w / aspect;
      gl.uniform2f(uniform('size'), w / canvas.width, h / canvas.height);
      gl.uniform2f(uniform('origin'), (1 - w / canvas.width) / 2, (1 - h / canvas.height) / 2);
      gl.uniform2f(uniform('pixel'), 1 / w, 1 / h);
    }

    var last = -Infinity;
    function draw(now) {
      if (gl.isContextLost()) {  // Back to the still image
        canvas.remove();
        image.style.visibility = '';
        return;
      }
      requestAnimationFrame(draw);
      if (now - last < FRAME_MS - 4) {
        return;
      }
      last = now;
      gl.uniform1f(turn, 2 * Math.PI * ((now / 1000 / LOOP_SECONDS) % 1));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    document.getElementById('flagdiv').appendChild(canvas);
    image.style.visibility = 'hidden';
    resize();
    window.addEventListener('resize', resize);
    requestAnimationFrame(draw);
  }

  window.addEventListener('load', function() {
    var image = document.getElementById('flag');
    if (image.naturalWidth > 0) {
      wave(image);
    }
  });
})();
