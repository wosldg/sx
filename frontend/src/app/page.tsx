'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function Home() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/login');
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[--color-bg]">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-[--color-primary] flex items-center justify-center text-white font-bold">
          ∑
        </div>
        <span className="text-lg font-bold text-[--color-text]">数学教学助手</span>
        <div className="w-5 h-5 border-2 border-[--color-primary] border-t-transparent rounded-full animate-spin ml-2" />
      </div>
    </div>
  );
}
