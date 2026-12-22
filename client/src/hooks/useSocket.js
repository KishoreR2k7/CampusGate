import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { API_URL, getAccessToken } from '../api/http';
import { useAuth } from '../context/AuthContext';

let sharedSocket = null;
let sharedToken = null;

function resolveSocketUrl() {
  if (import.meta.env.VITE_SOCKET_URL) {
    return import.meta.env.VITE_SOCKET_URL;
  }
  // When VITE_API_URL targets an external backend (e.g. Render), derive the origin automatically
  if (API_URL && /^https?:\/\//i.test(API_URL)) {
    return API_URL.replace(/\/api\/?$/i, '');
  }
  // Connect same-origin through Vite (/socket.io -> server:4000) or Nginx proxy (/socket.io/ -> server:4000)
  return undefined;
}

export function useSocket() {
  const { user } = useAuth();
  const [tokenVersion, setTokenVersion] = useState(0);
  const [connected, setConnected] = useState(Boolean(sharedSocket?.connected));

  useEffect(() => {
    const onTokenUpdate = () => setTokenVersion((v) => v + 1);
    window.addEventListener('cg-token-updated', onTokenUpdate);
    return () => window.removeEventListener('cg-token-updated', onTokenUpdate);
  }, []);

  useEffect(() => {
    const token = getAccessToken();

    if (!user || !token) {
      if (sharedSocket) {
        sharedSocket.disconnect();
        sharedSocket = null;
        sharedToken = null;
      }
      setConnected(false);
      return;
    }

    if (!sharedSocket || sharedToken !== token) {
      if (sharedSocket) {
        sharedSocket.disconnect();
      }
      sharedToken = token;
      sharedSocket = io(resolveSocketUrl(), {
        path: '/socket.io',
        auth: { token },
        transports: ['websocket', 'polling'],
        withCredentials: true,
        autoConnect: true,
      });
    }

    const sock = sharedSocket;
    setConnected(sock.connected);

    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);

    sock.on('connect', onConnect);
    sock.on('disconnect', onDisconnect);

    return () => {
      sock.off('connect', onConnect);
      sock.off('disconnect', onDisconnect);
    };
  }, [user, tokenVersion]);

  return {
    socket: sharedSocket,
    connected,
  };
}
