export type GpuLifeOptions = {
  threshold: number;
  invert: boolean;
  accumulate: boolean;
  scale: number;
  generations: number;
  liveColor: string;
};

export function createGpuVideoLife(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement | null,
  initial: Partial<GpuLifeOptions> = {},
) {
  const context = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: video === null,
  });
  if (!context) throw new Error("WebGL2 is required");
  const gl: WebGL2RenderingContext = context;

  const options: GpuLifeOptions = {
    threshold: 255,    // 0–255
    invert: true,     // true: dark pixels are alive
    accumulate: true,  // true: add video cells to the existing Life state
    scale: 1,        // Life resolution relative to video resolution
    generations: 5,   // Life steps per processed video frame
    liveColor: "#ffffff",
    ...initial,
  };

  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  gl.disable(gl.BLEND);
  gl.disable(gl.DITHER);

  const vertexSource = `#version 300 es
    void main() {
      vec2 p = gl_VertexID == 0 ? vec2(-1.0, -1.0) :
               gl_VertexID == 1 ? vec2( 3.0, -1.0) :
                                    vec2(-1.0,  3.0);
      gl_Position = vec4(p, 0.0, 1.0);
    }
  `;

  const seedSource = `#version 300 es
    precision highp float;
    precision highp int;

    uniform sampler2D u_video;
    uniform sampler2D u_previous;
    uniform ivec2 u_size;
    uniform float u_threshold;
    uniform int u_invert;
    uniform int u_accumulate;
    out vec4 outColor;

    void main() {
      ivec2 p = ivec2(gl_FragCoord.xy);
      vec3 rgb = texture(u_video, gl_FragCoord.xy / vec2(u_size)).rgb;
      float brightness = dot(rgb, vec3(0.2126, 0.7152, 0.0722));

      bool fromVideo = u_invert != 0
        ? brightness < u_threshold
        : brightness >= u_threshold;
      bool previous = texelFetch(u_previous, p, 0).r > 0.5;
      bool alive = u_accumulate != 0
        ? previous || fromVideo
        : fromVideo;

      outColor = vec4(alive ? 1.0 : 0.0, 0.0, 0.0, 1.0);
    }
  `;

  const lifeSource = `#version 300 es
    precision highp float;
    precision highp int;

    uniform sampler2D u_state;
    uniform ivec2 u_size;
    out vec4 outColor;

    int cell(ivec2 p) {
      return texelFetch(u_state, p, 0).r > 0.5 ? 1 : 0;
    }

    void main() {
      ivec2 p = ivec2(gl_FragCoord.xy);

      // This example has a finite grid with a permanently dead border.
      if (p.x == 0 || p.y == 0 ||
          p.x == u_size.x - 1 || p.y == u_size.y - 1) {
        outColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
      }

      int neighbors =
        cell(p + ivec2(-1, -1)) +
        cell(p + ivec2( 0, -1)) +
        cell(p + ivec2( 1, -1)) +
        cell(p + ivec2(-1,  0)) +
        cell(p + ivec2( 1,  0)) +
        cell(p + ivec2(-1,  1)) +
        cell(p + ivec2( 0,  1)) +
        cell(p + ivec2( 1,  1));

      bool alive = cell(p) == 1;
      bool next = neighbors == 3 || (alive && neighbors == 2);
      outColor = vec4(next ? 1.0 : 0.0, 0.0, 0.0, 1.0);
    }
  `;

  const displaySource = `#version 300 es
    precision highp float;

    uniform sampler2D u_state;
    uniform vec2 u_canvasSize;
    uniform vec2 u_stateSize;
    uniform vec3 u_liveColor;
    out vec4 outColor;

    void main() {
      vec2 p = gl_FragCoord.xy;
      float canvasAspect = u_canvasSize.x / u_canvasSize.y;
      float stateAspect = u_stateSize.x / u_stateSize.y;
      vec2 uv;

      if (canvasAspect > stateAspect) {
        float width = u_canvasSize.y * stateAspect;
        float left = (u_canvasSize.x - width) * 0.5;
        if (p.x < left || p.x >= left + width) {
          outColor = vec4(0.015, 0.015, 0.018, 1.0);
          return;
        }
        uv = vec2((p.x - left) / width, p.y / u_canvasSize.y);
      } else {
        float height = u_canvasSize.x / stateAspect;
        float bottom = (u_canvasSize.y - height) * 0.5;
        if (p.y < bottom || p.y >= bottom + height) {
          outColor = vec4(0.015, 0.015, 0.018, 1.0);
          return;
        }
        uv = vec2(p.x / u_canvasSize.x, (p.y - bottom) / height);
      }

      float alive = texture(u_state, uv).r;
      vec3 deadColor = vec3(0.0, 0.0, 0.0);
      vec3 liveColor = u_liveColor;
      outColor = vec4(
        mix(deadColor, liveColor, step(0.5, alive)),
        1.0
      );
    }
  `;

  function makeProgram(fragmentSource: string): WebGLProgram {
    function compile(type: number, source: string): WebGLShader {
      const shader = gl.createShader(type);
      if (!shader) throw new Error("Could not create WebGL shader");
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const error = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new Error(error ?? "WebGL shader compilation failed");
      }
      return shader;
    }

    const vertex = compile(gl.VERTEX_SHADER, vertexSource);
    const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    if (!program) throw new Error("Could not create WebGL program");
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) ?? "WebGL program linking failed");
    }
    return program;
  }

  const seedProgram = makeProgram(seedSource);
  const lifeProgram = makeProgram(lifeSource);
  const displayProgram = makeProgram(displaySource);
  const uniform = (program: WebGLProgram, name: string): WebGLUniformLocation | null =>
    gl.getUniformLocation(program, name);

  const seedU = {
    video: uniform(seedProgram, "u_video"),
    previous: uniform(seedProgram, "u_previous"),
    size: uniform(seedProgram, "u_size"),
    threshold: uniform(seedProgram, "u_threshold"),
    invert: uniform(seedProgram, "u_invert"),
    accumulate: uniform(seedProgram, "u_accumulate"),
  };
  const lifeU = {
    state: uniform(lifeProgram, "u_state"),
    size: uniform(lifeProgram, "u_size"),
  };
  const displayU = {
    state: uniform(displayProgram, "u_state"),
    canvasSize: uniform(displayProgram, "u_canvasSize"),
    stateSize: uniform(displayProgram, "u_stateSize"),
    liveColor: uniform(displayProgram, "u_liveColor"),
  };

  const framebuffer = gl.createFramebuffer();
  const vao = gl.createVertexArray();
  if (!framebuffer || !vao) throw new Error("Could not create WebGL resources");
  gl.bindVertexArray(vao);

  let videoTexture: WebGLTexture | null = null;
  let states: WebGLTexture[] = [];
  let width = 0;
  let height = 0;
  let sourceWidth = 0;
  let sourceHeight = 0;
  let phase = 0;
  let frameCount = 0;
  let pendingFrame = false;
  let renderDirty = true;
  let fence: WebGLSync | null = null;
  let running = false;
  let animationId: number | null = null;
  let videoCallbackId: number | null = null;
  let lastVideoTime = -1;

  const hasVideoCallback =
    typeof video?.requestVideoFrameCallback === "function";

  function texture(format: number, w: number, h: number, filter: number): WebGLTexture {
    const result = gl.createTexture();
    if (!result) throw new Error("Could not create WebGL texture");
    gl.bindTexture(gl.TEXTURE_2D, result);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return result;
  }

  function attach(result: WebGLTexture): void {
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      result,
      0
    );
  }

  function clear(): void {
    if (!states.length) return;
    gl.clearColor(0, 0, 0, 1);
    for (const state of states) {
      attach(state);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    phase = 0;
    renderDirty = true;
  }

  function allocate(inputWidth = video?.videoWidth ?? sourceWidth, inputHeight = video?.videoHeight ?? sourceHeight): void {
    if (!inputWidth || !inputHeight) return;

    const maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    width = Math.max(2, Math.round(inputWidth * options.scale));
    height = Math.max(2, Math.round(inputHeight * options.scale));

    if (Math.max(inputWidth, inputHeight, width, height) > maxSize) {
      throw new Error(`Video or Life grid exceeds MAX_TEXTURE_SIZE ${maxSize}`);
    }

    if (videoTexture) gl.deleteTexture(videoTexture);
    for (const state of states) gl.deleteTexture(state);

    videoTexture = texture(
      gl.RGBA8, inputWidth, inputHeight, gl.LINEAR
    );
    states = [
      texture(gl.R8, width, height, gl.NEAREST),
      texture(gl.R8, width, height, gl.NEAREST),
    ];

    attach(states[0]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !==
      gl.FRAMEBUFFER_COMPLETE) {
      throw new Error("Life texture cannot be used as a render target");
    }
    sourceWidth = inputWidth;
    sourceHeight = inputHeight;
    clear();
    frameCount = 0;
    lastVideoTime = -1;
    pendingFrame = true;
  }

  function uploadVideo(source: TexImageSource): void {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, videoTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texSubImage2D(
      gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source
    );
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }

  function injectVideo(): void {
    const next = 1 - phase;
    attach(states[next]);
    gl.viewport(0, 0, width, height);
    gl.useProgram(seedProgram);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, videoTexture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, states[phase]);

    gl.uniform1i(seedU.video, 0);
    gl.uniform1i(seedU.previous, 1);
    gl.uniform2i(seedU.size, width, height);
    gl.uniform1f(seedU.threshold, options.threshold / 255);
    gl.uniform1i(seedU.invert, options.invert ? 1 : 0);
    gl.uniform1i(seedU.accumulate, options.accumulate ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    phase = next;
  }

  function step(): void {
    const next = 1 - phase;
    attach(states[next]);
    gl.viewport(0, 0, width, height);
    gl.useProgram(lifeProgram);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, states[phase]);

    gl.uniform1i(lifeU.state, 0);
    gl.uniform2i(lifeU.size, width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    phase = next;
  }

  function render(): void {
    if (video !== null) {
      const dpr = window.devicePixelRatio || 1;
      const canvasWidth = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const canvasHeight = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== canvasWidth) canvas.width = canvasWidth;
      if (canvas.height !== canvasHeight) canvas.height = canvasHeight;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(displayProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, states[phase]);
    gl.uniform1i(displayU.state, 0);
    gl.uniform2f(displayU.canvasSize, canvas.width, canvas.height);
    gl.uniform2f(displayU.stateSize, width, height);

    const hex = parseInt(options.liveColor.slice(1), 16);

    const r = ((hex >> 16) & 255) / 255;
    const g = ((hex >> 8) & 255) / 255;
    const b = (hex & 255) / 255;

    gl.uniform3f(displayU.liveColor, r, g, b);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    renderDirty = false;
  }

  function gpuReady(): boolean {
    if (!fence) return true;
    const status = gl.clientWaitSync(fence, 0, 0);
    if (status === gl.TIMEOUT_EXPIRED) return false;
    gl.deleteSync(fence);
    fence = null;
    return true;
  }

  function processFrame(source: TexImageSource): void {
    frameCount++;
    uploadVideo(source);
    injectVideo();
    const generations = Math.max(0, Math.floor(options.generations));
    for (let i = 0; i < generations; i++) step();
    render();
  }

  function processCanvasFrame(source: HTMLCanvasElement): void {
    if (video !== null) {
      throw new Error("Manual processing requires export mode")
    };

    if (!states.length || source.width !== sourceWidth || source.height !== sourceHeight) {
      allocate(source.width, source.height);
    }

    processFrame(source);
  }

  function scheduleVideoCallback(): void {
    if (!video || !running || !hasVideoCallback) return;
    videoCallbackId = video.requestVideoFrameCallback(() => {
      videoCallbackId = null;
      pendingFrame = true;
      scheduleVideoCallback();
    });
  }

  function tick(): void {
    if (!running || !video) return;

    if (!hasVideoCallback &&
      video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      video.currentTime !== lastVideoTime) {
      lastVideoTime = video.currentTime;
      pendingFrame = true;
    }

    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.max(1, Math.round(canvas.clientWidth * dpr)) ||
      canvas.height !== Math.max(1, Math.round(canvas.clientHeight * dpr))) {
      renderDirty = true;
    }

    if (gpuReady() && states.length) {
      if (pendingFrame &&
        video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        pendingFrame = false;
        processFrame(video);
        fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      } else if (renderDirty) {
        render();
        fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      }
    }

    animationId = requestAnimationFrame(tick);
  }

  const onMetadata = () => allocate();
  const onNewFrame = () => { pendingFrame = true; };
  const onSeek = () => {
    frameCount = 0;
    pendingFrame = true;
  };

  video?.addEventListener("loadedmetadata", onMetadata);
  video?.addEventListener("loadeddata", onNewFrame);
  video?.addEventListener("seeked", onSeek);

  function start(): void {
    if (!video || running) return;
    if (!states.length) allocate();
    running = true;
    scheduleVideoCallback();
    animationId = requestAnimationFrame(tick);
  }

  function stop(): void {
    running = false;
    if (animationId !== null) cancelAnimationFrame(animationId);
    animationId = null;
    if (videoCallbackId !== null && video?.cancelVideoFrameCallback) {
      video.cancelVideoFrameCallback(videoCallbackId);
    }
    videoCallbackId = null;
  }

  function configure(changes: Partial<GpuLifeOptions>): void {
    const previousScale = options.scale;

    Object.assign(options, changes);

    if (options.scale !== previousScale) {
      allocate();
    } else if (
      Object.keys(changes).some(key => key !== "liveColor")
    ) {
      pendingFrame = true;
    }

    if (changes.liveColor !== undefined) {
      renderDirty = true;

      if (!running && states.length) {
        render();
      }
    }
  }

  function dispose(): void {
    stop();
    video?.removeEventListener("loadedmetadata", onMetadata);
    video?.removeEventListener("loadeddata", onNewFrame);
    video?.removeEventListener("seeked", onSeek);
    if (fence) gl.deleteSync(fence);
    if (videoTexture) gl.deleteTexture(videoTexture);
    for (const state of states) gl.deleteTexture(state);
    gl.deleteProgram(seedProgram);
    gl.deleteProgram(lifeProgram);
    gl.deleteProgram(displayProgram);
    gl.deleteFramebuffer(framebuffer);
    gl.deleteVertexArray(vao);
  }

  return { start, stop, clear, configure, dispose, processCanvasFrame, getOptions: () => ({ ...options }) };
}
