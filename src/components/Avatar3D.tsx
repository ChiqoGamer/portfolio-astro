import { useEffect, useRef, useState } from 'react';

/**
 * Avatar 3D de Joel.
 *
 * Carga `/avatar-3d.glb` (modelo de Meshy con esqueleto y animaciones) y lo renderiza
 * con fondo transparente. Usa "Idle" en reposo y "Walking" al pasar el mouse.
 *
 * Si el .glb no existe o falla WebGL, muestra la imagen de siempre, así que el sitio
 * nunca queda roto mientras el modelo no esté subido.
 */

const MODEL_URL = '/avatar-3d.glb';
const FALLBACK_IMG = '/avatar.webp';

async function exists(url: string) {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    const type = res.headers.get('content-type') ?? '';
    return res.ok && !type.includes('text/html');
  } catch {
    return false;
  }
}

export default function Avatar3D({ width, height }: { width: number; height: number }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<'loading' | '3d' | 'fallback'>('loading');

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};

    (async () => {
      if (!(await exists(MODEL_URL))) {
        if (!disposed) setMode('fallback');
        return;
      }

      const THREE = await import('three');
      const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
      const mount = mountRef.current;
      if (disposed || !mount) return;

      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      } catch {
        setMode('fallback');
        return;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(width, height);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      mount.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xffffff, 0x2a1a14, 2.4));
      const key = new THREE.DirectionalLight(0xffffff, 3);
      key.position.set(2, 4, 3);
      scene.add(key);
      // Luz de contorno con el rojo del sitio
      const rim = new THREE.DirectionalLight(0xd24a35, 1.4);
      rim.position.set(-3, 2, -2);
      scene.add(rim);

      const camera = new THREE.PerspectiveCamera(30, width / height, 0.1, 100);

      const loader = new GLTFLoader();
      let gltf;
      try {
        gltf = await loader.loadAsync(MODEL_URL);
      } catch {
        renderer.dispose();
        renderer.domElement.remove();
        if (!disposed) setMode('fallback');
        return;
      }
      if (disposed) {
        renderer.dispose();
        return;
      }

      const model = gltf.scene;
      scene.add(model);

      // Encuadre: cuerpo entero, pies abajo del todo (como el PNG)
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      model.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));
      const fitH = size.y * 1.08;
      const dist = fitH / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      camera.position.set(0, fitH / 2, dist);
      camera.lookAt(0, fitH / 2, 0);

      // Animaciones: el GLB de Meshy trae "Idle", "Walking" y "Running".
      const mixer = new THREE.AnimationMixer(model);
      const clips = gltf.animations;
      const byName = (re: RegExp) => clips.find((c) => re.test(c.name));
      const idleClip = byName(/idle|inactiv/i) ?? clips[0];
      const idle = idleClip ? mixer.clipAction(idleClip) : null;
      idle?.play();

      const hoverClip = byName(/wave|salud|walk|camin/i);
      const hover = hoverClip && hoverClip !== idleClip ? mixer.clipAction(hoverClip) : null;

      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      // Gira suavemente hacia el cursor
      let targetYaw = 0;
      const onPointerMove = (e: PointerEvent) => {
        const r = mount.getBoundingClientRect();
        const dx = (e.clientX - (r.left + r.width / 2)) / window.innerWidth;
        targetYaw = THREE.MathUtils.clamp(dx * 1.6, -0.5, 0.5);
      };
      const fade = (from: typeof idle, to: typeof idle) => {
        if (!from || !to || from === to) return;
        to.reset().setEffectiveWeight(1).fadeIn(0.35).play();
        from.fadeOut(0.35);
      };
      const onEnter = () => fade(idle, hover);
      const onLeave = () => fade(hover, idle);
      if (!reduceMotion) window.addEventListener('pointermove', onPointerMove);
      mount.addEventListener('pointerenter', onEnter);
      mount.addEventListener('pointerleave', onLeave);

      const clock = new THREE.Clock();
      let raf = 0;
      const tick = () => {
        raf = requestAnimationFrame(tick);
        if (document.hidden) return;
        const dt = clock.getDelta();
        if (!reduceMotion) mixer.update(dt);
        model.rotation.y += (targetYaw - model.rotation.y) * Math.min(1, dt * 4);
        renderer.render(scene, camera);
      };
      tick();
      setMode('3d');

      cleanup = () => {
        cancelAnimationFrame(raf);
        window.removeEventListener('pointermove', onPointerMove);
        mount.removeEventListener('pointerenter', onEnter);
        mount.removeEventListener('pointerleave', onLeave);
        mixer.stopAllAction();
        scene.traverse((o: any) => {
          o.geometry?.dispose?.();
          const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
          mats.forEach((m: any) => {
            Object.values(m).forEach((v: any) => v?.isTexture && v.dispose());
            m.dispose();
          });
        });
        renderer.dispose();
        renderer.domElement.remove();
      };
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, [width, height]);

  return (
    <div style={{ position: 'relative', width, height }}>
      <div ref={mountRef} style={{ position: 'absolute', inset: 0, zIndex: 1 }} />
      {mode !== '3d' && (
        <img
          src={FALLBACK_IMG}
          alt="Joel avatar"
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            objectPosition: 'center bottom',
            position: 'relative',
            zIndex: 1,
          }}
        />
      )}
    </div>
  );
}
