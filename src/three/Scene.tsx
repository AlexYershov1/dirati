import { Suspense, useEffect, useRef } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls, Grid } from '@react-three/drei';
import * as THREE from 'three';
import { useStore } from '../store';
import { planBounds } from '../lib/ops';
import { Walls } from './Walls';
import { Items } from './Items';
import { Ground, Rooms, Underlay } from './Floors';
import { onFitRequest, sceneRefs } from './sceneRefs';

export function Scene() {
  return (
    <Canvas
      shadows
      camera={{ position: [10, 12, 14], fov: 45, near: 0.05, far: 500 }}
      gl={{ antialias: true, preserveDrawingBuffer: true }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
      }}
    >
      <color attach="background" args={['#f6f5f2']} />
      <hemisphereLight args={['#ffffff', '#d8d2c4', 0.9]} />
      <ambientLight intensity={0.25} />
      <directionalLight
        position={[12, 20, 8]}
        intensity={1.6}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-25}
        shadow-camera-right={25}
        shadow-camera-top={25}
        shadow-camera-bottom={-25}
        shadow-bias={-0.0005}
      />
      <Ground />
      <Grid
        position={[0, 0.002, 0]}
        args={[200, 200]}
        cellSize={0.5}
        sectionSize={1}
        cellColor="#d6d3cc"
        sectionColor="#bdb8ad"
        fadeDistance={60}
        infiniteGrid
      />
      <Suspense fallback={null}>
        <Underlay />
      </Suspense>
      <Rooms />
      <Walls />
      <Items />
      <CameraRig />
    </Canvas>
  );
}

function CameraRig() {
  const { camera, gl } = useThree();
  const controls = useRef<any>(null);
  const topView = useStore((s) => s.topView);
  const projectId = useStore((s) => s.projectId);

  useEffect(() => {
    sceneRefs.camera = camera;
    sceneRefs.dom = gl.domElement;
  }, [camera, gl]);
  useEffect(() => {
    sceneRefs.controls = controls.current;
  });

  const fit = () => {
    const b = planBounds(useStore.getState().plan);
    const c = controls.current;
    if (!c) return;
    c.target.set(b.cx, 0, b.cz);
    const dist = b.size * 1.25 + 2;
    if (useStore.getState().topView) camera.position.set(b.cx, dist * 1.4, b.cz + 0.001);
    else camera.position.set(b.cx + dist * 0.6, dist * 0.85, b.cz + dist * 0.9);
    c.update();
  };

  useEffect(() => onFitRequest(fit), []);
  useEffect(() => {
    const t = setTimeout(fit, 50);
    return () => clearTimeout(t);
  }, [topView, projectId]);

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.12}
      maxPolarAngle={topView ? 0.001 : Math.PI / 2 - 0.02}
      minPolarAngle={0}
      enableRotate={!topView}
      minDistance={0.5}
      maxDistance={150}
      screenSpacePanning={topView}
      mouseButtons={{ LEFT: topView ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }}
    />
  );
}
