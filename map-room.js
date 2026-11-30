import { BackSide, BoxGeometry, Mesh, ShaderMaterial } from 'three'

export function createMapRoom(orbCenter) {
  const material = new ShaderMaterial({
    side: BackSide,
    uniforms: { orbCenter: { value: orbCenter } },
    vertexShader: `
      varying vec3 point;
      varying vec3 inward;
      void main() {
        point = (modelMatrix * vec4(position, 1.0)).xyz;
        // The map camera faces along -Z, so view and world axes coincide.
        inward = -normalMatrix * normal;
        gl_Position = projectionMatrix * viewMatrix * vec4(point, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 orbCenter;
      varying vec3 point;
      varying vec3 inward;
      void main() {
        vec3 n = normalize(inward);
        // Each panel has a flat normal up to its join. A broad key gives
        // adjoining planes different tones while the local fill stays soft.
        vec3 key = normalize(vec3(-0.47, 0.86, 0.11));
        vec3 fill = normalize(vec3(-2.7, 3.8, 2.3) - point);
        float light = 0.966 + 0.028 * dot(n, key) + 0.010 * dot(n, fill);

        // Approximate the solid angle of the unit orb seen from the lining.
        // The key light shifts the penumbra away from the bright shoulder.
        vec3 toOrb = orbCenter - point;
        float distance2 = max(dot(toOrb, toOrb), 1.0);
        float occlusion = max(dot(n, toOrb * inversesqrt(distance2)), 0.0) / distance2;
        light -= 0.095 * occlusion;
        vec2 offset = point.xz - orbCenter.xz - vec2(0.17, -0.20);
        float spread = 0.36 + 0.28 * max(0.0, -point.y - 1.0);
        light -= 0.115 * max(n.y, 0.0) * exp(-dot(offset, offset) / (2.0 * spread * spread));

        float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        gl_FragColor = sRGBTransferEOTF(vec4(vec3(light + (grain - 0.5) * 0.006), 1.0));
        #include <colorspace_fragment>
      }`,
  })
  const room = new Mesh(new BoxGeometry(1, 1, 1), material)
  const back = -2.8
  const front = 7.2
  room.position.z = (front + back) / 2
  return {
    mesh: room,
    resize(viewWidth, viewHeight, cameraZ) {
      const wallScale = 0.53 * (cameraZ - back) / cameraZ
      // Keep the floor close enough to the orb to read its elevation on tall screens.
      const halfHeight = Math.min(1.67, Math.max(1.32, viewHeight * 0.37))
      room.scale.set(Math.max(3.6, viewWidth * wallScale), halfHeight * 2, front - back)
    },
  }
}
