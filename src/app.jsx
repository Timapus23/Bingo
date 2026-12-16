import { useEffect, useState } from 'preact/hooks';
import { isDemo } from './store.js';
import { Home } from './pages/Home.jsx';
import { NewGame } from './pages/NewGame.jsx';
import { Game } from './pages/Game.jsx';

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const onChange = () => {
      setHash(location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash.replace(/^#/, '') || '/';
}

export function App() {
  const path = useHash();
  const gameMatch = path.match(/^\/g\/([^/]+)/);

  let page;
  if (path === '/new') page = <NewGame />;
  else if (gameMatch) page = <Game key={gameMatch[1]} id={gameMatch[1]} />;
  else page = <Home />;

  return (
    <>
      {isDemo && (
        <div class="demo-banner">
          โหมดทดลอง: ข้อมูลเก็บในเบราว์เซอร์นี้เท่านั้น คนอื่นยังดูไม่ได้ (ยังไม่ได้เชื่อม Supabase)
        </div>
      )}
      <main class="container">{page}</main>
    </>
  );
}
