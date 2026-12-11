import {
  CanvasTexture, Color, DataTexture, EquirectangularReflectionMapping, FloatType, Group,
  LinearFilter, Mesh, MeshPhysicalMaterial, PerspectiveCamera, PMREMGenerator,
  RGBAFormat, Scene, SphereGeometry, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three'

export const globeDistance = 4.65

// A single neutral studio panorama lights the pearls and reflects in the glass.
// The softboxes have feathered edges; the darker floor gives the white rim shape.
function studioEnvironment(renderer) {
  const width = 512, height = width / 2
  const pixels = new Float32Array(width * height * 4)
  const panels = [
    { direction: new Vector3(-0.55, 0.8, 0.55), width: 0.40, height: 0.16, power: 2.7 },
    { direction: new Vector3(0.96, 0.18, 0.35), width: 0.13, height: 0.54, power: 1.3 },
  ]
  for (const panel of panels) {
    panel.direction.normalize()
    panel.right = new Vector3(panel.direction.z, 0, -panel.direction.x).normalize()
    panel.up = new Vector3().crossVectors(panel.direction, panel.right)
  }
  const ray = new Vector3()
  for (let row = 0; row < height; row++) {
    const latitude = ((row + 0.5) / height - 0.5) * Math.PI
    for (let col = 0; col < width; col++) {
      const longitude = ((col + 0.5) / width - 0.5) * 2 * Math.PI
      ray.set(Math.cos(latitude) * Math.cos(longitude), Math.sin(latitude), Math.cos(latitude) * Math.sin(longitude))
      let light = 0.44 + 0.48 * (ray.y + 1) / 2
      // A low reflector lifts the underside. A strip behind the set defines
      // the silhouette in the glass without darkening the whole room.
      light += 0.38 * Math.max(0, -ray.y) ** 5
      light -= 0.28 * Math.max(0, -ray.z) ** 2
      // The lower studio flag and its white lip give the shell a horizon.
      light *= 1 - 0.77 * Math.exp(-(((ray.y + 0.22) / 0.15) ** 4))
      light += 0.62 * Math.exp(-(((ray.y + 0.035) / 0.06) ** 2))
      light -= 0.31 * Math.exp(-(((ray.y + 0.32) / 0.18) ** 2)) * Math.max(0, ray.x)
      for (const panel of panels) {
        const forward = ray.dot(panel.direction)
        if (forward <= 0) continue
        const u = ray.dot(panel.right) / (forward * panel.width)
        const v = ray.dot(panel.up) / (forward * panel.height)
        light += panel.power * Math.exp(-(u ** 4 + v ** 4))
      }
      const i = 4 * (row * width + col)
      pixels[i] = pixels[i + 1] = pixels[i + 2] = Math.max(0.025, light)
      pixels[i + 3] = 1
    }
  }
  const panorama = new DataTexture(pixels, width, height, RGBAFormat, FloatType)
  panorama.mapping = EquirectangularReflectionMapping
  panorama.minFilter = panorama.magFilter = LinearFilter
  panorama.needsUpdate = true
  const generator = new PMREMGenerator(renderer)
  const environment = generator.fromEquirectangular(panorama)
  generator.dispose()
  panorama.dispose()
  return environment
}

// Map a high-resolution patch onto the front of the sphere. Its white border
// extends across the rest of the material through clamp-to-edge sampling.
function sphereLettering(renderer, label, subtitle, size = .34, weight = 500) {
  const canvas = document.createElement('canvas')
  const uvScale = 3
  canvas.width = subtitle == null ? 768 : 1536
  canvas.height = canvas.width / 2
  const ink = canvas.getContext('2d')
  ink.fillStyle = 'white'
  ink.fillRect(0, 0, canvas.width, canvas.height)
  const face = getComputedStyle(document.documentElement).fontFamily
  const pixelsPerRadian = canvas.width * uvScale / (2 * Math.PI)
  let em = pixelsPerRadian * size
  ink.textAlign = 'center'
  ink.textBaseline = 'middle'
  ink.font = `${weight} ${em}px ${face}`
  ink.fillStyle = '#424242'
  if (subtitle != null) {
    const lineWidth = canvas.width * .80
    ink.font = `400 ${em * .80}px ${face}`
    const lines = ['']
    for (const word of subtitle.split(/\s+/)) {
      const index = lines.length - 1
      const line = lines[index] ? lines[index] + ' ' + word : word
      if (!index && lines[index] && ink.measureText(line).width > lineWidth) lines.push(word)
      else lines[index] = line
    }
    // Keep a white margin around the inscription. The texture's edge pixels
    // extend around the back of the sphere.
    em = Math.min(em, canvas.height * .86 / (1 + lines.length * .84))
    const labelY = canvas.height / 2 - em * (.40 + (lines.length - 1) * .42)
    ink.font = `${weight} ${em}px ${face}`
    ink.fillText(label, canvas.width / 2, labelY, lineWidth)
    ink.font = `400 ${em * .80}px ${face}`
    ink.fillStyle = '#585858'
    lines.forEach((line, i) => {
      let text = line
      if (ink.measureText(text).width > lineWidth) {
        while (text.length && ink.measureText(text + '…').width > lineWidth) text = text.slice(0, -1)
        text = text.trimEnd() + '…'
      }
      ink.fillText(text, canvas.width / 2, labelY + em * (1 + i * .84), lineWidth)
    })
  } else {
    const width = canvas.width * .80
    const lines = ['']
    for (const word of label.split(/\s+/)) {
      const i = lines.length - 1
      const line = lines[i] ? lines[i] + ' ' + word : word
      if (lines[i] && ink.measureText(line).width > width) lines.push(word)
      else lines[i] = line
    }
    const longest = Math.max(1, ...lines.map(line => ink.measureText(line).width))
    em *= Math.min(1, width / longest, canvas.height * .80 / (lines.length * em))
    ink.font = `${weight} ${em}px ${face}`
    lines.forEach((line, i) => ink.fillText(line, canvas.width / 2, canvas.height / 2 + (i - (lines.length - 1) / 2) * em))
  }
  const texture = new CanvasTexture(canvas)
  texture.repeat.set(uvScale, uvScale)
  texture.offset.set(0.5 - 0.25 * uvScale, 0.5 - 0.5 * uvScale)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
  return texture
}

// Estimate how much diffuse studio light adjacent spherical surfaces block.
// Work in view space, the same space as Three's lighting inputs.
function pearlMaterial(neighbors, inscription, radius, overArtwork) {
  const material = new MeshPhysicalMaterial({
    map: inscription, bumpMap: inscription, bumpScale: -0.0035 * radius,
    color: 0xffffff, roughness: 0.20, clearcoat: 0.44, clearcoatRoughness: 0.12,
    transmission: overArtwork ? 0 : 0.76, thickness: 0.7, ior: 1.36, transparent: true,
  })
  const inscriptionFade = { value: 0 }
  material.userData.inscriptionFade = inscriptionFade
  material.onBeforeCompile = shader => {
    shader.uniforms.inscriptionFade = inscriptionFade
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float inscriptionFade;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 ink = sRGBTransferOETF(vec4(diffuseColor.rgb, 1.0)).rgb;
        diffuseColor.rgb = sRGBTransferEOTF(vec4(mix(ink, vec3(1.0), inscriptionFade), 1.0)).rgb;`)
      .replace('#include <transmission_fragment>', `
        vec3 printedSurface = totalDiffuse;
        #include <transmission_fragment>
        float clearSurface = smoothstep(0.10, 0.93, diffuseColor.r);
        totalDiffuse = mix(printedSurface, totalDiffuse, clearSurface);
        // Leave some of the deeper glass visible where two categories overlap.
        float facingView = max(dot(normal, normalize(vViewPosition)), 0.0);
        diffuseColor.a = ${overArtwork
          ? 'mix(1.0, 0.30 + 0.45 * pow(1.0 - facingView, 2.0), clearSurface)'
          : '1.0 - 0.29 * clearSurface * facingView'};`)
    if (overArtwork && inscription) {
      // Ink is printed on the surface. Keep studio reflections out of the lettering.
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        outgoingLight = mix(vec3(0.028), outgoingLight, clearSurface);
        #include <opaque_fragment>`)
    }
    // Subpixel surface grain breaks up perfectly smooth digital gradients.
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
      roughnessFactor += grain * 0.035;
      diffuseColor.rgb *= 1.0 + grain * 0.009;`)
    if (!neighbors.length) return
    shader.uniforms.neighbors = { value: neighbors }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec4 neighbors[${neighbors.length}];`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        for (int i = 0; i < ${neighbors.length}; ++i) {
          vec3 delta = neighbors[i].xyz + vViewPosition;
          float distanceSq = max(dot(delta, delta), 0.000001);
          float facing = max(0.0, dot(normal, delta * inversesqrt(distanceSq)));
          float coverage = min(1.0, neighbors[i].w * neighbors[i].w / distanceSq);
          reflectedLight.indirectDiffuse *= 1.0 - 0.36 * facing * coverage;
        }`)
  }
  material.customProgramCacheKey = () => 'pearl-contact-' + neighbors.length + '-' + overArtwork
  return material
}

function shellMaterial(overArtwork = false) {
  const glass = new MeshPhysicalMaterial({
    color: 0xffffff, transmission: overArtwork ? 0 : 1, thickness: 0.032, ior: 1.48,
    roughness: 0.012, transparent: true, depthWrite: false,
  })
  // A white sweep and a gray floor meet on the studio horizon. Trace the
  // entrance and exit of the spherical lens to bend that horizon at the rim.
  glass.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 eye = normalize(vViewPosition);
      vec3 entering = refract(-eye, normal, 1.0 / material.ior);
      vec3 backNormal = normalize(normal - 2.0 * dot(normal, entering) * entering);
      vec3 leaving = refract(entering, -backNormal, material.ior);
      vec3 studioRay = inverseTransformDirection(leaving, viewMatrix);
      float elevation = studioRay.y - 0.07 * studioRay.x;
      float floorBand = smoothstep(0.10, 0.22, elevation);
      float rim = pow(1.0 - max(dot(eye, normal), 0.0), 3.0);
      float studioFill = mix(0.97, 0.79, floorBand);
      float lip = exp(-pow(abs(elevation - 0.115) / 0.072, 2.0));
      outgoingLight = outgoingLight * studioFill + vec3(lip * 0.035);
      // A broad reflection rolls around the shoulder; the outer lip catches white.
      outgoingLight *= 1.0 - 0.25 * pow(max(0.0, 1.0 - dot(eye, normal)), 1.8);
      outgoingLight = mix(outgoingLight, vec3(0.99), 0.94 * rim);
      diffuseColor.a = ${overArtwork ? '0.09 + 0.62 * rim' : '0.30 + 0.68 * rim'};
      #include <opaque_fragment>`)
  }
  return glass
}


let sharedStudio

function createStudio(canvas) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  const gl = renderer.getContext()
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const device = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
  const software = /swiftshader|llvmpipe|software rasterizer|microsoft basic render/i.test(device)
  return { renderer, software, environment: studioEnvironment(renderer), geometry: new SphereGeometry(1, 64, 40), glass: shellMaterial() }
}

// Home presents its continuously moving scene directly to the compositor.
// Small, mostly still faces share a renderer and retain their last frame.
export function createBubbleScene(canvas, framingRadius = 1, direct = false, showShell = true) {
  let studio
  try {
    studio = direct ? createStudio(canvas) : (sharedStudio ??= createStudio())
  } catch { return null }
  const ctx = direct ? null : canvas.getContext('2d')
  const { renderer, geometry, glass, environment } = studio
  const scene = new Scene()
  // The moving poster is composited by the browser behind this canvas.
  const overArtwork = Boolean(canvas.closest('.detail-scene:has(.movie-backdrop)'))
  scene.background = overArtwork ? null : new Color(0xf9f9f9)
  scene.environment = environment.texture
  const camera = new PerspectiveCamera(2 * Math.asin(framingRadius / globeDistance) * 180 / Math.PI, 1, .1, 20)
  camera.position.z = globeDistance
  const group = new Group()
  const shell = new Mesh(geometry, overArtwork ? shellMaterial(true) : glass)
  shell.renderOrder = 1
  if (showShell) group.add(shell)
  scene.add(group)
  const pearls = []
  return {
    scene, camera, group, software: studio.software,
    addPearl(radius, label, subtitle, occluders = [], labelSize, labelWeight) {
      const ink = label ? sphereLettering(renderer, label, subtitle, labelSize, labelWeight) : null
      const mesh = new Mesh(geometry, pearlMaterial(occluders, ink, radius, overArtwork))
      mesh.scale.setScalar(radius)
      group.add(mesh)
      pearls.push({ mesh, ink })
      return mesh
    },
    draw(width, height = width) {
      if (!width || !height) return
      if (ctx && (canvas.width !== width || canvas.height !== height)) {
        canvas.width = width
        canvas.height = height
      }
      if (renderer.domElement.width !== width || renderer.domElement.height !== height) renderer.setSize(width, height, false)
      renderer.render(scene, camera)
      if (ctx) {
        ctx.clearRect(0, 0, width, height)
        ctx.drawImage(renderer.domElement, 0, 0)
      }
    },
    dispose() {
      for (const { mesh, ink } of pearls) {
        mesh.material.dispose()
        ink?.dispose()
      }
      if (overArtwork) shell.material.dispose()
      if (direct) {
        geometry.dispose()
        glass.dispose()
        environment.dispose()
        renderer.dispose()
      }
    },
  }
}
