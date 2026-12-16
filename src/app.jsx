import { useEffect, useState } from 'preact/hooks';
import { groupCode, isDemo, needsGroupCode } from './store.js';
import { GroupGate } from './pages/GroupGate.jsx';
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

function useGroupCode() {
  const [code, setCode] = useState(groupCode());
  useEffect(() => {
    const onChange = () => setCode(groupCode());
    window.addEventListener('bingo-group-code', onChange);
    return () => window.removeEventListener('bingo-group-code', onChange);
  }, []);
  return code;
}

export function App() {
  const path = useHash();
  const code = useGroupCode();
  const gameMatch = path.match(/^\/g\/([^/]+)/);

  let page;
  if (needsGroupCode && !code) page = <GroupGate />;
  else if (path === '/new') page = <NewGame />;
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
