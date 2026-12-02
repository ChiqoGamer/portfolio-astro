import { useEffect, useRef, useState } from 'react';

/**
 * Modelo 3D animado (avatar de Joel, Plumita...).
 *
 * Carga un .glb de Meshy con esqueleto y animaciones y lo renderiza con fondo
 * transparente: una animación en reposo y otra al pasar el mouse.
 *
 * Si el .glb no existe o falla WebGL, muestra `fallback` (o nada), así que el sitio
 * nunca queda roto mientras el modelo no esté subido.
 */

type Props = {
  width: number;
  height: number;
  src?: string;
  fallback?: string | null;
  alt?: string;
  idle?: RegExp;
  hover?: RegExp;
  /** Margen del encuadre sobre la altura del modelo (más alto = más aire arriba). */
  fit?: number;
  /** Huesos (`bones`) que en reposo se animan con otro clip (`clip`). */
  layer?: { clip: RegExp; bones: RegExp };
  /** Si se pasa, el padre controla cuándo usar la animación de hover. */
  active?: boolean;
  /** Giro fijo del modelo en radianes (negativo = mira hacia la izquierda). */
  yaw?: number;
};

async function exists(url: string) {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    const type = res.headers.get('content-type') ?? '';
    return res.ok && !type.includes('text/html');
  } catch {
    return false;
  }
}

export default function Avatar3D({
  width,
  height,
  src = '/avatar-3d.glb',
  fallback = '/avatar.webp',
  alt = 'Joel avatar',
  idle: idleRe = /idle|inactiv/i,
  hover: hoverRe = /wave|salud|walk|camin/i,
  fit = 1.08,
  layer,
  active,
  yaw = -0.5,
}: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<'loading' | '3d' | 'fallback'>('loading');
  const activeRef = useRef(active);
  const setActiveRef = useRef<((on: boolean) => void) | null>(null);

  useEffect(() => {
    activeRef.current = active;
    if (active !== undefined) setActiveRef.current?.(active);
  }, [active]);

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};

    (async () => {
      if (!(await exists(src))) {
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
        gltf = await loader.loadAsync(src);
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
      const fitH = Math.max(size.y, size.x / camera.aspect) * fit;
      const dist = fitH / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      camera.position.set(0, fitH / 2, dist);
      camera.lookAt(0, fitH / 2, 0);

      // Animaciones: se eligen por nombre (Meshy usa "Idle", "Walking", "dog_walk"...).
      const mixer = new THREE.AnimationMixer(model);
      const clips = gltf.animations;
      const byName = (re: RegExp) => clips.find((c) => re.test(c.name));
      const idleClip = byName(idleRe) ?? clips[0];
      const layerClip = layer ? byName(layer.clip) : undefined;
      // En reposo se pueden mezclar dos clips: el cuerpo de uno y ciertos huesos de otro
      // (p. ej. Plumita sentada + la cola del clip de mover la cola).
      const ownsBone = (t: { name: string }) => !!layer && layer.bones.test(t.name.split('.')[0]);
      const idle: InstanceType<typeof THREE.AnimationAction>[] = [];
      if (idleClip) {
        const body = layerClip
          ? new THREE.AnimationClip(`${idleClip.name}-body`, idleClip.duration, idleClip.tracks.filter((t) => !ownsBone(t)))
          : idleClip;
        idle.push(mixer.clipAction(body));
      }
      if (layerClip) {
        idle.push(mixer.clipAction(new THREE.AnimationClip(`${layerClip.name}-layer`, layerClip.duration, layerClip.tracks.filter(ownsBone))));
      }
      idle.forEach((a) => a.play());

      const hoverClip = byName(hoverRe);
      const hover = hoverClip && hoverClip !== idleClip ? [mixer.clipAction(hoverClip)] : [];

      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      // Giro fijo, mirando un poco hacia la izquierda (hacia el contenido de la página)
      model.rotation.y = yaw;
      let isActive = false;
      const setActive = (on: boolean) => {
        if (on === isActive || !hover.length) return;
        isActive = on;
        const [from, to] = on ? [idle, hover] : [hover, idle];
        to.forEach((a) => a.reset().setEffectiveWeight(1).fadeIn(0.35).play());
        from.forEach((a) => a.fadeOut(0.35));
      };
      setActiveRef.current = setActive;
      if (activeRef.current) setActive(true);
      // Si el padre controla `active`, él decide; si no, reacciona al mouse sobre este modelo.
      const onEnter = () => activeRef.current === undefined && setActive(true);
      const onLeave = () => activeRef.current === undefined && setActive(false);
      mount.addEventListener('pointerenter', onEnter);
      mount.addEventListener('pointerleave', onLeave);

      const clock = new THREE.Clock();
      let raf = 0;
      const tick = () => {
        raf = requestAnimationFrame(tick);
        if (document.hidden) return;
        const dt = clock.getDelta();
        if (!reduceMotion) mixer.update(dt);
        renderer.render(scene, camera);
      };
      tick();
      setMode('3d');

      cleanup = () => {
        cancelAnimationFrame(raf);
        setActiveRef.current = null;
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
  }, [width, height, src, fit, yaw]);

  return (
    <div style={{ position: 'relative', width, height }}>
      <div ref={mountRef} style={{ position: 'absolute', inset: 0, zIndex: 1 }} />
      {mode !== '3d' && fallback && (
        <img
          src={fallback}
          alt={alt}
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
