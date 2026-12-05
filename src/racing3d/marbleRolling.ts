import * as THREE from 'three';
import { MARBLE_RADIUS, type Vec3Tuple } from './trackTypes';

const _upVec = new THREE.Vector3();
const _velVec = new THREE.Vector3();
const _velDir = new THREE.Vector3();
const _rollAxis = new THREE.Vector3();
const _deltaQuat = new THREE.Quaternion();

/**
 * Advances a marble's visual quaternion so it rolls purely in the direction of its
 * tangential velocity across the track surface (`rollAxis = trackUp x velocityDir`).
 */
export function advanceMarbleRollQuaternion(
  currentQuat: THREE.Quaternion,
  velocity: Vec3Tuple,
  trackUp: Vec3Tuple,
  dt: number,
  marbleRadius: number = MARBLE_RADIUS,
): THREE.Quaternion {
  if (!(dt > 0) || !(marbleRadius > 0)) {
    return currentQuat;
  }

  _upVec.set(trackUp[0], trackUp[1], trackUp[2]);
  if (_upVec.lengthSq() < 1e-8) {
    _upVec.set(0, 1, 0);
  } else {
    _upVec.normalize();
  }

  _velVec.set(velocity[0], velocity[1], velocity[2]);
  const normalSpeed = _velVec.dot(_upVec);
  _velVec.addScaledVector(_upVec, -normalSpeed);

  const horizontalSpeed = _velVec.length();
  if (horizontalSpeed <= 0.04) {
    return currentQuat;
  }

  _velDir.copy(_velVec).divideScalar(horizontalSpeed);
  _rollAxis.crossVectors(_upVec, _velDir);
  if (_rollAxis.lengthSq() <= 1e-8) {
    return currentQuat;
  }

  _rollAxis.normalize();
  const deltaAngle = (horizontalSpeed * dt) / marbleRadius;
  _deltaQuat.setFromAxisAngle(_rollAxis, deltaAngle);
  currentQuat.premultiply(_deltaQuat).normalize();
  return currentQuat;
}
