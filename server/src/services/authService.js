import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';

// In-memory simulated OTP store for non-demo mode (phone -> { code, expiresAt })
const otpStore = new Map();

export class HttpError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

function normalizePhone(phone) {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.startsWith('91') && digits.length === 12) return `+${digits}`;
  return phone.trim();
}

export function signTokens(user) {
  const payload = {
    sub: user.id,
    role: user.role,
    campusId: user.campus_id ?? null,
    name: user.name,
  };

  const accessToken = jwt.sign(payload, env.jwtSecret, { expiresIn: '15m' });
  const refreshToken = jwt.sign({ sub: user.id }, env.jwtRefreshSecret, { expiresIn: '7d' });
  return { accessToken, refreshToken };
}

export function sanitizeUser(row) {
  return {
    id: row.id,
    sub: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    campusId: row.campus_id ?? null,
    campusName: row.campus_name ?? null,
    gateName: row.gate_name ?? null,
    hostelBlockId: row.hostel_block_id ?? null,
    hostelBlockName: row.hostel_block_name ?? null,
    roomNo: row.room_no ?? null,
    language: row.language,
    status: row.status,
    verifiedStudent: Boolean(row.verified_student),
  };
}

export async function findUserById(userId) {
  const [rows] = await pool.query(
    `SELECT u.*, c.name AS campus_name, c.gate_name, hb.name AS hostel_block_name
     FROM users u
     LEFT JOIN campuses c ON c.id = u.campus_id
     LEFT JOIN hostel_blocks hb ON hb.id = u.hostel_block_id
     WHERE u.id = ? LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

export async function loginStaff(email, password) {
  const [rows] = await pool.query(
    `SELECT u.*, c.name AS campus_name, c.gate_name, hb.name AS hostel_block_name
     FROM users u
     LEFT JOIN campuses c ON c.id = u.campus_id
     LEFT JOIN hostel_blocks hb ON hb.id = u.hostel_block_id
     WHERE u.email = ? LIMIT 1`,
    [email.trim().toLowerCase()]
  );

  if (rows.length === 0) {
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }
  const userRow = rows[0];
  if (userRow.status !== 'active') {
    throw new HttpError(403, 'ACCOUNT_DISABLED', 'Account is disabled');
  }
  if (!userRow.password_hash) {
    throw new HttpError(401, 'PASSWORD_NOT_SET', 'Use phone OTP login for student accounts');
  }

  const ok = await bcrypt.compare(password, userRow.password_hash);
  if (!ok) {
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const tokens = signTokens(userRow);
  return { ...tokens, user: sanitizeUser(userRow) };
}

export async function requestStudentOtp(phoneInput) {
  const normalized = normalizePhone(phoneInput);
  const last10 = normalized.replace(/\D/g, '').slice(-10);

  const [rows] = await pool.query(
    `SELECT id, phone, role, status FROM users
     WHERE role = 'student' AND (phone = ? OR RIGHT(phone, 10) = ?) LIMIT 1`,
    [normalized, last10]
  );

  if (rows.length === 0) {
    throw new HttpError(404, 'STUDENT_NOT_FOUND', 'No registered student found with this phone number');
  }
  if (rows[0].status !== 'active') {
    throw new HttpError(403, 'ACCOUNT_DISABLED', 'Student account is disabled');
  }

  const code = env.demoMode ? '123456' : String(Math.floor(100000 + Math.random() * 900000));
  otpStore.set(rows[0].phone, {
    code,
    expiresAt: Date.now() + 5 * 60 * 1000,
  });

  if (env.demoMode) {
    return { ok: true, phone: rows[0].phone, demoMode: true, otp: code };
  }
  return { ok: true, phone: rows[0].phone, demoMode: false };
}

export async function verifyStudentOtp(phoneInput, otp) {
  const normalized = normalizePhone(phoneInput);
  const last10 = normalized.replace(/\D/g, '').slice(-10);

  const [rows] = await pool.query(
    `SELECT u.*, c.name AS campus_name, c.gate_name, hb.name AS hostel_block_name
     FROM users u
     LEFT JOIN campuses c ON c.id = u.campus_id
     LEFT JOIN hostel_blocks hb ON hb.id = u.hostel_block_id
     WHERE u.role = 'student' AND (u.phone = ? OR RIGHT(u.phone, 10) = ?) LIMIT 1`,
    [normalized, last10]
  );

  if (rows.length === 0) {
    throw new HttpError(404, 'STUDENT_NOT_FOUND', 'No registered student found with this phone number');
  }
  const userRow = rows[0];
  if (userRow.status !== 'active') {
    throw new HttpError(403, 'ACCOUNT_DISABLED', 'Student account is disabled');
  }

  if (env.demoMode) {
    if (otp !== '123456') {
      throw new HttpError(401, 'INVALID_OTP', 'Invalid OTP (in DEMO_MODE use 123456)');
    }
  } else {
    const entry = otpStore.get(userRow.phone);
    if (!entry || entry.code !== otp || Date.now() > entry.expiresAt) {
      throw new HttpError(401, 'INVALID_OTP', 'Invalid or expired OTP');
    }
    otpStore.delete(userRow.phone);
  }

  const tokens = signTokens(userRow);
  return { ...tokens, user: sanitizeUser(userRow) };
}

export async function refreshSession(refreshToken) {
  if (!refreshToken) {
    throw new HttpError(401, 'MISSING_REFRESH_TOKEN', 'Refresh token missing');
  }

  let decoded;
  try {
    decoded = jwt.verify(refreshToken, env.jwtRefreshSecret);
  } catch {
    throw new HttpError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token invalid or expired');
  }

  const userRow = await findUserById(decoded.sub);
  if (!userRow || userRow.status !== 'active') {
    throw new HttpError(401, 'UNAUTHORIZED', 'Account not found or disabled');
  }

  const tokens = signTokens(userRow);
  return { ...tokens, user: sanitizeUser(userRow) };
}
