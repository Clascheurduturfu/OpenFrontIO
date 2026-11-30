#version 300 es
precision highp float;
precision highp usampler2D;

uniform usampler2D uTileTex;      // R16UI — tile state per cell
uniform usampler2D uFriendlyTex;  // R8UI  — PALETTE_SIZE×1, 1 = self/ally/team
uniform vec2 uMapSize;
uniform float uTime;

uniform int uVisionCount;
uniform vec4 uVisionCircles[64];  // xy = center, z = radius, w = 1 if satellite else 0

uniform int uJamCount;
uniform vec4 uJamCircles[16];     // xy = center, z = radius

in vec2 vWorldPos;
out vec4 fragColor;

bool isFriendlyTile(ivec2 tc) {
  if (tc.x < 0 || tc.y < 0 || tc.x >= int(uMapSize.x) || tc.y >= int(uMapSize.y)) {
    return false;
  }
  uint raw = texelFetch(uTileTex, tc, 0).r;
  uint owner = raw & uint(OWNER_MASK);
  if (owner == 0u) return false;
  return texelFetch(uFriendlyTex, ivec2(int(owner), 0), 0).r > 0u;
}

void main() {
  ivec2 tc = ivec2(floor(vWorldPos));
  if (tc.x < 0 || tc.y < 0 || tc.x >= int(uMapSize.x) || tc.y >= int(uMapSize.y)) {
    discard;
  }

  // Own or allied territory is always crystal clear
  if (isFriendlyTile(tc)) {
    discard;
  }

  // Soft 12-tile border visibility halo around friendly territory
  // Sample 8 cardinal/diagonal points at 6 and 12 tiles
  const ivec2 DIRS[8] = ivec2[8](
    ivec2(1, 0), ivec2(-1, 0), ivec2(0, 1), ivec2(0, -1),
    ivec2(1, 1), ivec2(-1, 1), ivec2(1, -1), ivec2(-1, -1)
  );
  bool nearInner = false;
  bool nearOuter = false;
  for (int i = 0; i < 8; i++) {
    if (isFriendlyTile(tc + DIRS[i] * 6)) {
      nearInner = true;
      break;
    }
    if (isFriendlyTile(tc + DIRS[i] * 12)) {
      nearOuter = true;
    }
  }
  if (nearInner) {
    discard;
  }

  // Check enemy EW jamming zones (blocks friendly Satellite optics)
  bool inEnemyJam = false;
  float jamEdge = 0.0;
  for (int j = 0; j < 16; j++) {
    if (j >= uJamCount) break;
    vec4 jc = uJamCircles[j];
    float jd = length(vWorldPos - jc.xy);
    if (jd < jc.z) {
      inEnemyJam = true;
      jamEdge = max(jamEdge, 1.0 - smoothstep(jc.z - 4.0, jc.z, jd));
    }
  }

  // Check active recon vision circles (Drones, Balloons, Satellites, Spies, Jets, Radars)
  float bestReveal = nearOuter ? 0.55 : 0.0;
  float ringGlow = 0.0;
  bool satJammedHere = false;

  for (int i = 0; i < 64; i++) {
    if (i >= uVisionCount) break;
    vec4 vc = uVisionCircles[i];
    float d = length(vWorldPos - vc.xy);
    float r = vc.z;
    if (d <= r + 2.5) {
      if (vc.w > 0.5 && inEnemyJam) {
        satJammedHere = true;
        continue;
      }
      float reveal = 1.0 - smoothstep(r - 4.0, r, d);
      bestReveal = max(bestReveal, reveal);
      // Subtle cyan recon perimeter ring
      float ring = 1.0 - smoothstep(0.0, 2.0, abs(d - r));
      ringGlow = max(ringGlow, ring);
    }
  }

  if (bestReveal >= 0.99 && ringGlow <= 0.01) {
    discard;
  }

  // Tactical dark fog shroud with subtle coordinate grid
  vec3 fogColor = vec3(0.04, 0.06, 0.11);
  vec2 gridMod = mod(vWorldPos, 32.0);
  float gridLine = (gridMod.x < 0.7 || gridMod.y < 0.7) ? 0.04 : 0.0;
  fogColor += vec3(0.12, 0.22, 0.35) * gridLine;

  float fogAlpha = 0.88 * (1.0 - bestReveal);

  // If a Satellite pass is actively jammed by an enemy EW Station, add subtle cyber static
  if (satJammedHere && bestReveal < 0.5) {
    float n = fract(sin(dot(floor(vWorldPos * 0.5) + floor(uTime * 12.0), vec2(12.9898, 78.233))) * 43758.5453);
    fogColor = mix(fogColor, vec3(0.45, 0.12, 0.65), 0.25 + 0.25 * n * jamEdge);
  }

  // Add subtle glowing recon scanner perimeter ring
  if (ringGlow > 0.01) {
    float pulse = 0.75 + 0.25 * sin(uTime * 3.0);
    vec3 ringCol = vec3(0.22, 0.88, 1.0);
    fogColor = mix(fogColor, ringCol, ringGlow * 0.85);
    fogAlpha = max(fogAlpha, ringGlow * 0.42 * pulse);
  }

  if (fogAlpha <= 0.005) discard;
  fragColor = vec4(fogColor, fogAlpha);
}
