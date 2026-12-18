'use client';

import { useEffect } from 'react';

/** Registra el service worker del admin para poder instalarlo como app. */
export default function AdminPwa() {
  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/admin-sw.js', { scope: '/admin/' }).catch(() => {});
  }, []);
  return null;
}
