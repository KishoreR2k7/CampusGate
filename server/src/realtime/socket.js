import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { isOriginAllowed, parseAllowedOrigins } from '../utils/cors.js';

let ioInstance = null;

export function getIo() {
  return ioInstance;
}

export function emitToRoom(room, event, payload) {
  if (ioInstance) {
    ioInstance.to(room).emit(event, payload);
  }
}

export function initSocket(httpServer) {
  const io = new Server(httpServer, {
    path: '/socket.io',
    cors: {
      origin(origin, cb) {
        const allowedOrigins = parseAllowedOrigins(env.clientOrigin);
        if (isOriginAllowed(origin, allowedOrigins) || env.nodeEnv !== 'production') {
          cb(null, true);
        } else {
          cb(new Error('CORS origin not allowed'));
        }
      },
      credentials: true,
    },
  });

  io.use((socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization || '';
      const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const token = socket.handshake.auth?.token || bearerToken;

      if (!token) {
        return next(new Error('UNAUTHORIZED'));
      }

      const payload = jwt.verify(token, env.jwtSecret);
      socket.user = {
        sub: Number(payload.sub),
        role: payload.role,
        campusId: payload.campusId ? Number(payload.campusId) : null,
        name: payload.name,
      };
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', async (socket) => {
    const { sub, role, campusId } = socket.user;

    socket.join(`user:${sub}`);

    if (campusId) {
      if (role === 'warden' || role === 'super_admin') {
        socket.join(`campus:${campusId}:warden`);
      }
      if (role === 'gate_staff' || role === 'super_admin') {
        socket.join(`campus:${campusId}:gate`);
      }
      if (role === 'ops' || role === 'super_admin') {
        socket.join(`campus:${campusId}:ops`);
      }
    }

    if (role === 'student') {
      try {
        const [rows] = await pool.query(
          `SELECT sm.squad_id
           FROM squad_members sm
           INNER JOIN squads s ON s.id = sm.squad_id
           WHERE sm.user_id = ? AND s.campus_id = ?`,
          [sub, campusId]
        );
        for (const r of rows) {
          socket.join(`squad:${r.squad_id}`);
        }
      } catch (err) {
        console.warn('[socket] failed to auto-join student squads:', err.message);
      }
    }

    socket.on('squad:join', async (data, ack) => {
      try {
        const squadId = Number(typeof data === 'object' ? data?.squadId : data);
        if (!squadId || Number.isNaN(squadId)) {
          ack?.({ ok: false, error: 'INVALID_SQUAD_ID' });
          return;
        }
        const [rows] = await pool.query(
          `SELECT sm.squad_id
           FROM squad_members sm
           INNER JOIN squads s ON s.id = sm.squad_id
           WHERE sm.squad_id = ? AND sm.user_id = ? AND s.campus_id = ?
           LIMIT 1`,
          [squadId, sub, campusId]
        );
        if (rows.length === 0) {
          ack?.({ ok: false, error: 'FORBIDDEN_SQUAD' });
          return;
        }
        const room = `squad:${squadId}`;
        socket.join(room);
        ack?.({ ok: true, room });
      } catch (err) {
        ack?.({ ok: false, error: err.message });
      }
    });

    socket.on('squad:leave', (data) => {
      const squadId = Number(typeof data === 'object' ? data?.squadId : data);
      if (squadId) socket.leave(`squad:${squadId}`);
    });
  });

  ioInstance = io;
  return io;
}
