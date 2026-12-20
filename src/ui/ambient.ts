import * as THREE from "three";

/**
 * The 3D budget, spent well away from the keyboard.
 *
 * Motes of dust turning in lamplight behind the page. It reads as a warm,
 * slightly dim room rather than as a website background, which is the whole
 * point — and because it sits *behind* the paper and never overlaps a control,
 * it can be dropped entirely on weak hardware with nothing lost but atmosphere.
 */

export interface AmbientHandle {
  dispose(): void;
  setIntensity(v: number): void;
  setColor(hex: number): void;
}

export function mountAmbient(canvas: HTMLCanvasElement): AmbientHandle | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: false,
      powerPreference: "low-power",
    });
  } catch {
    return null; // No WebGL. The page is complete without this.
  }

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight, false);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    55,
    window.innerWidth / window.innerHeight,
    0.1,
    100,
  );
  camera.position.z = 14;

  const COUNT = 340;
  const positions = new Float32Array(COUNT * 3);
  const drift = new Float32Array(COUNT * 3);
  const sizes = new Float32Array(COUNT);

  for (let i = 0; i < COUNT; i++) {
    positions[i * 3 + 0] = (Math.random() - 0.5) * 34;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 22;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 16;
    // Mostly upward, very slowly — warm air off a lamp.
    drift[i * 3 + 0] = (Math.random() - 0.5) * 0.012;
    drift[i * 3 + 1] = Math.random() * 0.016 + 0.004;
    drift[i * 3 + 2] = (Math.random() - 0.5) * 0.008;
    sizes[i] = Math.random() * 0.09 + 0.025;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("size", new THREE.BufferAttribute(sizes, 1));

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(0xd8b784) }, // lamplit brass
      uIntensity: { value: 0.55 },
    },
    vertexShader: /* glsl */ `
      attribute float size;
      varying float vFade;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        // Motes further from the camera dim, which fakes depth of field.
        vFade = smoothstep(-20.0, 2.0, mv.z);
        gl_PointSize = size * (320.0 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying float vFade;
      void main() {
        vec2 d = gl_PointCoord - vec2(0.5);
        float r = length(d);
        if (r > 0.5) discard;
        float alpha = pow(1.0 - r * 2.0, 2.2) * vFade * uIntensity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });

  const points = new THREE.Points(geometry, material);
  scene.add(points);

  let raf = 0;
  let running = true;

  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  };
  window.addEventListener("resize", onResize);

  const animate = () => {
    if (!running) return;
    raf = requestAnimationFrame(animate);

    const pos = geometry.attributes.position.array as Float32Array;
    for (let i = 0; i < COUNT; i++) {
      pos[i * 3 + 0] += drift[i * 3 + 0];
      pos[i * 3 + 1] += drift[i * 3 + 1];
      pos[i * 3 + 2] += drift[i * 3 + 2];
      // Recycle motes that drift off the top back to the bottom.
      if (pos[i * 3 + 1] > 11) {
        pos[i * 3 + 1] = -11;
        pos[i * 3 + 0] = (Math.random() - 0.5) * 34;
      }
    }
    geometry.attributes.position.needsUpdate = true;
    renderer.render(scene, camera);
  };

  if (reduced) {
    renderer.render(scene, camera); // one static frame, no motion
  } else {
    animate();
  }

  return {
    setIntensity(v: number) {
      material.uniforms.uIntensity.value = v;
    },
    setColor(hex: number) {
      (material.uniforms.uColor.value as THREE.Color).set(hex);
    },
    dispose() {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}
