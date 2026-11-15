import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { Thought } from './api';
import { Feed } from './Feed';

export function App() {
  const [thoughts, setThoughts] = useState<Thought[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    const requestGeneration = ++generation.current;
    try {
      const result = await api<{ thoughts: Thought[] }>('/thoughts');
      if (requestGeneration !== generation.current) return;
      setThoughts(previous => previous.length === result.thoughts.length && previous[0]?.id === result.thoughts[0]?.id ? previous : result.thoughts);
      setError(''); setLoaded(true);
    } catch (error) {
      if (requestGeneration !== generation.current) return;
      setError((error as Error).message);
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const whenVisible = () => { if (!document.hidden) void refresh(); };
    const timer = setInterval(whenVisible, 8000);
    window.addEventListener('focus', whenVisible);
    window.addEventListener('online', whenVisible);
    document.addEventListener('visibilitychange', whenVisible);
    return () => { clearInterval(timer); window.removeEventListener('focus', whenVisible); window.removeEventListener('online', whenVisible); document.removeEventListener('visibilitychange', whenVisible); };
  }, [refresh]);

  return <main className="app">
    {thoughts.length ? <Feed thoughts={thoughts} />
      : <div className="card" aria-label={loaded ? 'No thoughts yet' : 'Loading thoughts'} aria-busy={!loaded} />}
    {error && <p className="sr-only" role="alert">{error}</p>}
  </main>;
}
