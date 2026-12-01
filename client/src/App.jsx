import { HashRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import SoundToggle from './components/SoundToggle';
import Home from './pages/Home';
import AsbiqhumPage from './pages/AsbiqhumPage';
import HuroofPage from './pages/HuroofPage';
import MoneyBoardPage from './pages/MoneyBoardPage';
import PicturesPage from './pages/PicturesPage';
import ImposterPage from './pages/ImposterPage';

export default function App() {
  return (
    <HashRouter>
      <GameChrome />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/asbiqhum" element={<AsbiqhumPage />} />
        <Route path="/huroof" element={<HuroofPage />} />
        <Route path="/moneyboard" element={<MoneyBoardPage />} />
        <Route path="/pictures" element={<PicturesPage />} />
        <Route path="/imposter" element={<ImposterPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  );
}

/** Mute button on every game page (not on the home page). */
function GameChrome() {
  const { pathname } = useLocation();
  return pathname === '/' ? null : <SoundToggle />;
}
