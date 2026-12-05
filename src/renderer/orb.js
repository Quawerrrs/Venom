import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const orb = document.getElementById("assistant-orb-center");
const canvas = document.getElementById("assistant-orb-canvas");

if (orb && canvas) {
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  try {
    mountReactor(orb, canvas, motion);
  } catch (error) {
    console.warn("WebGL indisponible pour l’orb Venom.", error);
  }
}

function mountReactor(orb, canvas, motion) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 30);
  camera.position.z = 5.9;
  const reactor = new THREE.Group();
  scene.add(reactor);

  const palette = {
    ember: 0x791328,
    red: 0xff244d,
    hot: 0xff7690,
    bright: 0xffc0c8
  };

  function light(color, opacity) {
    return new THREE.MeshBasicMaterial({
      color, opacity, transparent: true, depthWrite: false,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending
    });
  }

  function ring(radius, width, material, start = 0, sweep = Math.PI * 2) {
    return new THREE.Mesh(
      new THREE.RingGeometry(radius - width / 2, radius + width / 2, 96, 1, start, sweep),
      material
    );
  }

  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(4.5, 4.5),
    new THREE.ShaderMaterial({
      uniforms: { energy: { value: 0.55 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        varying vec2 uvPosition;
        void main() {
          uvPosition = uv - .5;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader: `
        varying vec2 uvPosition;
        uniform float energy;
        void main() {
          float d = length(uvPosition);
          float inner = exp(-d * d * 87.);
          float outer = exp(-d * d * 19.) * (1. - smoothstep(.34, .5, d));
          vec3 color = mix(vec3(.9, .009, .055), vec3(1., .16, .28), inner);
          gl_FragColor = vec4(color, (.23 * outer + .4 * inner) * energy);
        }
      `
    })
  );
  glow.position.z = -1;
  scene.add(glow);

  const nucleus = new THREE.Group();
  const shellMaterial = new THREE.ShaderMaterial({
    uniforms: { phase: { value: 0 }, charge: { value: 0.6 } },
    vertexShader: `
      varying vec3 localPosition;
      varying vec3 viewNormal;
      varying vec3 eye;
      void main() {
        localPosition = position;
        viewNormal = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        eye = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec3 localPosition;
      varying vec3 viewNormal;
      varying vec3 eye;
      uniform float phase;
      uniform float charge;
      void main() {
        float rim = pow(1. - max(0., dot(normalize(viewNormal), normalize(eye))), 2.4);
        vec3 p = localPosition;
        float seam = abs(sin(16. * p.y + 3. * sin(7. * p.x + 5. * p.z - phase * 1.6)));
        float filament = pow(1. - seam, 14.);
        float sweep = .33 + .67 * pow(.5 + .5 * sin(p.x * 9. - p.z * 6. + phase * 2.3), 3.);
        vec3 obsidian = vec3(.022, .004, .011);
        vec3 red = vec3(1., .023, .10);
        float latitude = asin(clamp(normalize(p).y, -1., 1.));
        float contour = pow(.5 + .5 * cos(latitude * 38.), 24.);
        float scanDistance = p.y - .38 * sin(phase * 1.4);
        float scan = exp(-85. * scanDistance * scanDistance);
        vec3 color = obsidian + red * (rim * .82 + filament * sweep * charge + contour * .13);
        color += vec3(1., .42, .53) * scan * (.08 + rim * .28) * charge;
        gl_FragColor = vec4(color, 1.);
      }
    `
  });
  const surface = new THREE.Mesh(new THREE.IcosahedronGeometry(0.47, 5), shellMaterial);
  const cage = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.61, 2),
    new THREE.MeshBasicMaterial({
      color: palette.red, wireframe: true, transparent: true,
      opacity: 0.34, depthWrite: false, blending: THREE.AdditiveBlending
    })
  );
  nucleus.add(surface, cage, ring(0.55, 0.012, light(palette.bright, 0.55)));
  reactor.add(nucleus);

  const trajectory = new THREE.Group();
  const rotors = [
    { radius: 0.82, pitch: 0.86, yaw: -0.43, speed: 0.74, count: 8, color: palette.red },
    { radius: 1.08, pitch: -0.62, yaw: 0.53, speed: -0.55, count: 6, color: palette.ember },
    { radius: 1.27, pitch: 0.5, yaw: 0.18, speed: 0.38, count: 5, color: palette.red },
    { radius: 1.46, pitch: -0.28, yaw: -0.31, speed: -0.22, count: 4, color: palette.red }
  ].map(({ radius, pitch, yaw, speed, count, color }, index) => {
    const axis = new THREE.Group();
    axis.rotation.set(pitch, yaw, 0);
    const rotor = new THREE.Group();
    const arc = light(color, 0.7);
    const trace = light(color, 0.26);
    rotor.add(ring(radius, 0.009, trace));
    const segment = Math.PI * 2 / count;
    for (let i = 0; i < count; i++) {
      const start = i * segment;
      rotor.add(ring(radius, 0.026 + index * 0.006, arc, start, segment * 0.47));
      rotor.add(ring(radius - 0.065, 0.01, trace, start + segment * 0.5, segment * 0.38));
    }
    const marker = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 8), light(palette.bright, 1));
    marker.position.set(radius, 0, 0);
    rotor.add(marker);
    axis.add(rotor);
    trajectory.add(axis);
    return { rotor, arc, speed };
  });
  reactor.add(trajectory);

  const reticle = new THREE.Group();
  const gridLight = light(palette.ember, 0.34);
  const marked = light(palette.red, 0.72);
  const tickGeometries = [];
  const majorGeometries = [];
  for (let i = 0; i < 80; i++) {
    const angle = i * Math.PI / 40;
    const major = i % 10 === 0;
    const radius = major ? 1.69 : 1.665;
    const width = major ? 0.13 : 0.05;
    const tick = new THREE.RingGeometry(radius - width / 2, radius + width / 2, 1, 1, angle, 0.009);
    (major ? majorGeometries : tickGeometries).push(tick);
  }
  reticle.add(
    new THREE.Mesh(mergeGeometries(tickGeometries), gridLight),
    new THREE.Mesh(mergeGeometries(majorGeometries), marked),
    ring(1.63, 0.007, gridLight),
    ring(1.79, 0.007, gridLight)
  );
  for (const geometry of [...tickGeometries, ...majorGeometries]) geometry.dispose();
  const highlight = light(palette.hot, 0.78);
  for (let i = 0; i < 4; i++) {
    reticle.add(ring(1.82, 0.016, highlight, i * Math.PI / 2 + 0.32, 0.11));
  }
  const instrument = new THREE.Group();
  const brackets = light(palette.hot, 0.65);
  const readout = light(palette.red, 0.48);
  for (let i = 0; i < 4; i++) {
    const angle = Math.PI / 4 + i * Math.PI / 2;
    instrument.add(
      ring(1.91, 0.028, brackets, angle - 0.19, 0.38),
      ring(1.85, 0.008, brackets, angle - 0.23, 0.46)
    );
    for (let mark = 0; mark < 5; mark++) {
      instrument.add(ring(1.98, 0.035, readout, angle - 0.12 + mark * 0.055, 0.014));
    }
  }
  instrument.position.z = -0.32;
  scene.add(instrument);
  reticle.position.z = -0.3;
  scene.add(reticle);

  const wave = ring(1.19, 0.014, light(palette.red, 0.22));
  wave.rotation.x = 0.58;
  reactor.add(wave);

  const positions = [];
  for (let i = 0; i < 96; i++) {
    const angle = i * 2.399963;
    const radius = 0.72 + ((i * 73) % 161) / 161 * 1.37;
    positions.push(Math.cos(angle) * radius, Math.sin(angle) * radius, Math.sin(i * 5.7) * 0.55);
  }
  const particles = new THREE.BufferGeometry();
  particles.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const dust = new THREE.Points(particles, new THREE.PointsMaterial({
    color: palette.red, size: 0.019, transparent: true, opacity: 0.42,
    depthWrite: false, blending: THREE.AdditiveBlending
  }));
  reactor.add(dust);

  // The paths sit on different tilted shells so the current has visible depth.
  const traces = [];
  for (let strand = 0; strand < 32; strand++) {
    const tilt = new THREE.Euler(strand * 2.4, strand * 1.17, strand * 0.63);
    const radius = 0.64 + (strand % 11) * 0.112;
    for (let step = 0; step < 100; step++) {
      if ((step * 13 + strand * 7) % 29 < 5) continue;
      const angle = step * Math.PI * 2 / 100;
      const jagged = Math.sin(angle * (7 + strand % 8) + strand) * 0.073;
      const point = new THREE.Vector3(
        Math.cos(angle) * (radius + jagged),
        Math.sin(angle) * (radius + jagged),
        0.09 * Math.sin(angle * 5 + strand)
      ).applyEuler(tilt);
      traces.push({
        point,
        phase: angle * 2 + strand * 1.7,
        speed: 0.7 + (strand % 5) * 0.35
      });
    }
  }
  const currentGeometry = new THREE.BufferGeometry().setFromPoints(traces.map(({ point }) => point));
  currentGeometry.setAttribute("aPhase", new THREE.Float32BufferAttribute(traces.map(({ phase }) => phase), 1));
  currentGeometry.setAttribute("aSpeed", new THREE.Float32BufferAttribute(traces.map(({ speed }) => speed), 1));
  const current = new THREE.Points(currentGeometry, new THREE.ShaderMaterial({
    uniforms: { clock: { value: 0 }, charge: { value: 0.5 }, pixelRatio: { value: 1 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aPhase;
      attribute float aSpeed;
      uniform float clock;
      uniform float charge;
      uniform float pixelRatio;
      varying float intensity;
      void main() {
        float flow = .5 + .5 * sin(aPhase - clock * aSpeed * 4.);
        intensity = .09 + pow(flow, 9.) * (.55 + charge * .37);
        vec3 p = position * (1. + .04 * sin(clock * 2. + aPhase));
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (1. + 2.8 * intensity) * pixelRatio * 5. / -mv.z;
      }
    `,
    fragmentShader: `
      varying float intensity;
      void main() {
        float glow = 1. - smoothstep(.08, .5, length(gl_PointCoord - .5));
        vec3 color = mix(vec3(1., .07, .19), vec3(1., .66, .76), intensity);
        gl_FragColor = vec4(color, glow * intensity);
      }
    `
  }));
  reactor.add(current);

  const modes = { ready: 0.48, typing: 0.58, listening: 0.72, thinking: 1 };
  let energy = modes.ready;
  let opening = 0;
  let time = 0;
  let lastFrame;
  let frame = 0;
  let contextLost = false;

  function canRender() {
    return !contextLost && !document.hidden && canvas.clientWidth > 0 && canvas.clientHeight > 0;
  }

  function scheduleFrame() {
    if (!frame && canRender()) frame = requestAnimationFrame(render);
  }

  function render(now) {
    frame = 0;
    if (!canRender()) {
      lastFrame = undefined;
      return;
    }
    const dt = lastFrame === undefined ? 0 : Math.min((now - lastFrame) / 1000, 0.1);
    lastFrame = now;
    const state = orb.dataset.state;
    const target = modes[state] ?? modes.ready;
    opening = THREE.MathUtils.damp(opening, state === "thinking" ? 1 : 0, 5, dt);
    energy = THREE.MathUtils.damp(energy, target, 4, dt);
    const bureau = document.documentElement.dataset.mode === "bureau";
    const pace = (motion.matches ? 0.22 : 1) * (bureau ? 0.55 : 1);
    time += dt * pace * (0.65 + 2.4 * energy ** 3);
    const pulse = (0.5 + 0.5 * Math.sin(time * 4)) * 0.16 * pace;
    glow.material.uniforms.energy.value = (0.64 + energy * 0.82 + pulse) * (bureau ? 0.70 : 1);
    cage.material.opacity = 0.17 + energy * 0.3;
    shellMaterial.uniforms.phase.value = time;
    shellMaterial.uniforms.charge.value = energy + pulse;
    surface.scale.setScalar(0.91 + energy * 0.1 + pulse * 0.35);
    nucleus.rotation.set(time * 0.32, time * 0.57, time * 0.2);
    trajectory.rotation.y = Math.sin(time * 0.45) * 0.28;
    trajectory.rotation.x = Math.sin(time * 0.33) * (0.16 + opening * 0.24 * pace);
    trajectory.scale.setScalar(1 + opening * 0.17 * pace);
    reticle.rotation.z = -time * 0.19;
    instrument.rotation.z = time * 0.075;
    instrument.scale.setScalar(1 + opening * 0.035 * pace);
    brackets.opacity = 0.46 + energy * 0.28;
    dust.rotation.z = time * 0.16;
    dust.material.opacity = 0.21 + energy * 0.52;
    current.rotation.set(time * 0.14, -time * 0.23, time * 0.09);
    current.material.uniforms.clock.value = time;
    current.material.uniforms.charge.value = energy;
    const wavePhase = (time * 0.63) % 1;
    wave.scale.setScalar(0.55 + wavePhase * 0.84);
    wave.material.opacity = (opening * 0.65) * (1 - wavePhase) * pace;
    for (const { rotor, arc, speed } of rotors) {
      rotor.rotation.z = time * speed;
      arc.opacity = Math.min(1, 0.46 + energy * 0.37 + pulse);
    }
    try {
      renderer.render(scene, camera);
      if (!contextLost) orb.classList.add("webgl-ready");
    } catch (error) {
      contextLost = true;
      orb.classList.remove("webgl-ready");
      console.warn("L’orb Venom utilise son animation CSS.", error);
    }
    scheduleFrame();
  }

  function resize() {
    if (!canRender()) return;
    const { width, height } = canvas.getBoundingClientRect();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    current.material.uniforms.pixelRatio.value = renderer.getPixelRatio();
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.zoom = Math.min(1, camera.aspect);
    camera.updateProjectionMatrix();
    scheduleFrame();
  }
  new ResizeObserver(resize).observe(orb);
  document.addEventListener("visibilitychange", resize);
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    contextLost = true;
    orb.classList.remove("webgl-ready");
  });
  canvas.addEventListener("webglcontextrestored", () => {
    contextLost = false;
    resize();
  });
  resize();
}
