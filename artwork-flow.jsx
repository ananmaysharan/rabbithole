// Geometry, timing and filter sequence follow the Apple Music web lyrics view
// documented at https://www.aadishv.dev/music#reverse-engineering-the-web-app.
import { useEffect, useRef } from 'react'
import {
  Camera, LinearFilter, Mesh, PlaneGeometry, Scene, ShaderMaterial, Texture,
  Vector2, Vector4, WebGLRenderer, WebGLRenderTarget,
} from 'three'

const vertexShader = `
  varying vec2 positionUV;
  void main() {
    positionUV = uv;
    gl_Position = vec4(position.xy, 0., 1.);
  }`

const artworkShader = `
  varying vec2 positionUV;
  uniform sampler2D cover;
  uniform vec2 viewport;
  uniform vec4 angles;
  uniform vec2 orbitOne;
  uniform vec2 orbitTwo;

  mat2 rotate(float a) {
    return mat2(cos(a), sin(a), -sin(a), cos(a));
  }
  vec3 layer(vec3 previous, vec2 point, vec2 center, float size, float angle) {
    vec2 uv = rotate(-angle) * (point - center) / size + .5;
    if (min(uv.x, uv.y) < 0. || max(uv.x, uv.y) > 1.) return previous;
    return texture2D(cover, vec2(uv.x, 1. - uv.y)).rgb;
  }
  void main() {
    // Coordinates are in CSS pixels, from the top left, as in the player.
    vec2 center = viewport * .5;
    vec2 delta = vec2(positionUV.x, 1. - positionUV.y) * viewport - center;
    float falloff = max(0., 1. - length(delta) / 900.);
    vec2 point = center + rotate(-3.25 * falloff * falloff) * delta;
    // Extend the base artwork at the edges, including on portrait screens.
    vec2 baseUV = rotate(-angles.x) * (point - center) / (1.25 * viewport.x) + .5;
    vec3 color = texture2D(cover, vec2(baseUV.x, 1. - baseUV.y)).rgb;
    color = layer(color, point, viewport * .4, viewport.x * .8, angles.y);
    color = layer(color, point, orbitOne, viewport.x * .5, -angles.z);
    color = layer(color, point, orbitTwo, viewport.x * .25, -angles.w);
    gl_FragColor = vec4(color, 1.);
  }`

const blurShader = `
  varying vec2 positionUV;
  uniform sampler2D inputImage;
  uniform vec2 offset;
  uniform float saturation;
  void main() {
    vec3 sum = texture2D(inputImage, positionUV + offset).rgb
             + texture2D(inputImage, positionUV - offset).rgb
             + texture2D(inputImage, positionUV + vec2(offset.x, -offset.y)).rgb
             + texture2D(inputImage, positionUV + vec2(-offset.x, offset.y)).rgb;
    vec3 color = sum * .25;
    float gray = dot(color, vec3(.2126, .7152, .0722));
    gl_FragColor = vec4(mix(vec3(gray), color, saturation), 1.);
  }`

const blurRadii = [5, 10, 20, 10, 40, 20, 80, 40]
const frameInterval = 1000 / 15

export function ArtworkFlow({ src, speed = 1 }) {
  const ref = useRef(null)
  useEffect(() => {
    const canvas = ref.current
    let renderer
    try {
      renderer = new WebGLRenderer({ canvas, alpha: false, antialias: false, powerPreference: 'low-power' })
    } catch { return } // The static poster backdrop remains visible.
    const cover = new Texture()
    cover.minFilter = cover.magFilter = LinearFilter
    cover.generateMipmaps = false
    const viewport = new Vector2()
    const angles = new Vector4()
    const orbitOne = new Vector2(), orbitTwo = new Vector2()
    const artwork = new ShaderMaterial({ vertexShader, fragmentShader: artworkShader, uniforms: {
      cover: { value: cover }, viewport: { value: viewport }, angles: { value: angles },
      orbitOne: { value: orbitOne }, orbitTwo: { value: orbitTwo },
    } })
    const blur = new ShaderMaterial({ vertexShader, fragmentShader: blurShader, uniforms: {
      inputImage: { value: null }, offset: { value: new Vector2() }, saturation: { value: 1 },
    } })
    const targets = [0, 1].map(() => new WebGLRenderTarget(1, 1, { depthBuffer: false, stencilBuffer: false }))
    const scene = new Scene(), camera = new Camera()
    const quad = new Mesh(new PlaneGeometry(2, 2), artwork)
    quad.frustumCulled = false
    scene.add(quad)
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let timer, visible = false, loaded = false

    function draw() {
      clearTimeout(timer)
      if (!visible || !loaded || !viewport.x || !viewport.y || document.hidden || renderer.getContext().isContextLost()) {
        return
      }
      // Album and track backdrops sample the same motion phase during a dive.
      const seconds = motion.matches ? 0 : performance.now() * speed / 1000
      angles.set(.09, -.24, -.18, .12).multiplyScalar(seconds)
      orbitOne.set(Math.cos(angles.z * .75), Math.sin(angles.z * .75)).multiplyScalar(viewport.x / 4)
      orbitTwo.set(Math.cos(angles.w * .75), Math.sin(angles.w * .75)).multiplyScalar(viewport.x / 4)
      orbitOne.x += viewport.x / 2; orbitOne.y += viewport.y / 2
      orbitTwo.x += viewport.x * .55; orbitTwo.y += viewport.y / 2 + viewport.x * .05
      quad.material = artwork
      renderer.setRenderTarget(targets[0])
      renderer.render(scene, camera)
      quad.material = blur
      for (const [i, radius] of blurRadii.entries()) {
        const last = i === blurRadii.length - 1
        blur.uniforms.inputImage.value = targets[i % 2].texture
        blur.uniforms.offset.value.set(radius / viewport.x, radius / viewport.y)
        blur.uniforms.saturation.value = last ? 2.75 : 1
        renderer.setRenderTarget(last ? null : targets[(i + 1) % 2])
        renderer.render(scene, camera)
      }
      if (!canvas.hasAttribute('data-ready')) canvas.setAttribute('data-ready', '')
      if (!motion.matches) timer = setTimeout(draw, frameInterval)
    }

    const resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      viewport.set(width, height)
      if (width && height) {
        // Blurring removes high frequencies. Screen-resolution render targets
        // add considerable fill cost without adding visible detail.
        const scale = Math.min(1, 256 / Math.max(width, height))
        const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale))
        renderer.setSize(w, h, false)
        for (const target of targets) target.setSize(w, h)
      }
      draw()
    })
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; draw() })
    resize.observe(canvas)
    observer.observe(canvas)
    motion.addEventListener('change', draw)
    document.addEventListener('visibilitychange', draw)
    const lost = () => { clearTimeout(timer); canvas.removeAttribute('data-ready') }
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', draw)
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => {
      cover.image = image
      cover.needsUpdate = true
      loaded = true
      draw()
    }
    image.src = src
    return () => {
      clearTimeout(timer)
      image.onload = null
      observer.disconnect()
      resize.disconnect()
      motion.removeEventListener('change', draw)
      document.removeEventListener('visibilitychange', draw)
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', draw)
      canvas.removeAttribute('data-ready')
      quad.geometry.dispose(); artwork.dispose(); blur.dispose(); cover.dispose()
      for (const target of targets) target.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }, [src, speed])
  return <canvas ref={ref} className="artwork-flow" />
}
