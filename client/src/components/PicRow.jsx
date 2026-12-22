// Pictures row for «صور وكلمات» puzzles — used by the pictures game and by any question that has `pics`
// (e.g. the «صور وكلمات» category of لوحة المال). Emoji → openly-licensed photo (data/photos.json,
// files in public/pics). People are never shown as photos.
import PHOTOS from '../data/photos.json';
import './PicRow.css';

export const PHOTO_BASE = `${import.meta.env.BASE_URL}`;
export const photosOn = () => { try { return localStorage.getItem('gg-pic-style') !== 'emoji'; } catch { return true; } };

export function Pic({ c }) {
  // own photos («بنك صوري»): only raster data: URLs, rendered as <img> (never as markup)
  if (typeof c === 'string' && /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(c)) return <img src={c} alt="" />;
  if (typeof c === 'string' && c.startsWith('data:')) return null;
  const ph = PHOTOS[c];
  if (ph && photosOn()) return <img src={PHOTO_BASE + ph.f} alt="" loading="lazy" />;
  return c;
}

export function PicRow({ pics, big }) {
  return (
    <div className={`pic-clue ${big ? 'big' : ''}`} aria-label="الصور">
      {pics.map((c, i) => (
        <span key={i} className="pic-clue-wrap">
          <span className="pic-img"><Pic c={c} /></span>
          {i < pics.length - 1 && <span className="pic-plus">+</span>}
        </span>
      ))}
    </div>
  );
}
