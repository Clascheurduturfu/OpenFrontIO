import { getPaletteSize } from "../utils/ColorUtils";
import { createMapQuad, createProgram, shaderSrc } from "../utils/GlUtils";
import { TILE_DEFINES } from "../utils/TileCodec";
import fogFragSrc from "../shaders/fog-of-war/fog-of-war.frag.glsl?raw";
import overlayVertSrc from "../shaders/map-overlay/overlay.vert.glsl?raw";

const MAX_VISION_CIRCLES = 64;
const MAX_JAM_CIRCLES = 16;

export interface FogVisionCircle {
  x: number;
  y: number;
  radius: number;
  isSatellite: boolean;
}

export interface FogJamCircle {
  x: number;
  y: number;
  radius: number;
}

export interface FogOfWarData {
  enabled: boolean;
  friendlySmallIDs: readonly number[];
  visionCircles: readonly FogVisionCircle[];
  jamCircles: readonly FogJamCircle[];
}

export class FogOfWarPass {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private tileTex: WebGLTexture;
  private friendlyTex: WebGLTexture;
  private friendlyCpu: Uint8Array;
  private mapW: number;
  private mapH: number;

  private uCamera: WebGLUniformLocation;
  private uMapSize: WebGLUniformLocation;
  private uTime: WebGLUniformLocation;
  private uVisionCount: WebGLUniformLocation;
  private uVisionCircles: WebGLUniformLocation;
  private uJamCount: WebGLUniformLocation;
  private uJamCircles: WebGLUniformLocation;

  private enabled = false;
  private visionCount = 0;
  private visionBuf = new Float32Array(MAX_VISION_CIRCLES * 4);
  private jamCount = 0;
  private jamBuf = new Float32Array(MAX_JAM_CIRCLES * 4);
  private readonly startTime = performance.now();

  constructor(
    gl: WebGL2RenderingContext,
    mapW: number,
    mapH: number,
    tileTex: WebGLTexture,
  ) {
    this.gl = gl;
    this.mapW = mapW;
    this.mapH = mapH;
    this.tileTex = tileTex;

    this.program = createProgram(
      gl,
      overlayVertSrc,
      shaderSrc(fogFragSrc, { ...TILE_DEFINES }),
      "FogOfWarPass",
    );

    this.uCamera = gl.getUniformLocation(this.program, "uCamera")!;
    this.uMapSize = gl.getUniformLocation(this.program, "uMapSize")!;
    this.uTime = gl.getUniformLocation(this.program, "uTime")!;
    this.uVisionCount = gl.getUniformLocation(this.program, "uVisionCount")!;
    this.uVisionCircles = gl.getUniformLocation(
      this.program,
      "uVisionCircles",
    )!;
    this.uJamCount = gl.getUniformLocation(this.program, "uJamCount")!;
    this.uJamCircles = gl.getUniformLocation(this.program, "uJamCircles")!;

    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, "uTileTex"), 0);
    gl.uniform1i(gl.getUniformLocation(this.program, "uFriendlyTex"), 1);

    const paletteSize = getPaletteSize();
    this.friendlyCpu = new Uint8Array(paletteSize);
    this.friendlyTex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.friendlyTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8UI,
      paletteSize,
      1,
      0,
      gl.RED_INTEGER,
      gl.UNSIGNED_BYTE,
      this.friendlyCpu,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.vao = createMapQuad(gl, mapW, mapH);
  }

  update(data: FogOfWarData | null): void {
    if (!data || !data.enabled) {
      this.enabled = false;
      return;
    }
    this.enabled = true;

    this.friendlyCpu.fill(0);
    for (const id of data.friendlySmallIDs) {
      if (id >= 0 && id < this.friendlyCpu.length) {
        this.friendlyCpu[id] = 1;
      }
    }
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.friendlyTex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      this.friendlyCpu.length,
      1,
      gl.RED_INTEGER,
      gl.UNSIGNED_BYTE,
      this.friendlyCpu,
    );

    const vCount = Math.min(MAX_VISION_CIRCLES, data.visionCircles.length);
    this.visionCount = vCount;
    for (let i = 0; i < vCount; i++) {
      const c = data.visionCircles[i];
      this.visionBuf[i * 4 + 0] = c.x;
      this.visionBuf[i * 4 + 1] = c.y;
      this.visionBuf[i * 4 + 2] = c.radius;
      this.visionBuf[i * 4 + 3] = c.isSatellite ? 1 : 0;
    }

    const jCount = Math.min(MAX_JAM_CIRCLES, data.jamCircles.length);
    this.jamCount = jCount;
    for (let i = 0; i < jCount; i++) {
      const c = data.jamCircles[i];
      this.jamBuf[i * 4 + 0] = c.x;
      this.jamBuf[i * 4 + 1] = c.y;
      this.jamBuf[i * 4 + 2] = c.radius;
      this.jamBuf[i * 4 + 3] = 0;
    }
  }

  draw(cameraMatrix: Float32Array): void {
    if (!this.enabled) return;

    const gl = this.gl;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    gl.uniform2f(this.uMapSize, this.mapW, this.mapH);
    gl.uniform1f(this.uTime, (performance.now() - this.startTime) / 1000);
    gl.uniform1i(this.uVisionCount, this.visionCount);
    if (this.visionCount > 0) {
      gl.uniform4fv(this.uVisionCircles, this.visionBuf);
    }
    gl.uniform1i(this.uJamCount, this.jamCount);
    if (this.jamCount > 0) {
      gl.uniform4fv(this.uJamCircles, this.jamBuf);
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.friendlyTex);

    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
    gl.deleteTexture(this.friendlyTex);
  }
}
