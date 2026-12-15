// The look, part three: a pump shotgun for a hunter alone, held low on the right of the picture and turned toward the
// crosshair. It kicks and flashes on each shot and its pump slides back and forth on a reload. With more than one
// hunter there's no gun in the picture: each has their crosshair.
import * as THREE from "three";

const wood = new THREE.MeshStandardMaterial({ color: "#7a4a26", roughness: 0.55, metalness: 0 });
const darkWood = new THREE.MeshStandardMaterial({ color: "#5a341a", roughness: 0.6 });
const steel = new THREE.MeshStandardMaterial({ color: "#2c2f33", roughness: 0.35, metalness: 0.85 });
const brass = new THREE.MeshStandardMaterial({ color: "#c9a04a", roughness: 0.3, metalness: 0.9 });

/** Where the gun rests in the camera's view, metres: right of the middle, low, out in front. */
const REST = { x: 0.24, y: -0.22, z: -0.55 };

/** The gun: { object, fit(camera), aimAt(xShare, yShare), fire(), pump(), update(deltaSec), muzzleWorld() }. */
export function createGunLook() {
  const object = new THREE.Group();
  // The gun points down -z from its grip; its parts measured from the trigger.
  const body = new THREE.Group();
  object.add(body);
  const part = (geometry, materialOf, position, rotation = null) => {
    const mesh = new THREE.Mesh(geometry, materialOf);
    mesh.position.set(...position);
    if (rotation) mesh.rotation.set(...rotation);
    body.add(mesh);
    return mesh;
  };
  const along = (radiusTop, radiusBottom, lengthM, segmentCount = 14) => {
    const geometry = new THREE.CylinderGeometry(radiusTop, radiusBottom, lengthM, segmentCount);
    geometry.rotateX(Math.PI / 2);
    return geometry;
  };
  part(along(0.011, 0.011, 0.62), steel, [0, 0.018, -0.46]);
  part(along(0.0095, 0.0095, 0.5), steel, [0, -0.006, -0.4]);
  part(new THREE.BoxGeometry(0.036, 0.05, 0.2), steel, [0, 0.0, -0.06]);
  part(new THREE.BoxGeometry(0.008, 0.006, 0.006), brass, [0, 0.03, -0.76]);
  const pump = part(along(0.02, 0.02, 0.16, 12), darkWood, [0, -0.008, -0.27]);
  part(new THREE.BoxGeometry(0.03, 0.05, 0.08), wood, [0, -0.035, 0.07], [0.4, 0, 0]);
  part(new THREE.BoxGeometry(0.034, 0.06, 0.26), wood, [0, -0.045, 0.2], [-0.12, 0, 0]);
  part(new THREE.TorusGeometry(0.018, 0.003, 6, 12, Math.PI), steel, [0, -0.03, -0.01], [0, Math.PI / 2, Math.PI]);
  // The flash at the muzzle: two crossed glowing cards, shown for a moment.
  const flashMaterial = new THREE.MeshBasicMaterial({ color: "#ffd38a", transparent: true, opacity: 0, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const flash = new THREE.Group();
  for (const turnRad of [0, Math.PI / 2]) {
    const card = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.22), flashMaterial);
    card.rotation.set(Math.PI / 2, turnRad, 0);
    card.position.z = -0.1;
    flash.add(card);
  }
  flash.position.set(0, 0.018, -0.77);
  body.add(flash);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.018, -0.8);
  body.add(muzzle);
  object.traverse((mesh) => {
    if (mesh.isMesh) mesh.renderOrder = 10;
  });

  let recoilShareNumber = 0;
  let flashShareNumber = 0;
  let pumpSec = -1;
  /** A reload: the gun rolled over to show its loading port (0 to 1), and the push of the last shell in. */
  let tiltShareNumber = 0;
  let tiltWantedNumber = 0;
  let pushShareNumber = 0;
  /** Raised to aim (1) or lowered out of the picture (0), eased between; restY is where fit put it. */
  let raiseShareNumber = 0;
  let raiseWantedNumber = 0;
  let restY = REST.y;
  const aim = new THREE.Vector3();
  const wanted = new THREE.Quaternion();
  const forward = new THREE.Vector3(0, 0, -1);
  let camera = null;
  const muzzleAt = new THREE.Vector3();
  return {
    object,
    /** Places it for the camera's view: nearer the middle on a tall screen. */
    fit(givenCamera) {
      camera = givenCamera;
      const isTall = camera.aspect < 1;
      restY = isTall ? -0.26 : REST.y;
      object.position.set(isTall ? 0.12 : REST.x, restY, REST.z);
      object.scale.setScalar(0.8);
    },
    /** Turns it toward where the crosshair is, a point of the picture from 0 to 1 across and down. */
    aimAt(xShare, yShare) {
      if (!camera) return;
      // The crosshair's direction in the camera's own space, from the gun.
      const halfHeightNumber = Math.tan((camera.fov * Math.PI) / 360);
      aim.set((xShare * 2 - 1) * halfHeightNumber * camera.aspect * 40, (1 - yShare * 2) * halfHeightNumber * 40, -40).sub(object.position).normalize();
      wanted.setFromUnitVectors(forward, aim);
      object.quaternion.slerp(wanted, 0.6);
    },
    fire() {
      recoilShareNumber = 1;
      flashShareNumber = 1;
    },
    /** Brings it up into the picture, or lowers it out. */
    setRaised(isRaised) {
      raiseWantedNumber = isRaised ? 1 : 0;
    },
    isRaised: () => raiseWantedNumber === 1,
    /** A reload starts: the gun rolls over and dips to take shells. */
    startReload() {
      tiltWantedNumber = 1;
    },
    /** One shell pushed in. */
    loadShell() {
      pushShareNumber = 1;
    },
    /** Racked: the pump back and forward, and the gun rolls back up to aim. */
    pump() {
      pumpSec = 0;
      tiltWantedNumber = 0;
    },
    update(deltaSec) {
      raiseShareNumber += (raiseWantedNumber - raiseShareNumber) * (1 - Math.exp(-deltaSec * (raiseWantedNumber ? 7 : 10)));
      object.visible = raiseShareNumber > 0.01;
      const loweredShareNumber = 1 - raiseShareNumber;
      object.position.y = restY - loweredShareNumber * 0.38;
      recoilShareNumber *= Math.exp(-deltaSec * 10);
      flashShareNumber = Math.max(0, flashShareNumber - deltaSec * 18);
      tiltShareNumber += (tiltWantedNumber - tiltShareNumber) * (1 - Math.exp(-deltaSec * 16));
      pushShareNumber *= Math.exp(-deltaSec * 18);
      body.position.z = recoilShareNumber * 0.07 - pushShareNumber * 0.025;
      body.position.y = -tiltShareNumber * 0.045 - pushShareNumber * 0.01;
      body.rotation.x = recoilShareNumber * 0.16 - tiltShareNumber * 0.12;
      let pumpRollRad = 0;
      flashMaterial.opacity = flashShareNumber;
      flash.scale.setScalar(0.7 + (1 - flashShareNumber) * 0.6);
      // The pump, timed to its recording: back by 0.11 s, held, then slammed forward by 0.40 s.
      if (pumpSec >= 0) {
        pumpSec += deltaSec;
        const shareNumber = Math.min(1, pumpSec / 0.44);
        const slideShareNumber = shareNumber < 0.25 ? Math.sin((shareNumber / 0.25) * (Math.PI / 2)) : shareNumber < 0.78 ? 1 : Math.max(0, 1 - (shareNumber - 0.78) / 0.13);
        pump.position.z = -0.27 + slideShareNumber * 0.09;
        pumpRollRad = slideShareNumber * 0.1;
        if (shareNumber >= 1) pumpSec = -1;
      }
      body.rotation.z = tiltShareNumber * 0.5 + pumpRollRad;
    },
    /** Where the muzzle is in the world. */
    muzzleWorld() {
      muzzle.getWorldPosition(muzzleAt);
      return muzzleAt;
    },
  };
}
