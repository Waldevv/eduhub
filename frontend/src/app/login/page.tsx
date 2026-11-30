'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function LoginRedirect() {
  const router = useRouter();
  useEffect(() => {
    const error = new URLSearchParams(window.location.search).get('error');
    router.replace(error ? `/?login_error=${encodeURIComponent(error)}` : '/');
  }, [router]);
  return null;
}
