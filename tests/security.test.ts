import assert from 'node:assert/strict';
import {
  canAssignRole,
  canModifyUser,
  hasMinRole,
  isOrgScopedToUser,
  PROTECTED_ACTIONS,
} from '../src/lib/rbac.ts';
import {
  computeTotpCode,
  decryptSecret,
  encryptSecret,
  generateNumericOtp,
  generateRecoveryCodes,
  generateTotpSecret,
  hashWithScrypt,
  verifyScryptHash,
  verifyTotpCode,
} from '../src/lib/security.ts';
import {
  cosineSimilarity,
  evaluateGeofence,
  haversineDistanceMeters,
} from '../src/lib/geo.ts';
import {
  evaluateDirectMessagePolicy,
  isSafeMediaOrAttachmentUrl,
} from '../src/lib/socialPolicy.ts';

function run(name: string, fn: () => void) {
  fn();
  console.log(`PASS  ${name}`);
}

run('AES-256-GCM encryption round-trip succeeds', () => {
  const secret = 'SAMS-TOTP-SECRET-EXAMPLE-2026';
  const cipher = encryptSecret(secret);
  assert.notEqual(cipher, secret);
  assert.equal(decryptSecret(cipher), secret);
});

run('AES-256-GCM rejects tampered ciphertext', () => {
  const cipher = encryptSecret('sensitive-backup-payload');
  const parts = cipher.split('.');
  const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}00`;
  assert.equal(decryptSecret(tampered), null);
});

run('Scrypt password/OTP hashing verifies valid & rejects invalid codes', () => {
  const code = generateNumericOtp(6);
  assert.match(code, /^\d{6}$/);
  const { hash, salt } = hashWithScrypt(code);
  assert.equal(verifyScryptHash(code, hash, salt), true);
  assert.equal(verifyScryptHash('000000', hash, salt), false);
});

run('Recovery codes are generated with high entropy format', () => {
  const codes = generateRecoveryCodes(8);
  assert.equal(codes.length, 8);
  const unique = new Set(codes);
  assert.equal(unique.size, 8);
  for (const c of codes) {
    assert.match(c, /^[0-9A-F]{4}-[0-9A-F]{4}$/);
  }
});

run('RFC 6238 TOTP generates and verifies valid 6-digit tokens', () => {
  const secret = generateTotpSecret();
  const validCode = computeTotpCode(secret, 0);
  assert.match(validCode, /^\d{6}$/);
  assert.equal(verifyTotpCode(secret, validCode), true);
  assert.equal(verifyTotpCode(secret, 'invalid'), false);
});

run('Multi-level RBAC enforces minimum privilege hierarchy', () => {
  assert.equal(hasMinRole('super_admin', 'org_owner'), true);
  assert.equal(hasMinRole('org_owner', 'admin'), true);
  assert.equal(hasMinRole('admin', 'super_admin'), false);
  assert.equal(hasMinRole('receptionist', 'admin'), false);
  assert.equal(hasMinRole('member', 'receptionist'), false);
  assert.equal(hasMinRole('school_owner', 'teacher'), true);
  assert.equal(hasMinRole('teacher', 'school_admin'), false);
  assert.equal(hasMinRole('student', 'attendance_officer'), false);
});

run('Super Admin privileges are immutable against lower roles', () => {
  assert.equal(canAssignRole('admin', 'super_admin'), false);
  assert.equal(canAssignRole('org_owner', 'super_admin'), false);
  assert.equal(canAssignRole('platform_security_admin', 'super_admin'), false);
  assert.equal(canAssignRole('super_admin', 'super_admin'), true);
  assert.equal(canModifyUser('admin', 1, 'super_admin', 1), false);
  assert.equal(canModifyUser('org_owner', 1, 'super_admin', 1), false);
  assert.equal(canModifyUser('platform_security_admin', 1, 'super_admin', 1), false);
  assert.equal(canModifyUser('super_admin', 1, 'admin', 2), true);
});

run('Multi-tenant isolation blocks cross-organisation access', () => {
  assert.equal(isOrgScopedToUser('admin', 1, 1), true);
  assert.equal(isOrgScopedToUser('admin', 1, 2), false);
  assert.equal(isOrgScopedToUser('org_owner', 3, 4), false);
  assert.equal(isOrgScopedToUser('school_owner', 5, 6), false);
  assert.equal(isOrgScopedToUser('super_admin', 1, 99), true);
  assert.equal(canModifyUser('admin', 1, 'teacher_supervisor', 2), false);
  assert.equal(canModifyUser('school_owner', 5, 'teacher', 6), false);
});

run('Protected actions registry defines all 10 high-risk/critical operations', () => {
  const keys = Object.keys(PROTECTED_ACTIONS);
  assert.equal(keys.length, 10);
  assert.equal(PROTECTED_ACTIONS.delete_organization.dualApproval, true);
  assert.equal(PROTECTED_ACTIONS.disable_mfa.dualApproval, true);
  assert.equal(PROTECTED_ACTIONS.create_super_admin.dualApproval, true);
});

run('Haversine distance and geofence evaluation work accurately', () => {
  const same = haversineDistanceMeters(-17.8292, 31.0522, -17.8292, 31.0522);
  assert.equal(same, 0);
  const inside = evaluateGeofence({
    geofenceEnabled: true,
    campusLat: -17.8292,
    campusLng: 31.0522,
    radiusMeters: 300,
    scanLat: -17.8295,
    scanLng: 31.0525,
  });
  assert.equal(inside.checked, true);
  assert.equal(inside.isOutOfZone, false);

  const outside = evaluateGeofence({
    geofenceEnabled: true,
    campusLat: -17.8292,
    campusLng: 31.0522,
    radiusMeters: 200,
    scanLat: -17.84,
    scanLng: 31.06,
  });
  assert.equal(outside.checked, true);
  assert.equal(outside.isOutOfZone, true);
});

run('Cosine similarity computes accurate vector scores', () => {
  assert.equal(Math.round(cosineSimilarity([1, 0, 0], [1, 0, 0]) * 1000) / 1000, 1);
  assert.equal(Math.round(cosineSimilarity([1, 0, 0], [0, 1, 0]) * 1000) / 1000, 0);
  assert.equal(cosineSimilarity([], []), 0);
});

run('SAMS Social DM policy enforces minor safeguarding & tenant isolation', () => {
  // Adult-to-student DM blocked by default
  const adultToStudent = evaluateDirectMessagePolicy({
    senderRole: 'teacher',
    senderIsMinor: false,
    recipientRole: 'student',
    recipientIsMinor: true,
    sameOrganization: true,
    isBlocked: false,
    recipientAllowsDm: true,
    orgAllowsStudentDm: false,
    orgAllowsAdultToStudentDm: false,
    orgInterOrgEnabled: false,
  });
  assert.equal(adultToStudent.allowed, false);

  // Student-to-student DM blocked when org disables it
  const studentToStudent = evaluateDirectMessagePolicy({
    senderRole: 'student',
    senderIsMinor: true,
    recipientRole: 'student',
    recipientIsMinor: true,
    sameOrganization: true,
    isBlocked: false,
    recipientAllowsDm: true,
    orgAllowsStudentDm: false,
    orgAllowsAdultToStudentDm: false,
    orgInterOrgEnabled: false,
  });
  assert.equal(studentToStudent.allowed, false);

  // Cross-org DM blocked
  const crossOrg = evaluateDirectMessagePolicy({
    senderRole: 'employee',
    senderIsMinor: false,
    recipientRole: 'employee',
    recipientIsMinor: false,
    sameOrganization: false,
    isBlocked: false,
    recipientAllowsDm: true,
    orgAllowsStudentDm: true,
    orgAllowsAdultToStudentDm: true,
    orgInterOrgEnabled: false,
  });
  assert.equal(crossOrg.allowed, false);

  // Same-org adult colleagues allowed when not blocked
  const staffToStaff = evaluateDirectMessagePolicy({
    senderRole: 'teacher',
    senderIsMinor: false,
    recipientRole: 'school_admin',
    recipientIsMinor: false,
    sameOrganization: true,
    isBlocked: false,
    recipientAllowsDm: true,
    orgAllowsStudentDm: false,
    orgAllowsAdultToStudentDm: false,
    orgInterOrgEnabled: false,
  });
  assert.equal(staffToStaff.allowed, true);
});

run('SAMS Social media validation blocks dangerous URL schemes', () => {
  assert.equal(isSafeMediaOrAttachmentUrl('javascript:alert(1)'), false);
  assert.equal(isSafeMediaOrAttachmentUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeMediaOrAttachmentUrl('https://example.com/photo.png'), true);
  assert.equal(isSafeMediaOrAttachmentUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeMediaOrAttachmentUrl('data:application/pdf;base64,JVBERi0x'), true);
});

console.log('\nAll 13 SAMS enterprise security, geofence, RBAC & safeguarding tests passed.');
