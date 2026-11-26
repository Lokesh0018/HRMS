import React, { useRef, useEffect } from 'react';
import * as THREE from 'three';

// Convert Latitude & Longitude to 3D Cartesian coordinates on a sphere of given radius
function latLonToVector3(lat, lon, radius) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -(radius * Math.sin(phi) * Math.sin(theta)),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.cos(theta)
  );
}

export default function ThreeDLogo({ className = "w-full h-full" }) {
  const containerRef = useRef(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // 1. Scene & Camera Setup
    const scene = new THREE.Scene();
    const width = container.clientWidth || 400;
    const height = container.clientHeight || 400;

    const isMobile = window.innerWidth < 1024;
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    camera.position.set(0, 0, isMobile ? 215 : 245);

    // 2. WebGL Renderer
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);

    // 3. Lighting Setup
    const ambientLight = new THREE.AmbientLight(0xffffff, 1.8);
    scene.add(ambientLight);

    const pointLight1 = new THREE.PointLight(0x0B2545, 2.5, 600);
    pointLight1.position.set(150, 100, 100);
    scene.add(pointLight1);

    const pointLight2 = new THREE.PointLight(0x00A8E8, 2.5, 600);
    pointLight2.position.set(-150, -100, -100);
    scene.add(pointLight2);

    const dirLight = new THREE.DirectionalLight(0x0B2545, 1.8);
    dirLight.position.set(0, 100, 50);
    scene.add(dirLight);

    // 4. Center Logo & Pulsing Rings Group
    const centerGroup = new THREE.Group();
    scene.add(centerGroup);

    // White Backing Disc for Ultra Contrast & Sharpness
    const whiteBackingGeo = new THREE.CircleGeometry(58.5, 64);
    const whiteBackingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide
    });
    const whiteBackingMesh = new THREE.Mesh(whiteBackingGeo, whiteBackingMat);
    whiteBackingMesh.position.z = -0.15;
    centerGroup.add(whiteBackingMesh);

    // Base Ring (inner 58.5, outer 60.5)
    const baseRingGeo = new THREE.RingGeometry(58.5, 60.5, 64);
    const baseRingMat = new THREE.MeshBasicMaterial({
      color: 0x0B2545,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide
    });
    const baseRingMesh = new THREE.Mesh(baseRingGeo, baseRingMat);
    centerGroup.add(baseRingMesh);

    // Pulse Ring 1 (inner 61.5, outer 63.5)
    const pulseRing1Geo = new THREE.RingGeometry(61.5, 63.5, 64);
    const pulseRing1Mat = new THREE.MeshBasicMaterial({
      color: 0x00A8E8,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide
    });
    const pulseRing1Mesh = new THREE.Mesh(pulseRing1Geo, pulseRing1Mat);
    centerGroup.add(pulseRing1Mesh);

    // Pulse Ring 2 (inner 65.5, outer 67.5)
    const pulseRing2Geo = new THREE.RingGeometry(65.5, 67.5, 64);
    const pulseRing2Mat = new THREE.MeshBasicMaterial({
      color: 0x0B2545,
      transparent: true,
      opacity: 0.4,
      side: THREE.DoubleSide
    });
    const pulseRing2Mesh = new THREE.Mesh(pulseRing2Geo, pulseRing2Mat);
    centerGroup.add(pulseRing2Mesh);

    // Center Logo Decal Texture
    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const textureLoader = new THREE.TextureLoader();
    textureLoader.load('/logo.png', (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.generateMipmaps = false;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.anisotropy = maxAnisotropy;
      texture.needsUpdate = true;

      const logoGeo = new THREE.CircleGeometry(58, 64);
      const logoMat = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const logoMesh = new THREE.Mesh(logoGeo, logoMat);
      centerGroup.add(logoMesh);
    }, undefined, () => {
      // Fallback to /logo-hero.png
      textureLoader.load('/logo-hero.png', (heroTex) => {
        heroTex.colorSpace = THREE.SRGBColorSpace;
        heroTex.generateMipmaps = false;
        heroTex.minFilter = THREE.LinearFilter;
        heroTex.magFilter = THREE.LinearFilter;
        heroTex.anisotropy = maxAnisotropy;
        heroTex.needsUpdate = true;

        const logoGeo = new THREE.CircleGeometry(58, 64);
        const logoMat = new THREE.MeshBasicMaterial({
          map: heroTex,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide
        });
        const logoMesh = new THREE.Mesh(logoGeo, logoMat);
        centerGroup.add(logoMesh);
      });
    });

    // 5. Rotating Globe Group (Fibonacci Grid + Global Cities + Arcs + Photons)
    const globeGroup = new THREE.Group();
    scene.add(globeGroup);

    const POINT_COUNT = 1200;
    const GLOBE_RADIUS = 80;

    // Fibonacci Sphere Stardust Point Cloud
    const spherePositions = new Float32Array(POINT_COUNT * 3);
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    for (let s = 0; s < POINT_COUNT; s++) {
      const y = 1 - (s / (POINT_COUNT - 1)) * 2;
      const radiusAtY = Math.sqrt(1 - y * y);
      const theta = goldenAngle * s;
      const x = Math.cos(theta) * radiusAtY;
      const z = Math.sin(theta) * radiusAtY;

      spherePositions[s * 3] = x * GLOBE_RADIUS;
      spherePositions[s * 3 + 1] = y * GLOBE_RADIUS;
      spherePositions[s * 3 + 2] = z * GLOBE_RADIUS;
    }

    const pointsGeo = new THREE.BufferGeometry();
    pointsGeo.setAttribute('position', new THREE.BufferAttribute(spherePositions, 3));
    const pointsMat = new THREE.PointsMaterial({
      color: 0x00A8E8,
      size: 2.2,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.85
    });
    const pointsMesh = new THREE.Points(pointsGeo, pointsMat);
    globeGroup.add(pointsMesh);

    // Global Hub Cities
    const cities = [
      { name: "New York", lat: 40.7128, lon: -74.006 },
      { name: "London", lat: 51.5074, lon: -0.1278 },
      { name: "Tokyo", lat: 35.6762, lon: 139.6503 },
      { name: "Sydney", lat: -33.8688, lon: 151.2093 },
      { name: "Mumbai", lat: 19.076, lon: 72.8777 },
      { name: "Frankfurt", lat: 50.1109, lon: 8.6821 },
      { name: "Singapore", lat: 1.3521, lon: 103.8198 },
      { name: "Dubai", lat: 25.2048, lon: 55.2708 },
      { name: "Sao Paulo", lat: -23.5505, lon: -46.6333 },
      { name: "Cape Town", lat: -33.9249, lon: 18.4241 }
    ];

    const cityVectors = cities.map(c => ({
      name: c.name,
      vector: latLonToVector3(c.lat, c.lon, GLOBE_RADIUS)
    }));

    // City markers
    const cityDotGeo = new THREE.SphereGeometry(1.8, 8, 8);
    const cityDotMat = new THREE.MeshBasicMaterial({ color: 0x00A8E8, transparent: true, opacity: 1 });
    const cityRingGeo = new THREE.RingGeometry(2.0, 3.8, 16);
    const cityRingMat = new THREE.MeshBasicMaterial({ color: 0x0B2545, side: THREE.DoubleSide, transparent: true, opacity: 0.65 });

    cityVectors.forEach((city) => {
      const markerGroup = new THREE.Group();
      markerGroup.position.copy(city.vector);

      const dotMesh = new THREE.Mesh(cityDotGeo, cityDotMat);
      markerGroup.add(dotMesh);

      const ringMesh = new THREE.Mesh(cityRingGeo, cityRingMat);
      ringMesh.lookAt(new THREE.Vector3(0, 0, 0));
      markerGroup.add(ringMesh);

      globeGroup.add(markerGroup);
    });

    // Connecting Arcs (Quadratic Bezier Curves)
    const arcConnections = [
      { from: 0, to: 1 },
      { from: 1, to: 5 },
      { from: 5, to: 7 },
      { from: 7, to: 4 },
      { from: 4, to: 6 },
      { from: 6, to: 2 },
      { from: 2, to: 3 },
      { from: 0, to: 8 },
      { from: 8, to: 9 },
      { from: 9, to: 7 },
      { from: 6, to: 3 }
    ];

    const arcData = arcConnections.map(({ from, to }) => {
      const start = cityVectors[from].vector;
      const end = cityVectors[to].vector;
      const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
      const midLength = mid.length();
      const altitude = start.distanceTo(end) * 0.28;
      mid.normalize().multiplyScalar(midLength + altitude);

      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
      const points = curve.getPoints(50);

      // Arc Line
      const lineGeo = new THREE.BufferGeometry().setFromPoints(points);
      const lineMat = new THREE.LineBasicMaterial({
        color: 0x00A8E8,
        transparent: true,
        opacity: 0.45
      });
      const lineMesh = new THREE.Line(lineGeo, lineMat);
      globeGroup.add(lineMesh);

      // Moving Photon
      const photonGeo = new THREE.SphereGeometry(1.2, 8, 8);
      const photonMat = new THREE.MeshBasicMaterial({ color: 0x00A8E8, transparent: true, opacity: 1 });
      const photonMesh = new THREE.Mesh(photonGeo, photonMat);
      globeGroup.add(photonMesh);

      return {
        curve,
        speed: 0.15 + Math.random() * 0.1,
        offset: Math.random(),
        photonMesh
      };
    });

    // 6. Interactive Drag and Mouse Hover State
    let isDragging = false;
    let previousMousePosition = { x: 0, y: 0 };
    let targetRotation = { x: 0, y: 0 };
    let hoverTilt = { x: 0, y: 0 };

    const handleMouseMove = (e) => {
      const rect = container.getBoundingClientRect();
      const normX = ((e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2));
      const normY = -((e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2));

      hoverTilt.x = normX * 0.25;
      hoverTilt.y = normY * 0.15;

      if (isDragging) {
        const deltaX = e.clientX - previousMousePosition.x;
        const deltaY = e.clientY - previousMousePosition.y;

        targetRotation.y += deltaX * 0.008;
        targetRotation.x += deltaY * 0.008;

        previousMousePosition = { x: e.clientX, y: e.clientY };
      }
    };

    const handleMouseDown = (e) => {
      isDragging = true;
      previousMousePosition = { x: e.clientX, y: e.clientY };
    };

    const handleMouseUp = () => {
      isDragging = false;
    };

    const handleTouchStart = (e) => {
      if (e.touches.length === 1) {
        isDragging = true;
        previousMousePosition = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }
    };

    const handleTouchMove = (e) => {
      if (isDragging && e.touches.length === 1) {
        const deltaX = e.touches[0].clientX - previousMousePosition.x;
        const deltaY = e.touches[0].clientY - previousMousePosition.y;

        targetRotation.y += deltaX * 0.008;
        targetRotation.x += deltaY * 0.008;

        previousMousePosition = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    container.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mouseup', handleMouseUp);
    container.addEventListener('touchstart', handleTouchStart);
    window.addEventListener('touchmove', handleTouchMove);
    window.addEventListener('touchend', handleMouseUp);

    // 7. Animation Loop
    let animationFrameId;
    const clock = new THREE.Clock();

    const animate = () => {
      animationFrameId = requestAnimationFrame(animate);
      const elapsedTime = clock.getElapsedTime();

      // Continuous auto-spin
      if (!isDragging) {
        targetRotation.y += 0.003;
      }

      // Smooth globe rotation interpolation
      globeGroup.rotation.y += (targetRotation.y + hoverTilt.x - globeGroup.rotation.y) * 0.05;
      globeGroup.rotation.x += (targetRotation.x - hoverTilt.y - globeGroup.rotation.x) * 0.05;

      // Pulsing Rings
      const scale1 = 1 + Math.sin(elapsedTime * 2.5) * 0.04;
      pulseRing1Mesh.scale.set(scale1, scale1, 1);

      const scale2 = 1 + Math.sin(elapsedTime * 2.5 + 1.2) * 0.06;
      pulseRing2Mesh.scale.set(scale2, scale2, 1);

      // Animate photons along arcs
      arcData.forEach((arc) => {
        const progress = (elapsedTime * arc.speed + arc.offset) % 1;
        const point = arc.curve.getPointAt(progress);
        arc.photonMesh.position.copy(point);
      });

      renderer.render(scene, camera);
    };
    animate();

    // 8. Resize Handling
    const handleResize = () => {
      if (!container) return;
      const rWidth = container.clientWidth || 400;
      const rHeight = container.clientHeight || 400;
      camera.aspect = rWidth / rHeight;
      const isMob = window.innerWidth < 1024;
      camera.position.z = isMob ? 215 : 245;
      camera.updateProjectionMatrix();
      renderer.setSize(rWidth, rHeight);
    };
    window.addEventListener('resize', handleResize);

    // 9. Cleanup
    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('mousemove', handleMouseMove);
      container.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mouseup', handleMouseUp);
      container.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleMouseUp);
      window.removeEventListener('resize', handleResize);

      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) {
            obj.material.forEach((mat) => mat.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });

      if (renderer.domElement && container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
      renderer.dispose();
    };
  }, []);

  return (
    <div className={`relative w-full h-full flex items-center justify-center select-none ${className}`}>
      <div
        ref={containerRef}
        className="w-full h-full cursor-grab active:cursor-grabbing touch-none"
      />
    </div>
  );
}

export { ThreeDLogo as EarthCanvas };
